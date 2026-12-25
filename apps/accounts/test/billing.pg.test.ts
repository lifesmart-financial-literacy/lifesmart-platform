import { beforeEach, describe, expect, it } from "vitest";
import { FakeStripe, signStripe } from "../local/stripe";
import { money } from "../src/billing/plans";
import { encode, verifyStripe } from "../src/billing/stripe";
import type { StripeEvent } from "../src/billing/sync";
import { JOBS, runDueJobs } from "../src/jobs";
import { usePgApp } from "./pg";

const SECRET = "whsec_test";
const t = usePgApp({
  STRIPE_BILLING_ENABLED: "true",
  STRIPE_SECRET_KEY: "rk_test_x",
  STRIPE_WEBHOOK_SECRET: SECRET,
});
let stripe: FakeStripe;
let events: StripeEvent[];
beforeEach(() => {
  events = [];
  stripe = new FakeStripe(Date.now, (event) => void events.push(event));
  stripe.price("price_live", 1200);
  stripe.price("price_quiz", 600);
  t.onFetch((url, init) => stripe.answer(url, init));
  t.env.STRIPE_BILLING_ENABLED = "true";
});

const run = (text: string, params: unknown[] = []) => t.sql.query(text, params);
async function deliver(event: StripeEvent, secret = SECRET) {
  const body = JSON.stringify(event);
  const signature = await signStripe(secret, body);
  return t.request("/api/webhooks/stripe", {
    method: "POST",
    headers: { "stripe-signature": signature },
    body,
  });
}
/** Everything Stripe has said since last time. */
async function catchUp() {
  for (const event of events.splice(0)) expect((await deliver(event)).status).toBe(200);
}
const tell = (type: string, object: object) =>
  deliver({ id: stripe.id("evt"), type, data: { object } } as StripeEvent);

async function member(email: string, orgId: string, role: "owner" | "admin" | "member") {
  const person = await t.person(email);
  await run(`DELETE FROM organisation_member WHERE user_id = $1`, [person.id]);
  await run(`DELETE FROM user_org_context WHERE user_id = $1`, [person.id]);
  await t.access().orgs.setPrincipal(person.id, "external");
  await t.access().orgs.addMember(orgId, person.id, role, null);
  return person;
}
async function world(entitlements: { toolId: string; seats?: number | null }[] = []) {
  const staff = await t.person("olive@staff.example", { roles: ["owner"] });
  const org = await t
    .access()
    .orgs.create({ name: "Oakfield Academy", kind: "school", country: "GB", entitlements });
  const owner = await member("priya@oakfield.example", org.id, "owner");
  const admin = await member("tom@oakfield.example", org.id, "admin");
  await run(
    `INSERT INTO billing_plan (id, name, price_id, tools, self_serve, amount, currency, every) VALUES
     ('live', 'Live for schools', 'price_live', '{live}', false, 1200, 'gbp', 'year'),
     ('quiz', 'Quiz', 'price_quiz', '{financial-quiz}', true, 600, 'gbp', 'year')`,
  );
  t.mails.length = 0;
  const tool = async (id: string) =>
    (await t.access().orgs.get(org.id))!.entitlements.find((e) => e.toolId === id);
  const start = async (more: object = {}) => {
    const res = await staff.post(`/api/admin/orgs/${org.id}/billing/start`, {
      planId: "live",
      seats: 30,
      days: 30,
      ...more,
    });
    return { status: res.status, body: (await res.json()) as Record<string, unknown> };
  };
  const subscription = () => [...stripe.subscriptions.values()].at(-1)!;
  return { staff, org, owner, admin, tool, start, subscription };
}
const jobs = (name: string) =>
  runDueJobs(
    { env: t.env, sql: t.sql, access: t.access(), fetch: t.fetch } as Parameters<
      typeof runDueJobs
    >[0],
    { force: true, jobs: JOBS.filter((j) => j.name === name) },
  );
const day = 86_400;
const now = () => Math.floor(Date.now() / 1000);

