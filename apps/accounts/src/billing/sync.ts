import type { JobContext } from "../jobs";
import type { Sql } from "../db";
import { emailEnabled, sendAndLogMail } from "../email";
import type { WordingId } from "../email-wording";
import { wordedMail } from "../email-wording";
import { mailOwners, once } from "../admin/reminders";
import { orgContacts } from "../orgs/people";
import { toolLabel } from "../orgs/core";
import { ukDate } from "../ui/format";
import { money } from "./plans";
import { listInvoices, listSubscriptions, matchToolsToPayments } from "./store";
import type { StripeInvoice, StripeSubscription } from "./stripe";
import { billingOn, stripe } from "./stripe";

export type BillingDeps = Pick<JobContext, "env" | "sql" | "access" | "fetch">;

const at = (seconds: number | null | undefined) =>
  seconds ? new Date(seconds * 1000).toISOString() : null;

async function organisationOf(sql: Sql, customer: string | null) {
  if (!customer) return null;
  const [row] = await sql.query(
    `SELECT organisation_id FROM billing_customer WHERE customer_id = $1`,
    [customer],
  );
  return (row?.organisation_id as string) ?? null;
}

const toolsOf = async (sql: Sql, organisationId: string) =>
  new Map(
    (
      await sql.query(
        `SELECT tool_id, status, seats, ends_at, billed FROM organisation_entitlement
         WHERE organisation_id = $1`,
        [organisationId],
      )
    ).map((r) => [String(r.tool_id), JSON.stringify([r.status, r.seats, r.ends_at, r.billed])]),
  );

/** Writes down one subscription as Stripe has it, and gives or takes the tools that go with it. */
async function saveSubscription(
  deps: BillingDeps,
  organisationId: string,
  s: StripeSubscription,
  readAt: string,
) {
  const { sql, access } = deps;
  const before = await toolsOf(sql, organisationId);
  const ends = Math.max(...s.items.data.map((i) => i.current_period_end), 0);
  const cancelAt = s.cancel_at ?? (s.cancel_at_period_end ? ends : null);
  await sql.transaction([
    {
      text: `INSERT INTO billing_subscription AS s (id, organisation_id, status, items, collection,
               renews_at, cancel_at, created_at, read_at)
             VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7, $8, $9)
             ON CONFLICT (id) DO UPDATE SET status = EXCLUDED.status, items = EXCLUDED.items,
               collection = EXCLUDED.collection, renews_at = EXCLUDED.renews_at,
               cancel_at = EXCLUDED.cancel_at, read_at = EXCLUDED.read_at
             WHERE s.read_at <= EXCLUDED.read_at`,
      params: [
        s.id,
        organisationId,
        s.status,
        JSON.stringify(
          s.items.data.map((i) => ({ id: i.id, price: i.price.id, seats: i.quantity ?? 1 })),
        ),
        s.collection_method,
        at(ends),
        at(cancelAt),
        at(s.created),
        readAt,
      ],
    },
    ...matchToolsToPayments(organisationId),
  ]);
  const after = await toolsOf(sql, organisationId);
  for (const [tool, now] of after) {
    if (before.get(tool) === now) continue;
    await access.audit({
      actorId: null,
      actorEmail: null,
      action: "org.entitlement.billed",
      target: toolLabel(tool),
      detail: { organisationId, toolId: tool, subscription: s.status },
      ip: null,
    });
  }
}

export async function syncSubscription(deps: BillingDeps, id: string) {
  // Asked again, and not read from the message: messages can arrive late or out of order.
  const readAt = new Date().toISOString();
  const found = await stripe(deps.env, deps.fetch).get<StripeSubscription>(
    `/subscriptions/${encodeURIComponent(id)}`,
  );
  const organisationId = await organisationOf(deps.sql, found.customer);
  // The same Stripe account sells other LifeSmart things. Those are not ours to touch.
  if (!organisationId) return false;
  await saveSubscription(deps, organisationId, found, readAt);
  return true;
}

