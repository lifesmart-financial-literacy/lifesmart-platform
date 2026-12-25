import type { StripeEvent } from "../src/billing/sync";

/**
 * A small Stripe, in memory, for the local app and the tests. It keeps customers, subscriptions
 * and invoices, does what our own calls ask, and says what it would have sent as webhooks.
 * Card payments go through at once: there is no page to type a card into.
 */
type Any = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

/** items[0][price]=x back into { items: [{ price: "x" }] } */
function decode(form: URLSearchParams): Any {
  const out: Any = {};
  for (const [key, value] of form) {
    const path = key.replace(/\]/g, "").split("[");
    let at = out;
    path.forEach((part, i) => {
      if (i === path.length - 1) at[part] = value;
      else at = at[part] ??= /^\d+$/.test(path[i + 1]!) ? [] : {};
    });
  }
  return out;
}

export class FakeStripe {
  customers = new Map<string, Any>();
  subscriptions = new Map<string, Any>();
  invoices = new Map<string, Any>();
  prices = new Map<string, Any>();
  sessions = new Map<string, Any>();
  charges = new Map<string, Any>();
  /** Every call, to look at in tests. */
  calls: { method: string; path: string; body: Any; key: string | null }[] = [];
  down = false;
  private answered = new Map<string, Any>();
  private count = 0;

  constructor(
    private now: () => number = Date.now,
    /** Called with each message Stripe would send. */
    public onEvent: (event: StripeEvent) => void = () => {},
  ) {}

  id(kind: string) {
    return `${kind}_local${String(++this.count).padStart(4, "0")}`;
  }
  private at = (days = 0) => Math.floor(this.now() / 1000) + days * 86_400;

  emit(type: string, object: Any): StripeEvent {
    const event = { id: this.id("evt"), type, data: { object } } as StripeEvent;
    this.onEvent(event);
    return event;
  }

  price(id: string, amount: number | null, more: Any = {}) {
    const price = {
      id,
      active: true,
      currency: "gbp",
      unit_amount: amount,
      recurring: { interval: "year", interval_count: 1, usage_type: "licensed" },
      ...more,
    };
    this.prices.set(id, price);
    return price;
  }

  subscribe(customer: string, price: string, quantity: number, more: Any = {}) {
    const { startedDaysAgo = 0, ...rest } = more;
    const subscription = {
      id: this.id("sub"),
      customer,
      status: "active",
      collection_method: "charge_automatically",
      created: this.at(-startedDaysAgo),
      cancel_at: null,
      cancel_at_period_end: false,
      items: {
        data: [
          {
            id: this.id("si"),
            quantity,
            current_period_end: this.at(365 - startedDaysAgo),
            price: { id: price },
          },
        ],
      },
      ...rest,
    };
    this.subscriptions.set(subscription.id, subscription);
    return subscription;
  }

  invoice(customer: string, total: number, more: Any = {}) {
    const { daysAgo = 0, dueInDays = null, ...rest } = more;
    const id = this.id("in");
    const invoice = {
      id,
      customer,
      number: `LIFE-${String(this.invoices.size + 1).padStart(4, "0")}`,
      status: "paid",
      total,
      amount_remaining: rest.status === "open" ? total : 0,
      currency: "gbp",
      attempt_count: 0,
      collection_method: "send_invoice",
      due_date: dueInDays == null ? null : this.at(dueInDays),
      hosted_invoice_url: `https://invoice.stripe.com/i/${id}`,
      invoice_pdf: `https://pay.stripe.com/invoice/${id}/pdf`,
      created: this.at(-daysAgo),
      ...rest,
    };
    this.invoices.set(id, invoice);
    return invoice;
  }

  private list(from: Map<string, Any>, query: URLSearchParams) {
    const all = [...from.values()].filter(
      (x) =>
        (!query.get("customer") || x.customer === query.get("customer")) &&
        (!query.get("status") ||
          query.get("status") === "all" ||
          x.status === query.get("status")) &&
        (!query.get("created[gte]") || x.created >= Number(query.get("created[gte]"))),
    );
    const from_ = query.get("starting_after");
    const start = from_ ? all.findIndex((x) => x.id === from_) + 1 : 0;
    const size = Number(query.get("limit") ?? 10);
    return { data: all.slice(start, start + size), has_more: all.length > start + size };
  }