describe("talking to Stripe", () => {
  it("writes nested values the way Stripe reads them", () => {
    expect(
      decodeURIComponent(encode({ a: [{ b: 1, c: { d: true } }], e: null, f: undefined, g: "x" })),
    ).toBe("a[0][b]=1&a[0][c][d]=true&g=x");
  });
  it("accepts only a recent message signed with our secret", async () => {
    const good = await signStripe(SECRET, "{}");
    expect(await verifyStripe(SECRET, good, "{}")).toBe(true);
    expect(await verifyStripe(SECRET, good, "{ }")).toBe(false);
    expect(await verifyStripe("whsec_other", good, "{}")).toBe(false);
    expect(await verifyStripe(SECRET, null, "{}")).toBe(false);
    expect(await verifyStripe(SECRET, "t=1,v1=zz", "{}")).toBe(false);
    const old = await signStripe(SECRET, "{}", Date.now() - 600_000);
    expect(await verifyStripe(SECRET, old, "{}")).toBe(false);
    // While the secret is changed, Stripe signs with both.
    expect(await verifyStripe(SECRET, `${good},v1=${"0".repeat(64)}`, "{}")).toBe(true);
  });
  it("counts money in the currency's own smallest coin", () => {
    expect(money(120000, "gbp")).toBe("£1,200.00");
    expect(money(500, "jpy")).toContain("500");
  });
});

describe("webhooks", () => {
  it("is closed while billing is off, and to anybody without the secret", async () => {
    const event = { id: "evt_1", type: "invoice.paid", data: { object: { id: "in_1" } } };
    expect((await deliver(event, "whsec_wrong")).status).toBe(400);
    t.env.STRIPE_BILLING_ENABLED = "false";
    expect((await deliver(event)).status).toBe(503);
    expect(await run(`SELECT * FROM stripe_event`)).toHaveLength(0);
  });

  it("deals with a message once, however often it arrives", async () => {
    const w = await world();
    await w.start();
    const event = events.find((e) => e.type === "customer.subscription.created")!;
    expect(await (await deliver(event)).json()).toMatchObject({ outcome: "done" });
    const calls = stripe.calls.length;
    expect(await (await deliver(event)).json()).toMatchObject({ outcome: "repeat" });
    expect(stripe.calls).toHaveLength(calls);
    expect(await run(`SELECT * FROM billing_subscription`)).toHaveLength(1);
  });

  it("tries again when Stripe could not be asked", async () => {
    const w = await world();
    await w.start();
    w.subscription().items.data[0].quantity = 45;
    const event = stripe.emit("customer.subscription.updated", w.subscription());
    stripe.down = true;
    expect((await deliver(event)).status).toBe(500);
    expect((await w.tool("live"))!.seats).toBe(30);
    stripe.down = false;
    expect(await (await deliver(event)).json()).toMatchObject({ outcome: "done" });
    expect((await w.tool("live"))!.seats).toBe(45);
  });

  it("does not mind the order they come in", async () => {
    const w = await world();
    await w.start();
    const old = structuredClone(w.subscription());
    w.subscription().status = "canceled";
    await tell("customer.subscription.deleted", w.subscription());
    // An older message, still saying "active". What Stripe says now is what counts.
    await tell("customer.subscription.updated", old);
    expect(await run(`SELECT status FROM billing_subscription`)).toEqual([{ status: "canceled" }]);
    expect((await t.access().orgs.resolve(w.owner.id)).entitlements).toHaveLength(0);
  });

  it("leaves other LifeSmart products on the same Stripe account alone", async () => {
    await world();
    const other = stripe.subscribe("cus_buzzer", "price_live", 1);
    const res = await tell("customer.subscription.created", other);
    expect(await res.json()).toMatchObject({ outcome: "not ours" });
    expect(await run(`SELECT * FROM billing_subscription`)).toHaveLength(0);
    expect(await (await tell("customer.created", { id: "cus_1" })).json()).toMatchObject({
      outcome: "ignored",
    });
  });
});