async function saveInvoice(
  deps: BillingDeps,
  organisationId: string,
  i: StripeInvoice,
  readAt: string,
) {
  await deps.sql.query(
    `INSERT INTO billing_invoice AS i (id, organisation_id, number, status, total, remaining,
       currency, attempts, collection, due_at, url, pdf, created_at, read_at)
     VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14)
     ON CONFLICT (id) DO UPDATE SET number = EXCLUDED.number, status = EXCLUDED.status,
       total = EXCLUDED.total, remaining = EXCLUDED.remaining, attempts = EXCLUDED.attempts,
       due_at = EXCLUDED.due_at, url = EXCLUDED.url, pdf = EXCLUDED.pdf, read_at = EXCLUDED.read_at
     WHERE i.read_at <= EXCLUDED.read_at`,
    [
      i.id,
      organisationId,
      i.number,
      i.status ?? "draft",
      i.total,
      i.amount_remaining,
      i.currency,
      i.attempt_count,
      i.collection_method,
      at(i.due_date),
      i.hosted_invoice_url ?? null,
      i.invoice_pdf ?? null,
      at(i.created),
      readAt,
    ],
  );
}

export async function syncInvoice(deps: BillingDeps, id: string) {
  const readAt = new Date().toISOString();
  const found = await stripe(deps.env, deps.fetch).get<StripeInvoice>(
    `/invoices/${encodeURIComponent(id)}`,
  );
  const organisationId = await organisationOf(deps.sql, found.customer);
  if (!organisationId) return false;
  await saveInvoice(deps, organisationId, found, readAt);
  // A payment that did not go through is worth saying today, and not at the next daily round.
  if (
    found.status === "open" &&
    found.collection_method !== "send_invoice" &&
    found.attempt_count
  ) {
    if (await once(deps.sql, `payment:${id}:${found.attempt_count}`)) {
      await tell(deps, organisationId, "billing_payment_failed", {
        amount: money(found.amount_remaining, found.currency),
      });
    }
  }
  return true;
}

/** Everything Stripe has for one organisation. Puts right whatever a lost message left wrong. */
export async function syncOrganisation(
  deps: BillingDeps,
  organisationId: string,
  customer: string,
  recent = false,
) {
  const api = stripe(deps.env, deps.fetch);
  const readAt = new Date().toISOString();
  const since = Math.floor(Date.now() / 1000) - 60 * 86_400;
  const [subscriptions, invoices] = await Promise.all([
    api.all<StripeSubscription>("/subscriptions", { customer, status: "all" }),
    api.all<StripeInvoice>("/invoices", {
      customer,
      ...(recent ? { created: { gte: since } } : {}),
    }),
  ]);
  for (const s of subscriptions) await saveSubscription(deps, organisationId, s, readAt);
  for (const i of invoices) await saveInvoice(deps, organisationId, i, readAt);
  return { subscriptions: subscriptions.length, invoices: invoices.length };
}

/** One email to everybody at an organisation who deals with money. */
async function tell(
  { env, sql, access, fetch }: BillingDeps,
  organisationId: string,
  wording: WordingId,
  vars: Record<string, string>,
) {
  if (!emailEnabled(env)) return 0;
  const [org] = await sql.query(`SELECT name, slug FROM organisation WHERE id = $1`, [
    organisationId,
  ]);
  if (!org) return 0;
  const to = await orgContacts(sql, organisationId, ["owner"], true);
  for (const email of to) {
    await sendAndLogMail(
      env,
      wordedMail(wording, {
        to: email,
        url: new URL(`/org/${String(org.slug)}/billing`, env.ACCOUNTS_URL).toString(),
        organisationId,
        vars: { organisation: String(org.name), ...vars },
      }),
      fetch,
      access,
      { organisationId, via: wording },
    );
  }
  return to.length;
}

/** Tells LifeSmart about money that went back, or might. */
async function warnLifeSmart(deps: BillingDeps, chargeId: string, what: string) {
  const charge = await stripe(deps.env, deps.fetch).get<{
    customer: string | null;
    amount: number;
    currency: string;
  }>(`/charges/${encodeURIComponent(chargeId)}`);
  const organisationId = await organisationOf(deps.sql, charge.customer);
  if (!organisationId) return false;
  const [org] = await deps.sql.query(`SELECT name FROM organisation WHERE id = $1`, [
    organisationId,
  ]);
  await mailOwners(deps, "billing_alert", `/admin/orgs/${organisationId}?tab=billing`, {
    organisation: String(org?.name),
    what,
    amount: money(charge.amount, charge.currency),
  });
  return true;
}

export interface StripeEvent {
  id: string;
  type: string;
  data: { object: { id: string; object?: string; charge?: string; subscription?: string | null } };
}

