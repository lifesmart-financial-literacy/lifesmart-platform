import type { Env } from "../env";

/** The version these shapes are from. Stripe keeps answering in it until this is changed. */
const VERSION = "2026-12-16.endive";
const API = "https://api.stripe.com/v1";

type Params = { [key: string]: Value };
type Value = string | number | boolean | null | undefined | Value[] | Params;

export interface StripeSubscription {
  id: string;
  customer: string;
  status: string;
  collection_method: string;
  created: number;
  cancel_at: number | null;
  cancel_at_period_end: boolean;
  items: {
    data: { id: string; quantity?: number; current_period_end: number; price: { id: string } }[];
  };
}
export interface StripeInvoice {
  id: string;
  customer: string | null;
  number: string | null;
  status: string | null;
  total: number;
  amount_remaining: number;
  currency: string;
  attempt_count: number;
  collection_method: string;
  due_date: number | null;
  hosted_invoice_url?: string | null;
  invoice_pdf?: string | null;
  created: number;
}
export interface StripePrice {
  id: string;
  active: boolean;
  currency: string;
  unit_amount: number | null;
  recurring: { interval: string; interval_count: number; usage_type: string } | null;
}

export class StripeError extends Error {
  constructor(
    message: string,
    public status: number,
    public code: string | null,
  ) {
    super(message);
    this.name = "StripeError";
  }
}

/** Off unless it is turned on in so many words. See docs/infrastructure/stripe.md. */
export const billingOn = (env: Env) =>
  env.STRIPE_BILLING_ENABLED === "true" && Boolean(env.STRIPE_SECRET_KEY?.trim());

export const billingMode = (env: Env) =>
  /^[sr]k_live_/.test(env.STRIPE_SECRET_KEY ?? "") ? "live" : "test";

/** Stripe's own way of writing nested values in a form: items[0][price]=... */
export function encode(params: Params): string {
  const out = new URLSearchParams();
  const add = (key: string, value: Value) => {
    if (value == null) return;
    if (Array.isArray(value)) value.forEach((v, i) => add(`${key}[${i}]`, v));
    else if (typeof value === "object") {
      for (const [k, v] of Object.entries(value)) add(key ? `${key}[${k}]` : k, v);
    } else out.append(key, String(value));
  };
  add("", params);
  return out.toString();
}

export interface Stripe {
  get<T>(path: string, params?: Params): Promise<T>;
  /** `once`: the same key within a day gets the first answer again, and changes nothing twice. */
  post<T>(path: string, params: Params, once?: string): Promise<T>;
  /** Every item of a list, however many pages it takes. */
  all<T extends { id: string }>(path: string, params: Params): Promise<T[]>;
}

export function stripe(env: Env, fetcher: typeof fetch): Stripe {
  async function send<T>(url: string, init: RequestInit, headers: Record<string, string> = {}) {
    const res = await fetcher(`${API}${url}`, {
      ...init,
      signal: AbortSignal.timeout(15_000),
      headers: {
        authorization: `Bearer ${env.STRIPE_SECRET_KEY?.trim()}`,
        "stripe-version": VERSION,
        ...headers,
      },
    });
    const body = (await res.json().catch(() => null)) as {
      error?: { message?: string; code?: string };
    } | null;
    if (!res.ok || !body) {
      throw new StripeError(
        body?.error?.message ?? `Stripe answered ${res.status}`,
        res.status,
        body?.error?.code ?? null,
      );
    }
    return body as T;
  }
  const get = <T>(path: string, params: Params = {}) => {
    const query = encode(params);
    return send<T>(`${path}${query ? `?${query}` : ""}`, { method: "GET" });
  };
  return {
    get,
    post: <T>(path: string, params: Params, once?: string) =>
      send<T>(
        path,
        { method: "POST", body: encode(params) },
        {
          "content-type": "application/x-www-form-urlencoded",
          ...(once ? { "idempotency-key": once } : {}),
        },
      ),
    async all<T extends { id: string }>(path: string, params: Params) {
      const out: T[] = [];
      for (;;) {
        const page = await get<{ data: T[]; has_more: boolean }>(path, {
          ...params,
          limit: 100,
          starting_after: out.at(-1)?.id,
        });
        out.push(...page.data);
        if (!page.has_more || !page.data.length) return out;
      }
    },
  };
}

const TOLERANCE_SECONDS = 300;

/** Whether Stripe sent this, and sent it recently. */
export async function verifyStripe(
  secret: string,
  header: string | null,
  body: string,
  now = Date.now(),
): Promise<boolean> {
  const parts = (header ?? "").split(",").map((p) => p.trim().split("=") as [string, string]);
  const at = parts.find(([k]) => k === "t")?.[1] ?? "";
  if (!/^\d+$/.test(at) || Math.abs(now / 1000 - Number(at)) > TOLERANCE_SECONDS) return false;
  const text = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    text.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  for (const [name, value] of parts) {
    if (name !== "v1" || !/^[0-9a-f]{64}$/.test(value ?? "")) continue;
    const signature = Uint8Array.from(value.match(/../g)!, (hex) => parseInt(hex, 16));
    if (await crypto.subtle.verify("HMAC", key, signature, text.encode(`${at}.${body}`))) {
      return true;
    }
  }
  return false;
}