describe("subscriptions turn tools on and off", () => {
  it("starts one by invoice, and the tool comes on with its seats", async () => {
    const w = await world();
    expect(await w.start()).toMatchObject({ status: 200 });
    expect(await w.tool("live")).toMatchObject({
      status: "active",
      seats: 30,
      endsAt: null,
      billed: true,
    });
    const asked = stripe.calls.find((c) => c.path === "/subscriptions" && c.method === "POST")!;
    expect(asked.body).toMatchObject({ collection_method: "send_invoice", days_until_due: "30" });
    expect(stripe.customers.values().next().value).toMatchObject({
      name: "Oakfield Academy",
      email: "priya@oakfield.example",
    });
    // The same tool cannot be sold twice.
    expect((await w.start()).status).toBe(409);
    expect(stripe.subscriptions.size).toBe(1);
  });

  it("pressed twice at the same moment is still one subscription", async () => {
    const w = await world();
    const both = await Promise.all([w.start(), w.start()]);
    expect(both.map((r) => r.status)).toContain(200);
    expect(stripe.subscriptions.size).toBe(1);
    expect(stripe.customers.size).toBe(1);
  });

  it("follows trials, late payments, and giving up", async () => {
    const w = await world();
    await w.start();
    const s = w.subscription();
    const set = async (status: string) => {
      s.status = status;
      await tell("customer.subscription.updated", s);
      const open = (await t.access().orgs.resolve(w.owner.id)).entitlements;
      return [(await w.tool("live"))!.status, open.length];
    };
    expect(await set("trialing")).toEqual(["trial", 1]);
    expect(await set("past_due")).toEqual(["active", 1]);
    expect(await set("unpaid")).toEqual(["active", 0]);
    expect((await w.tool("live"))!.billed).toBe(false);
    expect(await set("active")).toEqual(["active", 1]);
    expect(await set("paused")).toEqual(["active", 0]);
  });

  it("brings back what staff had set by hand when a subscription ends", async () => {
    const w = await world([{ toolId: "live", seats: 12 }]);
    await w.start();
    expect(await w.tool("live")).toMatchObject({ seats: 30, billed: true });
    // A second change must not remember the paid seats as the hand-made ones.
    w.subscription().items.data[0].quantity = 50;
    await tell("customer.subscription.updated", w.subscription());
    w.subscription().status = "canceled";
    await tell("customer.subscription.deleted", w.subscription());
    expect(await w.tool("live")).toMatchObject({
      status: "active",
      seats: 12,
      endsAt: null,
      billed: false,
    });
  });

  it("never touches a tool the subscription is not for", async () => {
    const w = await world([{ toolId: "networth", seats: 7 }]);
    await w.start();
    w.subscription().status = "canceled";
    await tell("customer.subscription.deleted", w.subscription());
    expect(await w.tool("networth")).toMatchObject({ status: "active", seats: 7, billed: false });
  });

  it("says when access ends once it is not renewing, and takes that back", async () => {
    const w = await world();
    await w.start();
    const cancel = (yes: boolean) =>
      w.staff.post(`/api/admin/orgs/${w.org.id}/billing/cancel`, {
        subscription: w.subscription().id,
        cancel: yes,
      });
    expect((await cancel(true)).status).toBe(200);
    const ends = w.subscription().items.data[0].current_period_end * 1000;
    expect((await w.tool("live"))!.endsAt!.getTime()).toBe(ends);
    expect((await cancel(false)).status).toBe(200);
    expect((await w.tool("live"))!.endsAt).toBeNull();
  });

  it("does not let a paid tool be changed by hand", async () => {
    const w = await world();
    await w.start();
    const at = `/api/admin/orgs/${w.org.id}/entitlements`;
    const res = await w.staff.post(at, { toolId: "live", seats: 500 });
    expect(res.status).toBe(409);
    expect((await w.staff.post(`${at}/remove`, { toolId: "live" })).status).toBe(409);
    expect((await w.tool("live"))!.seats).toBe(30);
    expect((await w.staff.post(at, { toolId: "networth", seats: 5 })).status).toBe(200);
  });
});

