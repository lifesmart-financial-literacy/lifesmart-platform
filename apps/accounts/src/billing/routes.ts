import { t } from "../i18n";
import type { AdminApp, AdminRouteCtx } from "../admin/context";
import { TENANT_TOOLS } from "../../../../packages/permissions/src/index";
import { log } from "../observability";
import { isOrgRuleError, OrgRuleError } from "../orgs/core";
import type { Change, Guarded } from "../orgs/portal";
import type { App, Ctx, Shared } from "../routes/context";
import {
  addPlan,
  changeSeats,
  openPayments,
  refreshBilling,
  setCancelled,
  startByInvoice,
  startCheckout,
} from "./actions";
import { listInvoices, listPlans, listSubscriptions } from "./store";
import { billingMode, billingOn, StripeError, verifyStripe } from "./stripe";
import type { BillingDeps, StripeEvent } from "./sync";
import { handleStripeEvent } from "./sync";

/** What the organisation sees when Stripe says no. The reason is for us. */
const stripeSaid = (c: Ctx, error: unknown) => {
  if (!(error instanceof StripeError)) throw error;
  log("error", "stripe.refused", { status: error.status, code: error.code, said: error.message });
  const message = t("Our payment provider did not answer as it should. Nothing was changed.");
  return c.json({ error: "PAYMENTS_DOWN", message }, 502);
};

export function registerBillingWebhook(app: App, { deps }: Shared) {
  app.post("/api/webhooks/stripe", async (c) => {
    const secret = c.env.STRIPE_WEBHOOK_SECRET?.trim();
    if (!secret || !billingOn(c.env)) return c.json({ error: "WEBHOOK_DISABLED" }, 503);
    const body = await c.req.text();
    // More than one, separated by commas, while the secret is being changed.
    const checks = await Promise.all(
      secret
        .split(",")
        .map((s) => verifyStripe(s.trim(), c.req.header("stripe-signature") ?? null, body)),
    );
    if (!checks.some(Boolean)) return c.json({ error: "INVALID_SIGNATURE" }, 400);
    const event = JSON.parse(body) as StripeEvent;
    // Anything that goes wrong is a 500, and Stripe sends it again for up to three days.
    const outcome = await handleStripeEvent(
      { env: c.env, sql: deps.sql(c.env), access: deps.access(c.env), fetch: deps.fetch },
      event,
    );
    log("info", "stripe.event", { id: event.id, type: event.type, outcome });
    return c.json({ ok: true, outcome });
  });
}

/** What an owner can do about paying, under /api/orgs/:id/billing. */
export function registerBillingApi(change: Change, jobs: (c: Ctx, g: Guarded) => BillingDeps) {
  change("billing/checkout", "owner", async (c, g, b) => {
    try {
      const next = await startCheckout(jobs(c, g), g.portal.org, String(b.planId ?? ""), b.seats);
      await g.audit("org.billing.checkout", g.portal.org.name, { planId: b.planId });
      return c.json({ ok: true, next });
    } catch (error) {
      if (isOrgRuleError(error)) throw error;
      return stripeSaid(c, error);
    }
  });
  change("billing/manage", "owner", async (c, g) => {
    try {
      return c.json({ ok: true, next: await openPayments(jobs(c, g), g.portal.org) });
    } catch (error) {
      if (isOrgRuleError(error)) throw error;
      return stripeSaid(c, error);
    }
  });
}