const RISK: Record<string, string> = {
  "charge.dispute.created": "is being disputed with their bank",
  "charge.refunded": "was refunded",
  "radar.early_fraud_warning.created": "was reported as possible fraud",
};
export const HANDLED = [
  "checkout.session.completed",
  "customer.subscription.created",
  "customer.subscription.updated",
  "customer.subscription.deleted",
  "customer.subscription.paused",
  "customer.subscription.resumed",
  "invoice.finalized",
  "invoice.updated",
  "invoice.paid",
  "invoice.payment_failed",
  "invoice.overdue",
  "invoice.voided",
  "invoice.marked_uncollectible",
  ...Object.keys(RISK),
];

/**
 * Deals with one message from Stripe. Each is only dealt with once, but if that fails half way the
 * next try starts again, which is safe: every step sets things to how they are, and adds nothing.
 */
export async function handleStripeEvent(deps: BillingDeps, event: StripeEvent) {
  const { sql } = deps;
  if (!HANDLED.includes(event.type)) return "ignored";
  const [seen] = await sql.query(
    `INSERT INTO stripe_event (id, type) VALUES ($1, $2)
     ON CONFLICT (id) DO UPDATE SET received_at = now() RETURNING done_at`,
    [event.id, event.type],
  );
  if (seen?.done_at) return "repeat";
  const { object } = event.data;
  let ours = false;
  if (event.type.startsWith("customer.subscription."))
    ours = await syncSubscription(deps, object.id);
  else if (event.type.startsWith("invoice.")) ours = await syncInvoice(deps, object.id);
  else if (RISK[event.type]) {
    ours = await warnLifeSmart(
      deps,
      event.type === "charge.refunded" ? object.id : String(object.charge),
      RISK[event.type]!,
    );
  } else if (object.subscription) ours = await syncSubscription(deps, object.subscription);
  await sql.query(`UPDATE stripe_event SET done_at = now() WHERE id = $1`, [event.id]);
  return ours ? "done" : "not ours";
}

/** Hourly, in case a message from Stripe never came. */
export async function reconcileBilling(deps: JobContext) {
  if (!billingOn(deps.env)) return { off: true };
  const customers = await deps.sql.query(`SELECT * FROM billing_customer`);
  const failed: string[] = [];
  for (const c of customers) {
    try {
      await syncOrganisation(deps, String(c.organisation_id), String(c.customer_id), true);
    } catch (error) {
      failed.push(`${String(c.organisation_id)}: ${(error as Error).message}`);
    }
  }
  if (failed.length) throw new Error(`Could not check ${failed.join("; ")}`);
  return { organisations: customers.length };
}

const LATE_DAYS = [14, 7, 1];
const RENEWAL_DAYS = 30;

/** Daily: invoices that are late, and yearly subscriptions about to renew. */
export async function chaseBilling(deps: JobContext) {
  if (!billingOn(deps.env)) return { off: true };
  const { sql } = deps;
  let late = 0;
  let renewals = 0;
  const open = await sql.query(
    `SELECT DISTINCT organisation_id FROM billing_invoice WHERE status = 'open' AND due_at < now()`,
  );
  for (const { organisation_id: id } of open) {
    for (const invoice of await listInvoices(sql, String(id))) {
      if (invoice.status !== "open" || invoice.collection !== "send_invoice" || !invoice.dueAt)
        continue;
      const days = (Date.now() - Date.parse(invoice.dueAt)) / 86_400_000;
      const stage = LATE_DAYS.find((d) => days >= d);
      if (!stage || !(await once(sql, `late:${invoice.id}:${stage}`))) continue;
      late += await tell(deps, String(id), "billing_invoice_late", {
        number: invoice.number ?? "",
        amount: money(invoice.remaining, invoice.currency),
        date: ukDate(invoice.dueAt),
      });
    }
  }
  for (const s of await listSubscriptions(sql, null)) {
    if (s.status !== "active" || s.cancelAt || !s.renewsAt || !s.plans.length) continue;
    if (!s.plans.some((p) => p.plan.every.includes("year"))) continue;
    if (Date.parse(s.renewsAt) - Date.now() > RENEWAL_DAYS * 86_400_000) continue;
    if (!(await once(sql, `renews:${s.id}:${s.renewsAt}`))) continue;
    renewals += await tell(deps, s.organisationId, "billing_renewal", {
      plan: s.plans.map((p) => p.plan.name).join(" and "),
      date: ukDate(s.renewsAt),
    });
  }
  return { late, renewals };
}