describe("seats", () => {
  it("charges now for more, and refuses fewer than are in use", async () => {
    const w = await world();
    await w.start();
    const s = w.subscription();
    const change = (seats: number) =>
      w.staff.post(`/api/admin/orgs/${w.org.id}/billing/seats`, {
        subscription: s.id,
        item: s.items.data[0].id,
        seats,
      });
    expect((await change(35)).status).toBe(200);
    expect(stripe.calls.filter((c) => c.method === "POST").at(-1)!.body).toMatchObject({
      proration_behavior: "always_invoice",
    });
    expect((await w.tool("live"))!.seats).toBe(35);
    expect((await change(1)).status).toBe(400);
    expect((await change(0)).status).toBe(400);
    expect((await change(5)).status).toBe(200);
    expect(stripe.calls.filter((c) => c.method === "POST").at(-1)!.body).toMatchObject({
      proration_behavior: "create_prorations",
    });
  });

  it("saying yes to more seats changes what is paid", async () => {
    const w = await world();
    await w.start();
    const ask = await w.owner.post(`/api/orgs/${w.org.id}/requests`, {
      kind: "seats",
      toolId: "live",
      seats: 60,
    });
    expect(ask.status).toBe(200);
    const [request] = await run(`SELECT id FROM organisation_request`);
    const answer = () =>
      w.staff.post(`/api/admin/requests/org/${String(request!.id)}`, { approve: true });
    stripe.down = true;
    expect((await answer()).status).toBe(502);
    stripe.down = false;
    expect((await answer()).status).toBe(200);
    expect(w.subscription().items.data[0].quantity).toBe(60);
    expect((await w.tool("live"))!.seats).toBe(60);
  });
});

describe("paying by card", () => {
  const checkout = (w: Awaited<ReturnType<typeof world>>, who = w.owner, body: object = {}) =>
    who.post(`/api/orgs/${w.org.id}/billing/checkout`, { planId: "quiz", seats: 20, ...body });

  it("sends an owner to Stripe, and turns the tool on only once it is paid", async () => {
    const w = await world();
    const res = await checkout(w);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { next: string }).next).toContain("/billing?paid=1");
    const sent = stripe.calls.filter((c) => c.path === "/checkout/sessions").at(-1)!.body;
    expect(sent).toMatchObject({ mode: "subscription", line_items: [{ quantity: "20" }] });
    expect(sent.integration_identifier).toMatch(/_[a-z]{8}$/);
    expect(sent).not.toHaveProperty("payment_method_types");
    expect(await w.tool("financial-quiz")).toBeUndefined();
    stripe.pay([...stripe.sessions.values()][0]!);
    await catchUp();
    expect(await w.tool("financial-quiz")).toMatchObject({ seats: 20, billed: true });
    expect((await checkout(w)).status).toBe(400);
  });

  it("closes the last payment page before opening another", async () => {
    const w = await world();
    await checkout(w);
    await checkout(w, w.owner, { seats: 25 });
    expect([...stripe.sessions.values()].map((s) => s.status)).toEqual(["expired", "open"]);
  });

  it("is only for owners, and only for plans on offer", async () => {
    const w = await world();
    expect((await checkout(w, w.admin)).status).toBe(403);
    expect((await checkout(w, w.owner, { planId: "live" })).status).toBe(404);
    expect((await checkout(w, w.owner, { seats: "lots" })).status).toBe(400);
    expect((await w.admin.post(`/api/orgs/${w.org.id}/billing/manage`, {})).status).toBe(403);
    stripe.down = true;
    const down = await checkout(w);
    expect(down.status).toBe(502);
    expect(await down.text()).not.toContain("Down");
  });
});

