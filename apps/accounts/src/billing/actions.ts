import { t } from "../i18n";
import type { Sql } from "../db";
import type { Env } from "../env";
import { TENANT_TOOLS } from "../../../../packages/permissions/src/index";
import { OrgRuleError, toolLabel } from "../orgs/core";
import { seatCounts } from "../orgs/seats";
import { plural } from "../ui/format";
import type { Plan } from "./plans";
import type { Subscription } from "./store";
import { customerOf, listPlans, listSubscriptions, LIVE } from "./store";
import type { StripePrice, StripeSubscription } from "./stripe";
import { billingOn, stripe } from "./stripe";
import type { BillingDeps } from "./sync";
import { syncOrganisation, syncSubscription } from "./sync";

const no = (code: string, message: string) => new OrgRuleError(code, message);

export function assertBilling(env: Env) {
  if (!billingOn(env)) throw no("BILLING_OFF", t("Payments are not switched on."));
}

export function readSeats(value: unknown): number {
  const seats = Number(value);
  if (!Number.isInteger(seats) || seats < 1 || seats > 100_000) {
    throw no("INVALID_SEATS", t("Enter how many seats, as a whole number."));
  }
  return seats;
}

interface Payer {
  id: string;
  name: string;
  slug: string;
}

/** The organisation as a customer in Stripe, made the first time it is needed. */
async function customerFor(deps: BillingDeps, org: Payer): Promise<string> {
  const { env, sql, fetch } = deps;
  const known = await customerOf(sql, org.id);
  if (known) return known;
  const [row] = await sql.query(
    `SELECT coalesce(o.contacts -> 'billing' ->> 'email', (
         SELECT u.email FROM organisation_member m JOIN "user" u ON u.id = m.user_id
         WHERE m.organisation_id = o.id AND m.role = 'owner' ORDER BY m.created_at LIMIT 1)) AS email
     FROM organisation o WHERE o.id = $1 AND o.kind <> 'internal'`,
    [org.id],
  );
  if (!row) throw no("NOT_FOUND", t("Organisation not found."));
  if (!row.email) {
    throw no(
      "NO_CONTACT",
      t("Add a billing contact or an owner first, so invoices reach somebody."),
    );
  }
  const made = await stripe(env, fetch).post<{ id: string }>(
    "/customers",
    { name: org.name, email: String(row.email), metadata: { organisation_id: org.id } },
    `customer:${org.id}`,
  );
  await sql.query(
    `INSERT INTO billing_customer (organisation_id, customer_id) VALUES ($1, $2)
     ON CONFLICT DO NOTHING`,
    [org.id, made.id],
  );
  return (await customerOf(sql, org.id))!;
}

async function planFor(sql: Sql, id: string, own: boolean): Promise<Plan> {
  const plan = (await listPlans(sql)).find((p) => p.id === id);
  if (!plan || plan.archived || (own && !plan.selfServe)) {
    throw no("NOT_FOUND", t("That plan is not on offer any more."));
  }
  return plan;
}

async function refuseTwice(sql: Sql, organisationId: string, plan: Plan) {
  const paid = (await listSubscriptions(sql, organisationId))
    .filter((s) => LIVE.includes(s.status) || s.status === "unpaid")
    .flatMap((s) => s.plans.flatMap((p) => p.plan.tools));
  const twice = plan.tools.find((tool) => paid.includes(tool));
  if (twice) {
    throw no("ALREADY_PAID", t`${toolLabel(twice)} is already paid for. Change that instead.`);
  }
}

/** Fewer seats than people using them would shut somebody out at random, so it is refused. */
async function refuseTooFew(sql: Sql, organisationId: string, plan: Plan, seats: number) {
  if (!plan.perSeat) return;
  const used = await seatCounts(sql, [organisationId]);
  for (const tool of plan.tools) {
    const now = used.find((u) => u.toolId === tool)?.used ?? 0;
    if (now > seats) {
      throw no(
        "TOO_FEW_SEATS",
        t`${plural(now, "person uses", "people use")} ${toolLabel(tool)}. Take some away first, or choose more seats.`,
      );
    }
  }
}