  private post(path: string, b: Any): Any | null {
    const [, kind, id, verb] = path.split("/");
    if (path === "/customers") {
      const customer = { id: this.id("cus"), ...b };
      this.customers.set(customer.id, customer);
      return customer;
    }
    if (path === "/subscriptions") {
      const item = b.items[0];
      const made = this.subscribe(b.customer, item.price, Number(item.quantity), {
        collection_method: b.collection_method,
      });
      this.emit("customer.subscription.created", made);
      const price = this.prices.get(item.price);
      const invoice = this.invoice(b.customer, (price?.unit_amount ?? 0) * Number(item.quantity), {
        status: "open",
        dueInDays: Number(b.days_until_due),
      });
      this.emit("invoice.finalized", invoice);
      return made;
    }
    if (kind === "subscriptions" && this.subscriptions.has(id!)) {
      const found = this.subscriptions.get(id!)!;
      for (const change of b.items ?? []) {
        const item = found.items.data.find((i: Any) => i.id === change.id);
        item.quantity = Number(change.quantity);
      }
      if (b.cancel_at_period_end) found.cancel_at_period_end = b.cancel_at_period_end === "true";
      this.emit("customer.subscription.updated", found);
      return found;
    }
    if (kind === "checkout" && verb && path.endsWith("/expire")) {
      const session = this.sessions.get(verb)!;
      session.status = "expired";
      return session;
    }
    if (path === "/checkout/sessions") {
      const session = {
        id: this.id("cs"),
        customer: b.customer,
        status: "open",
        url: b.success_url,
        ask: b,
      };
      this.sessions.set(session.id, session);
      return session;
    }
    if (path === "/billing_portal/sessions") return { url: b.return_url };
    return null;
  }

  /** What happens when somebody pays on the Checkout page. */
  pay(session: Any) {
    session.status = "complete";
    const line = session.ask.line_items[0];
    const made = this.subscribe(session.customer, line.price, Number(line.quantity));
    session.subscription = made.id;
    const price = this.prices.get(line.price);
    this.emit(
      "invoice.paid",
      this.invoice(session.customer, (price?.unit_amount ?? 0) * Number(line.quantity), {
        collection_method: "charge_automatically",
      }),
    );
    this.emit("checkout.session.completed", session);
    return made;
  }

  /** The answer to one of our calls, or null when it is for somebody else. */
  answer(url: string, init?: RequestInit): Response | null {
    if (!url.startsWith("https://api.stripe.com/v1")) return null;
    if (this.down) return Response.json({ error: { message: "Down" } }, { status: 503 });
    const { pathname, searchParams } = new URL(url);
    const path = pathname.replace("/v1", "");
    const method = init?.method ?? "GET";
    const key = new Headers(init?.headers).get("idempotency-key");
    const body = decode(new URLSearchParams(String(init?.body ?? "")));
    this.calls.push({ method, path, body, key });
    if (key && this.answered.has(key)) return Response.json(this.answered.get(key));
    const lists: Record<string, Map<string, Any>> = {
      "/subscriptions": this.subscriptions,
      "/invoices": this.invoices,
      "/checkout/sessions": this.sessions,
    };
    const [, kind, id] = path.split("/");
    const one: Record<string, Map<string, Any>> = {
      subscriptions: this.subscriptions,
      invoices: this.invoices,
      prices: this.prices,
      charges: this.charges,
    };
    const found =
      method === "POST"
        ? this.post(path, body)
        : lists[path]
          ? this.list(lists[path], searchParams)
          : one[kind!]?.get(id!);
    if (!found) {
      return Response.json(
        { error: { message: `No such ${kind}: '${id}'`, code: "resource_missing" } },
        { status: 404 },
      );
    }
    if (key) this.answered.set(key, structuredClone(found));
    return Response.json(found);
  }
}

/** The header Stripe would send with a message. */
export async function signStripe(secret: string, body: string, at = Date.now()) {
  const t = Math.floor(at / 1000);
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    text.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = await crypto.subtle.sign("HMAC", key, text.encode(`${t}.${body}`));
  const hex = [...new Uint8Array(mac)].map((n) => n.toString(16).padStart(2, "0")).join("");
  return `t=${t},v1=${hex}`;
}