describe("invoices and reminders", () => {
  it("shows an organisation its own invoices and nobody else's", async () => {
    const w = await world();
    await w.start();
    await catchUp();
    const other = await t.access().orgs.create({ name: "Hill", kind: "school", country: "GB" });
    await run(`INSERT INTO billing_customer VALUES ($1, 'cus_hill')`, [other.id]);
    const theirs = stripe.invoice("cus_hill", 99900, {});
    await tell("invoice.paid", theirs);
    const page = await (await w.owner.get("/org/oakfield-academy/billing")).text();
    expect(page).toContain("£360.00");
    expect(page).toContain("https://invoice.stripe.com/i/");
    expect(page).toContain("Payment details");
    expect(page).not.toContain("£999.00");
    const seen = await (await w.admin.get("/org/oakfield-academy/billing")).text();
    expect(seen).toContain("£360.00");
    expect(seen).not.toContain("Payment details");
  });

  it("writes to whoever pays when a card fails, once for each try", async () => {
    const w = await world();
    await w.start();
    await catchUp();
    await run(`UPDATE organisation SET contacts = $2::jsonb WHERE id = $1`, [
      w.org.id,
      JSON.stringify({ billing: { email: "finance@oakfield.example" } }),
    ]);
    t.mails.length = 0;
    const customer = w.subscription().customer;
    const invoice = stripe.invoice(customer, 5000, {
      status: "open",
      attempt_count: 1,
      collection_method: "charge_automatically",
    });
    await tell("invoice.payment_failed", invoice);
    await tell("invoice.updated", invoice);
    expect(t.mails.map((m) => m.to).sort()).toEqual([
      "finance@oakfield.example",
      "priya@oakfield.example",
    ]);
    expect(t.mails[0]!.text).toContain("£50.00");
    invoice.attempt_count = 2;
    await tell("invoice.payment_failed", invoice);
    expect(t.mails).toHaveLength(4);
    const home = await (await w.owner.get("/org/oakfield-academy")).text();
    expect(home).toContain("1 payment is late.");
  });

  it("chases a late invoice at 1, 7 and 14 days, and warns before a renewal", async () => {
    const w = await world();
    await w.start();
    await catchUp();
    t.mails.length = 0;
    const invoice = [...stripe.invoices.values()][0]!;
    const late = async (days: number) => {
      invoice.due_date = now() - days * day - 60;
      await tell("invoice.overdue", invoice);
      await jobs("billing-reminders");
      return t.mails.splice(0).length;
    };
    expect(await late(0)).toBe(0);
    expect(await late(1)).toBe(1);
    expect(await late(2)).toBe(0);
    expect(await late(7)).toBe(1);
    expect(await late(20)).toBe(1);
    expect(await late(21)).toBe(0);
    invoice.status = "paid";
    await tell("invoice.paid", invoice);
    w.subscription().items.data[0].current_period_end = now() + 20 * day;
    await tell("customer.subscription.updated", w.subscription());
    await jobs("billing-reminders");
    await jobs("billing-reminders");
    expect(t.mails).toHaveLength(1);
    expect(t.mails[0]!.subject).toContain("renews on");
  });

  it("puts right what a lost message left wrong", async () => {
    const w = await world();
    await w.start();
    events.length = 0;
    w.subscription().items.data[0].quantity = 99;
    expect((await jobs("billing"))[0]!.outcome).toBe("ok");
    expect((await w.tool("live"))!.seats).toBe(99);
    expect(await run(`SELECT * FROM billing_invoice`)).toHaveLength(1);
  });

  it("tells connected apps only when something changed", async () => {
    const w = await world();
    await w.start();
    await run(
      `INSERT INTO webhook_endpoint (id, name, url, events, secret)
       SELECT 'hook', 'Home', 'https://home.example/hook', array_agg(DISTINCT e), 'x'
       FROM unnest(ARRAY['organisation.tool_changed']) e`,
    );
    const sent = async () => (await run(`SELECT * FROM webhook_event`)).length;
    await jobs("billing");
    await jobs("billing");
    expect(await sent()).toBe(0);
    w.subscription().items.data[0].quantity = 31;
    await jobs("billing");
    expect(await sent()).toBe(1);
  });

  it("tells LifeSmart when a payment is refunded or disputed", async () => {
    const w = await world();
    await w.start();
    t.mails.length = 0;
    const customer = w.subscription().customer;
    stripe.charges.set("ch_1", { id: "ch_1", customer, amount: 36000, currency: "gbp" });
    await tell("charge.dispute.created", { id: "dp_1", charge: "ch_1" });
    expect(t.mails.map((m) => m.to)).toEqual(["olive@staff.example"]);
    expect(t.mails[0]!.text).toContain("is being disputed");
    expect(await w.tool("live")).toMatchObject({ billed: true });
  });
});