const letters = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(8)), (n) =>
    String.fromCharCode(97 + (n % 26)),
  ).join("");

/** Where to pay by card. Nothing is turned on until Stripe says the payment went through. */
export async function startCheckout(
  deps: BillingDeps,
  org: Payer,
  planId: string,
  wanted: unknown,
): Promise<string> {
  assertBilling(deps.env);
  const plan = await planFor(deps.sql, planId, true);
  const seats = plan.perSeat ? readSeats(wanted) : 1;
  await refuseTwice(deps.sql, org.id, plan);
  await refuseTooFew(deps.sql, org.id, plan, seats);
  const customer = await customerFor(deps, org);
  const api = stripe(deps.env, deps.fetch);
  // Only one page to pay on at a time, or two people could each pay for the same thing.
  const open = await api.all<{ id: string }>("/checkout/sessions", { customer, status: "open" });
  for (const { id } of open) await api.post(`/checkout/sessions/${id}/expire`, {});
  const back = new URL(`/org/${org.slug}/billing`, deps.env.ACCOUNTS_URL).toString();
  const { url } = await api.post<{ url: string }>("/checkout/sessions", {
    mode: "subscription",
    customer,
    customer_update: { name: "auto", address: "auto" },
    billing_address_collection: "required",
    tax_id_collection: { enabled: true },
    line_items: [{ price: plan.priceId, quantity: seats }],
    integration_identifier: `lifesmart_accounts_${letters()}`,
    success_url: `${back}?paid=1`,
    cancel_url: back,
  });
  return url;
}

/** Stripe's own page, where a customer changes its card and address and finds its receipts. */
export async function openPayments(deps: BillingDeps, org: Payer): Promise<string> {
  assertBilling(deps.env);
  const customer = await customerOf(deps.sql, org.id);
  if (!customer) throw no("NOT_FOUND", t("There is nothing to pay for yet."));
  const { url } = await stripe(deps.env, deps.fetch).post<{ url: string }>(
    "/billing_portal/sessions",
    {
      customer,
      return_url: new URL(`/org/${org.slug}/billing`, deps.env.ACCOUNTS_URL).toString(),
    },
  );
  return url;
}

/** Staff start it, the tools come on now, and Stripe emails an invoice to pay by the date given. */
export async function startByInvoice(
  deps: BillingDeps,
  org: Payer,
  ask: { planId: string; seats: unknown; days: unknown },
) {
  assertBilling(deps.env);
  const plan = await planFor(deps.sql, ask.planId, false);
  const seats = plan.perSeat ? readSeats(ask.seats) : 1;
  const days = Number(ask.days);
  if (!Number.isInteger(days) || days < 1 || days > 90) {
    throw no("INVALID_DAYS", t("Choose between 1 and 90 days to pay."));
  }
  await refuseTwice(deps.sql, org.id, plan);
  await refuseTooFew(deps.sql, org.id, plan, seats);
  const customer = await customerFor(deps, org);
  const { id } = await stripe(deps.env, deps.fetch).post<StripeSubscription>(
    "/subscriptions",
    {
      customer,
      items: [{ price: plan.priceId, quantity: seats }],
      collection_method: "send_invoice",
      days_until_due: days,
    },
    // Pressed twice in the same few minutes, it is still one subscription.
    `start:${org.id}:${plan.id}:${seats}:${days}:${Math.floor(Date.now() / 600_000)}`,
  );
  await syncSubscription(deps, id);
  return { plan, seats };
}

async function liveOne(sql: Sql, organisationId: string, id: string): Promise<Subscription> {
  const found = (await listSubscriptions(sql, organisationId)).find((s) => s.id === id);
  if (!found || !LIVE.includes(found.status)) {
    throw no("NOT_FOUND", t("That subscription has already ended."));
  }
  return found;
}