/** What staff can see and do. The permission is the one for turning tools on and off. */
export function registerBillingAdmin(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, body, log: note } = ctx;
  type C = Parameters<AdminRouteCtx["guard"]>[0];
  type Ok = Exclude<Awaited<ReturnType<AdminRouteCtx["guard"]>>, { error: Response }>;
  type Handler = (
    c: C,
    d: BillingDeps,
    b: Record<string, unknown>,
  ) => Promise<{
    action: string;
    target: string;
    detail?: Record<string, unknown>;
    answer?: Record<string, unknown>;
  }>;

  function post(path: string, handler: Handler) {
    app.post(path, async (c) => {
      const g = await guard(c, true, "accounts.orgs.entitlements");
      if ("error" in g) return g.error;
      const { access, user } = g as Ok;
      const d = { env: c.env, sql: deps.sql(c.env), access, fetch: deps.fetch };
      try {
        const done = await handler(c, d, await body(c));
        await note(c, access, user, done.action, done.target, done.detail ?? {});
        return c.json({ ok: true, ...done.answer });
      } catch (error) {
        if (error instanceof StripeError) {
          return c.json(
            { error: "PAYMENTS_DOWN", message: t`Stripe said no: ${error.message}` },
            502,
          );
        }
        if (!isOrgRuleError(error)) throw error;
        const status = { NOT_FOUND: 404, ALREADY_PAID: 409, BILLING_OFF: 409 }[error.code] ?? 400;
        return c.json({ error: error.code, message: error.message }, status as 400);
      }
    });
  }
  async function orgOf(c: C, d: BillingDeps) {
    const org = await d.access.orgs.get(c.req.param("id") ?? "");
    if (org) return { id: org.id, name: org.name, slug: org.slug };
    throw new OrgRuleError("NOT_FOUND", t("Organisation not found."));
  }

  app.get("/api/admin/orgs/:id/billing", async (c) => {
    const g = await guard(c, false, "accounts.orgs.view");
    if ("error" in g) return g.error;
    const sql = deps.sql(c.env);
    const id = c.req.param("id");
    const [subscriptions, invoices, plans] = await Promise.all([
      listSubscriptions(sql, id),
      listInvoices(sql, id),
      listPlans(sql),
    ]);
    return c.json({ on: billingOn(c.env), subscriptions, invoices, plans });
  });
  app.get("/api/admin/billing", async (c) => {
    const g = await guard(c, false, "accounts.orgs.view");
    if ("error" in g) return g.error;
    const sql = deps.sql(c.env);
    const [plans, subscriptions] = await Promise.all([
      listPlans(sql),
      listSubscriptions(sql, null),
    ]);
    return c.json({ on: billingOn(c.env), mode: billingMode(c.env), plans, subscriptions });
  });

  post("/api/admin/orgs/:id/billing/start", async (c, d, b) => {
    const org = await orgOf(c, d);
    const { plan, seats } = await startByInvoice(d, org, {
      planId: String(b.planId ?? ""),
      seats: b.seats,
      days: b.days,
    });
    return {
      action: "org.billing.started",
      target: plan.name,
      detail: { organisationId: org.id, seats, days: b.days },
    };
  });
  post("/api/admin/orgs/:id/billing/seats", async (c, d, b) => {
    const org = await orgOf(c, d);
    const done = await changeSeats(d, org.id, String(b.subscription), String(b.item), b.seats);
    return {
      action: "org.billing.seats",
      target: done.plan.name,
      detail: { organisationId: org.id, was: done.was, seats: done.seats },
    };
  });
  post("/api/admin/orgs/:id/billing/cancel", async (c, d, b) => {
    const org = await orgOf(c, d);
    const cancel = b.cancel !== false;
    await setCancelled(d, org.id, String(b.subscription), cancel);
    return {
      action: cancel ? "org.billing.cancelled" : "org.billing.kept",
      target: org.name,
      detail: { organisationId: org.id },
    };
  });
  post("/api/admin/orgs/:id/billing/refresh", async (c, d) => {
    const org = await orgOf(c, d);
    const found = await refreshBilling(d, org.id);
    return {
      action: "org.billing.checked",
      target: org.name,
      detail: { organisationId: org.id, ...found },
    };
  });

  post("/api/admin/billing/plans", async (_c, d, b) => {
    const tools = TENANT_TOOLS.map((t) => t.id).filter((id) => b[`tool-${id}`] === true);
    const name = await addPlan(d, {
      name: b.name,
      priceId: b.priceId,
      tools,
      perSeat: b.perSeat !== "all",
      selfServe: b.selfServe === true,
    });
    return { action: "billing.plan.added", target: name, detail: { tools } };
  });
  post("/api/admin/billing/plans/:plan", async (c, d, b) => {
    const flag = (value: unknown) => (typeof value === "boolean" ? value : null);
    const [row] = await d.sql.query(
      `UPDATE billing_plan SET self_serve = coalesce($2, self_serve),
         archived = coalesce($3, archived) WHERE id = $1 RETURNING name, self_serve, archived`,
      [c.req.param("plan"), flag(b.selfServe), flag(b.archived)],
    );
    if (!row) {
      throw new OrgRuleError("NOT_FOUND", t("That plan does not exist."));
    }
    return {
      action: "billing.plan.changed",
      target: String(row.name),
      detail: { selfServe: row.self_serve, archived: row.archived },
    };
  });
}
