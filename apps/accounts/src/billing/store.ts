import type { Sql } from "../db";
import type { Plan } from "./plans";
import { toPlan } from "./plans";

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

/**
 * While a subscription is one of these the tools stay on. "past_due" is among them: a school is
 * not cut off while Stripe is still trying. Stripe's own settings say when it gives up, and it
 * then becomes "unpaid" or "canceled".
 */
export const LIVE = ["trialing", "active", "past_due"];

export interface Subscription {
  id: string;
  organisationId: string;
  organisationName?: string;
  status: string;
  items: { id: string; price: string; seats: number }[];
  collection: "charge_automatically" | "send_invoice";
  renewsAt: string | null;
  cancelAt: string | null;
  /** The plans its items are for. An item we have no plan for is left out. */
  plans: { item: string; plan: Plan; seats: number | null }[];
}
export interface Invoice {
  id: string;
  number: string | null;
  status: string;
  total: number;
  remaining: number;
  currency: string;
  collection: string;
  dueAt: string | null;
  url: string | null;
  pdf: string | null;
  createdAt: string;
  late: boolean;
}

const toSubscription = (r: Record<string, unknown>, plans: Plan[]): Subscription => {
  const items = r.items as Subscription["items"];
  return {
    id: String(r.id),
    organisationId: String(r.organisation_id),
    ...(r.name ? { organisationName: String(r.name) } : {}),
    status: String(r.status),
    items,
    collection: r.collection as Subscription["collection"],
    renewsAt: iso(r.renews_at),
    cancelAt: iso(r.cancel_at),
    plans: items.flatMap((item) => {
      const plan = plans.find((p) => p.priceId === item.price);
      return plan ? [{ item: item.id, plan, seats: plan.perSeat ? item.seats : null }] : [];
    }),
  };
};

export async function listPlans(sql: Sql): Promise<Plan[]> {
  return (await sql.query(`SELECT * FROM billing_plan ORDER BY archived, lower(name)`)).map(toPlan);
}

/** Null organisation: everybody's, for staff. Ones that never started are left out. */
export async function listSubscriptions(sql: Sql, organisationId: string | null) {
  const [rows, plans] = await Promise.all([
    sql.query(
      `SELECT s.*, o.name FROM billing_subscription s JOIN organisation o ON o.id = s.organisation_id
       WHERE ($1::text IS NULL OR s.organisation_id = $1) AND s.status <> 'incomplete_expired'
       ORDER BY s.status IN ('past_due', 'unpaid') DESC, s.status = 'canceled', s.renews_at
       LIMIT 500`,
      [organisationId],
    ),
    listPlans(sql),
  ]);
  return rows.map((r) => toSubscription(r, plans));
}

export async function listInvoices(sql: Sql, organisationId: string): Promise<Invoice[]> {
  const rows = await sql.query(
    `SELECT *, status = 'open' AND (attempts > 0 OR due_at < now()) AS late FROM billing_invoice
     WHERE organisation_id = $1 AND status NOT IN ('draft', 'void') AND total > 0
     ORDER BY created_at DESC LIMIT 60`,
    [organisationId],
  );
  return rows.map((r) => ({
    id: String(r.id),
    number: (r.number as string | null) ?? null,
    status: String(r.status),
    total: Number(r.total),
    remaining: Number(r.remaining),
    currency: String(r.currency),
    collection: String(r.collection),
    dueAt: iso(r.due_at),
    url: (r.url as string | null) ?? null,
    pdf: (r.pdf as string | null) ?? null,
    createdAt: iso(r.created_at)!,
    late: Boolean(r.late),
  }));
}

export async function customerOf(sql: Sql, organisationId: string): Promise<string | null> {
  const [row] = await sql.query(
    `SELECT customer_id FROM billing_customer WHERE organisation_id = $1`,
    [organisationId],
  );
  return (row?.customer_id as string) ?? null;
}

const LIVE_SQL = LIVE.map((s) => `'${s}'`).join(", ");
/** What an organisation's live subscriptions add up to, tool by tool. */
const PAID = `SELECT s.organisation_id, tool.id AS tool_id, bool_and(s.status = 'trialing') AS trial,
    CASE WHEN bool_or(NOT p.per_seat) THEN NULL ELSE sum(i.seats) END AS seats,
    CASE WHEN bool_or(s.cancel_at IS NULL) THEN NULL ELSE max(s.cancel_at) END AS ends_at
  FROM billing_subscription s
  CROSS JOIN jsonb_to_recordset(s.items) AS i(price text, seats int)
  JOIN billing_plan p ON p.price_id = i.price
  CROSS JOIN unnest(p.tools) AS tool(id)
  WHERE s.organisation_id = $1 AND s.status IN (${LIVE_SQL})
  GROUP BY s.organisation_id, tool.id`;

/**
 * Makes the organisation's tools match what it pays for. It works from everything that is known
 * and not from what just changed, so running it twice, or late, gives the same answer.
 *
 * Something staff had turned on by hand is put aside, and comes back when the subscription ends.
 */
export const matchToolsToPayments = (organisationId: string) => [
  // One at a time for each organisation.
  {
    text: `SELECT 1 FROM billing_customer WHERE organisation_id = $1 FOR UPDATE`,
    params: [organisationId],
  },
  {
    text: `INSERT INTO organisation_entitlement AS e
             (organisation_id, tool_id, status, seats, ends_at, grace_days, billed)
           SELECT organisation_id, tool_id, CASE WHEN trial THEN 'trial' ELSE 'active' END,
             seats, ends_at, 0, true FROM (${PAID}) paid
           ON CONFLICT (organisation_id, tool_id) DO UPDATE SET
             before_billing = CASE WHEN e.billed THEN e.before_billing ELSE jsonb_build_object(
               'status', e.status, 'seats', e.seats, 'starts_at', e.starts_at,
               'ends_at', e.ends_at, 'grace_days', e.grace_days) END,
             status = EXCLUDED.status, seats = EXCLUDED.seats, starts_at = NULL,
             ends_at = EXCLUDED.ends_at, grace_days = 0, billed = true, updated_at = now()
           -- The hourly check comes through here too, and mostly finds nothing new.
           WHERE NOT e.billed OR (e.status, e.seats, e.ends_at)
             IS DISTINCT FROM (EXCLUDED.status, EXCLUDED.seats, EXCLUDED.ends_at)`,
    params: [organisationId],
  },
  {
    text: `UPDATE organisation_entitlement e SET
             status = CASE WHEN b IS NULL THEN 'active' ELSE b ->> 'status' END,
             seats = CASE WHEN b IS NULL THEN e.seats ELSE (b ->> 'seats')::int END,
             starts_at = (b ->> 'starts_at')::timestamptz,
             ends_at = CASE WHEN b IS NULL THEN least(e.ends_at, now())
                       ELSE (b ->> 'ends_at')::timestamptz END,
             grace_days = coalesce((b ->> 'grace_days')::int, 0),
             billed = false, before_billing = NULL, updated_at = now()
           FROM (SELECT tool_id, before_billing AS b FROM organisation_entitlement
                 WHERE organisation_id = $1) was
           WHERE e.organisation_id = $1 AND e.tool_id = was.tool_id AND e.billed
             AND e.tool_id NOT IN (SELECT tool_id FROM (${PAID}) paid)`,
    params: [organisationId],
  },
];