/** More seats are charged for now, for the rest of the term. Fewer come off the next invoice. */
export async function changeSeats(
  deps: BillingDeps,
  organisationId: string,
  subscriptionId: string,
  itemId: string,
  wanted: unknown,
) {
  assertBilling(deps.env);
  const seats = readSeats(wanted);
  const subscription = await liveOne(deps.sql, organisationId, subscriptionId);
  const line = subscription.plans.find((p) => p.item === itemId);
  if (!line || line.seats == null) throw no("NOT_FOUND", t("That plan has no seats to change."));
  await refuseTooFew(deps.sql, organisationId, line.plan, seats);
  if (seats !== line.seats) {
    await stripe(deps.env, deps.fetch).post(`/subscriptions/${subscription.id}`, {
      items: [{ id: line.item, quantity: seats }],
      proration_behavior: seats > line.seats ? "always_invoice" : "create_prorations",
    });
    await syncSubscription(deps, subscription.id);
  }
  return { plan: line.plan, was: line.seats, seats };
}

/** The seats an organisation asked for, on whichever subscription pays for that tool. */
export async function changeToolSeats(
  deps: BillingDeps,
  organisationId: string,
  toolId: string,
  seats: number | null,
) {
  for (const s of await listSubscriptions(deps.sql, organisationId)) {
    if (!LIVE.includes(s.status)) continue;
    const line = s.plans.find((p) => p.seats != null && p.plan.tools.includes(toolId));
    if (line) return changeSeats(deps, organisationId, s.id, line.item, seats);
  }
  throw no("NOT_FOUND", t("Change this one under Billing."));
}

/** Stops at the end of what is paid for, or carries on after all. */
export async function setCancelled(
  deps: BillingDeps,
  organisationId: string,
  subscriptionId: string,
  cancel: boolean,
) {
  assertBilling(deps.env);
  const subscription = await liveOne(deps.sql, organisationId, subscriptionId);
  await stripe(deps.env, deps.fetch).post(`/subscriptions/${subscription.id}`, {
    cancel_at_period_end: cancel,
  });
  await syncSubscription(deps, subscription.id);
}

export async function refreshBilling(deps: BillingDeps, organisationId: string) {
  assertBilling(deps.env);
  const customer = await customerOf(deps.sql, organisationId);
  if (!customer) throw no("NOT_FOUND", t("This organisation has never paid for anything."));
  return syncOrganisation(deps, organisationId, customer);
}

/** Adds a plan for a price that is already in Stripe. */
export async function addPlan(
  { env, sql, fetch }: Pick<BillingDeps, "env" | "sql" | "fetch">,
  input: { name: unknown; priceId: unknown; tools: string[]; perSeat: boolean; selfServe: boolean },
): Promise<string> {
  assertBilling(env);
  const name = String(input.name ?? "").trim();
  const priceId = String(input.priceId ?? "").trim();
  if (!name || name.length > 80)
    throw no("INVALID_NAME", t("Give it a name of 80 letters or fewer."));
  if (!input.tools.length || input.tools.some((id) => !TENANT_TOOLS.some((t) => t.id === id))) {
    throw no("INVALID_TOOLS", t("Choose at least one tool."));
  }
  if (!/^price_\w+$/.test(priceId)) {
    throw no("INVALID_PRICE", t("A price from Stripe starts with price_."));
  }
  const price = await stripe(env, fetch).get<StripePrice>(`/prices/${priceId}`);
  if (!price.active || price.recurring?.usage_type !== "licensed") {
    throw no("INVALID_PRICE", t("That price is not an active, repeating one."));
  }
  const { interval, interval_count: count } = price.recurring;
  const id = crypto.randomUUID();
  const done = await sql.query(
    `INSERT INTO billing_plan (id, name, price_id, tools, per_seat, self_serve, amount, currency, every)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9) ON CONFLICT DO NOTHING RETURNING id`,
    [
      id,
      name,
      price.id,
      [...new Set(input.tools)],
      input.perSeat,
      input.selfServe,
      price.unit_amount,
      price.currency,
      count === 1 ? interval : `${count} ${interval}s`,
    ],
  );
  if (!done.length) throw no("INVALID_PRICE", t("Another plan already uses that price."));
  return name;
}