describe("switched off", () => {
  it("changes nothing, and leaves tools as they are", async () => {
    const w = await world([{ toolId: "networth", seats: 7 }]);
    await w.start();
    t.env.STRIPE_BILLING_ENABLED = "false";
    const calls = stripe.calls.length;
    expect((await w.start({ planId: "quiz" })).status).toBe(409);
    await jobs("billing");
    await jobs("billing-reminders");
    expect(stripe.calls).toHaveLength(calls);
    expect(await w.tool("live")).toMatchObject({ status: "active", seats: 30 });
    expect(await w.tool("networth")).toMatchObject({ status: "active", seats: 7 });
    // Its invoices can still be read.
    expect((await w.owner.get("/org/oakfield-academy/billing")).status).toBe(200);
  });
  it("has no billing page for an organisation that never paid", async () => {
    const w = await world();
    t.env.STRIPE_BILLING_ENABLED = "false";
    expect((await w.owner.get("/org/oakfield-academy/billing")).status).toBe(404);
    expect(await (await w.owner.get("/org/oakfield-academy")).text()).not.toContain("/billing");
  });
});

describe("plans", () => {
  it("adds one from a price in Stripe, and stops offering it", async () => {
    const w = await world();
    stripe.price("price_both", 9900, {
      recurring: { interval: "month", interval_count: 3, usage_type: "licensed" },
    });
    stripe.price("price_once", 100, { recurring: null });
    const add = (more: object) =>
      w.staff.post("/api/admin/billing/plans", {
        name: "Everything",
        priceId: "price_both",
        perSeat: "all",
        "tool-live": true,
        "tool-networth": true,
        ...more,
      });
    expect((await add({ priceId: "price_once" })).status).toBe(400);
    expect((await add({ priceId: "price_gone" })).status).toBe(502);
    expect((await add({ "tool-live": false, "tool-networth": false })).status).toBe(400);
    expect((await add({})).status).toBe(200);
    expect((await add({})).status).toBe(400);
    const [plan] = await run(`SELECT * FROM billing_plan WHERE name = 'Everything'`);
    expect(plan).toMatchObject({ per_seat: false, every: "3 months", amount: 9900 });
    // One price for everybody has no seat limit.
    expect((await w.start({ planId: plan!.id })).status).toBe(200);
    expect(await w.tool("networth")).toMatchObject({ seats: null, billed: true });
    const at = `/api/admin/billing/plans/${String(plan!.id)}`;
    expect((await w.staff.post(at, { archived: true })).status).toBe(200);
    const page = await (await w.staff.get("/admin/billing")).text();
    expect(page).toContain("No longer offered");
    // Whoever has it keeps it.
    await tell("customer.subscription.updated", w.subscription());
    expect(await w.tool("networth")).toMatchObject({ billed: true });
  });
  it("is only for staff who can turn tools on", async () => {
    const w = await world();
    const viewer = await t.person("vik@staff.example", { roles: ["viewer"] });
    for (const who of [viewer, w.owner]) {
      const res = await who.post(`/api/admin/orgs/${w.org.id}/billing/start`, {});
      expect(res.status).toBe(403);
    }
  });
});
