import type { AccessStore } from "../src/access";
import { syncOrganisation } from "../src/billing/sync";
import type { Sql } from "../src/db";
import type { Env } from "../src/env";
import type { FakeStripe } from "./stripe";

/** One school that pays by invoice, one whose card failed, and a plan owners can buy. */
export async function seedBilling(
  {
    env,
    sql,
    access,
    fetch,
  }: { env: Env; sql: Sql; access: AccessStore; fetch: typeof globalThis.fetch },
  stripe: FakeStripe,
  ids: { school: string; trial: string },
) {
  const plans = [
    ["plan-live", "Live for schools", "price_live", ["live"], false, 1200],
    ["plan-quiz", "Financial Quiz", "price_quiz", ["financial-quiz"], true, 600],
    ["plan-networth", "Net Worth Tool", "price_networth", ["networth"], true, 300],
  ] as const;
  for (const [id, name, price, tools, own, amount] of plans) {
    stripe.price(price, amount);
    await sql.query(
      `INSERT INTO billing_plan (id, name, price_id, tools, self_serve, amount, currency, every)
       VALUES ($1, $2, $3, $4, $5, $6, 'gbp', 'year')`,
      [id, name, price, tools, own, amount],
    );
  }
  const customers = { school: "cus_school", trial: "cus_trial" };
  for (const key of ["school", "trial"] as const) {
    stripe.customers.set(customers[key], { id: customers[key] });
    await sql.query(`INSERT INTO billing_customer (organisation_id, customer_id) VALUES ($1, $2)`, [
      ids[key],
      customers[key],
    ]);
  }
  stripe.subscribe(customers.school, "price_live", 40, {
    collection_method: "send_invoice",
    startedDaysAgo: 100,
  });
  stripe.invoice(customers.school, 48000, { daysAgo: 465, dueInDays: -435 });
  stripe.invoice(customers.school, 48000, { daysAgo: 100, dueInDays: -70 });
  stripe.invoice(customers.school, 2400, { daysAgo: 5, dueInDays: 25, status: "open" });
  stripe.subscribe(customers.trial, "price_quiz", 20, { status: "past_due", startedDaysAgo: 367 });
  stripe.invoice(customers.trial, 12000, {
    daysAgo: 2,
    status: "open",
    attempt_count: 1,
    collection_method: "charge_automatically",
  });
  const deps = { env, sql, access, fetch };
  await syncOrganisation(deps, ids.school, customers.school);
  await syncOrganisation(deps, ids.trial, customers.trial);
}
