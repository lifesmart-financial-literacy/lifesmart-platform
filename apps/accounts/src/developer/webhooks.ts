import { symmetricDecrypt, symmetricEncrypt } from "better-auth/crypto";
import { mailOwners, once } from "../admin/reminders";
import type { Sql } from "../db";
import type { JobContext } from "../jobs";
import { errorFields, log } from "../observability";

/**
 * Tells other systems when an account or organisation changes. Database triggers (migration 0027)
 * write the events; this file signs and sends them, in the Standard Webhooks format
 * (https://www.standardwebhooks.com), which the server SDK checks.
 */
export const WEBHOOK_EVENTS = {
  "user.created": "Someone gets an account",
  "user.disabled": "An account is disabled",
  "user.enabled": "An account is enabled again",
  "user.deleted": "An account is deleted",
  "user.email_changed": "Someone's email address changes",
  "user.roles_changed": "Someone's roles or permissions change",
  "session.ended": "A session ends: signed out, revoked or disabled",
  "organisation.member_added": "Someone joins an organisation",
  "organisation.member_removed": "Someone leaves an organisation",
  "organisation.member_role_changed": "Someone's role in an organisation changes",
  "organisation.tool_changed": "An organisation's tool starts, changes or pauses",
  "organisation.tool_removed": "An organisation loses a tool",
  "organisation.status_changed": "An organisation is suspended or turned back on",
} as const;
export type WebhookEventType = keyof typeof WEBHOOK_EVENTS;
export const isWebhookEvent = (value: string): value is WebhookEventType =>
  Object.hasOwn(WEBHOOK_EVENTS, value);

/** Minutes to wait after each failed attempt. The cron is hourly, so later ones land on the hour. */
const RETRY_MINUTES = [1, 55, 120, 240, 480, 1440];
export const MAX_ATTEMPTS = RETRY_MINUTES.length + 1;
const TIMEOUT_MS = 8000;
const BATCH = 25;

const base64 = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes));

export const newWebhookSecret = () => `whsec_${base64(crypto.getRandomValues(new Uint8Array(32)))}`;
export const sealSecret = (authSecret: string, secret: string) =>
  symmetricEncrypt({ key: authSecret, data: secret });

export async function signWebhook(secret: string, id: string, timestamp: number, body: string) {
  const raw = Uint8Array.from(atob(secret.replace(/^whsec_/, "")), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey("raw", raw, { name: "HMAC", hash: "SHA-256" }, false, [
    "sign",
  ]);
  const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);
  return `v1,${base64(new Uint8Array(await crypto.subtle.sign("HMAC", key, signed)))}`;
}

type Deps = Pick<JobContext, "sql" | "env" | "access" | "fetch">;

/** Sends everything that is due. Safe to run twice at once: a delivery is claimed before it goes. */
export async function deliverWebhooks(deps: Deps): Promise<Record<string, unknown>> {
  const { sql } = deps;
  // Moving next_at on is the claim. If the Worker dies half way, it comes due again.
  const due = await sql.query(
    `WITH due AS (
       SELECT d.id FROM webhook_delivery d JOIN webhook_endpoint e ON e.id = d.endpoint_id
       WHERE d.status = 'waiting' AND d.next_at <= now() AND e.enabled
       ORDER BY d.next_at LIMIT $1 FOR UPDATE OF d SKIP LOCKED
     ), claimed AS (
       UPDATE webhook_delivery d SET attempts = attempts + 1, last_at = now(),
              next_at = now() + interval '5 minutes'
       FROM due WHERE d.id = due.id RETURNING d.*
     )
     SELECT c.id, c.attempts, c.event_id, e.id AS endpoint_id, e.name, e.url, e.secret,
            v.type, v.data, v.created_at
     FROM claimed c JOIN webhook_endpoint e ON e.id = c.endpoint_id
     JOIN webhook_event v ON v.id = c.event_id`,
    [BATCH],
  );
  const results = await Promise.all(due.map((row) => send(deps, row)));
  const failed = results.filter((ok) => !ok).length;
  if (due.length) log("info", "webhooks.sent", { sent: due.length - failed, failed });
  await sql.query(`DELETE FROM webhook_event e WHERE created_at < now() - interval '30 days'
    AND NOT EXISTS (SELECT 1 FROM webhook_delivery d WHERE d.event_id = e.id AND d.status = 'waiting')`);
  return { sent: due.length - failed, failed };
}

async function send(deps: Deps, row: Record<string, unknown>): Promise<boolean> {
  const { sql, env } = deps;
  const attempts = Number(row.attempts);
  let status: number | null = null;
  let error: string | null = null;
  try {
    const body = JSON.stringify({
      type: row.type,
      timestamp: new Date(row.created_at as string).toISOString(),
      data: row.data,
    });
    const id = String(row.event_id);
    const timestamp = Math.floor(Date.now() / 1000);
    const secret = await symmetricDecrypt({
      key: env.BETTER_AUTH_SECRET,
      data: String(row.secret),
    });
    const res = await deps.fetch(String(row.url), {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "user-agent": "LifeSmart-Webhooks/1",
        "webhook-id": id,
        "webhook-timestamp": String(timestamp),
        "webhook-signature": await signWebhook(secret, id, timestamp, body),
      },
      body,
      // A redirect would carry the signed body somewhere nobody approved.
      redirect: "manual",
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    status = res.status;
    await res.body?.cancel();
    if (!res.ok) error = `Answered ${res.status}`;
  } catch (cause) {
    error =
      (cause as Error)?.name === "TimeoutError"
        ? "No answer within 8 seconds"
        : String(errorFields(cause).message).slice(0, 200);
  }
  const wait = RETRY_MINUTES[attempts - 1];
  const next = !error ? "delivered" : wait === undefined ? "failed" : "waiting";
  await sql.query(
    `UPDATE webhook_delivery SET status = $2, response_status = $3, error = $4,
       next_at = now() + make_interval(mins => $5::int) WHERE id = $1`,
    [row.id, next, status, error, wait ?? 0],
  );
  if (next === "failed") {
    const day = new Date().toISOString().slice(0, 10);
    if (await once(sql, `webhook:${String(row.endpoint_id)}:${day}`)) {
      await mailOwners(deps, "webhook_failing", `/admin/webhooks/${String(row.endpoint_id)}`, {
        name: String(row.name),
        error: error ?? "",
      });
    }
  }
  return !error;
}

/** Whether anything is waiting. One small indexed read, so it can follow every change. */
export async function webhooksDue(sql: Sql) {
  const [row] = await sql.query(
    `SELECT EXISTS (SELECT 1 FROM webhook_delivery WHERE status = 'waiting' AND next_at <= now()) AS due`,
  );
  return Boolean(row?.due);
}

export interface Webhook {
  id: string;
  name: string;
  url: string;
  events: string[];
  enabled: boolean;
  createdAt: string;
  waiting: number;
  failed: number;
  lastAt: string | null;
}

export interface Delivery {
  id: string;
  type: string;
  data: Record<string, unknown>;
  status: "waiting" | "delivered" | "failed";
  attempts: number;
  createdAt: string;
  lastAt: string | null;
  nextAt: string | null;
  error: string | null;
}

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

export async function listWebhooks(sql: Sql, id?: string): Promise<Webhook[]> {
  const rows = await sql.query(
    `SELECT e.*, d.waiting, d.failed, d.last_at FROM webhook_endpoint e
     LEFT JOIN LATERAL (
       SELECT count(*) FILTER (WHERE status = 'waiting' AND attempts > 0)::int AS waiting,
              count(*) FILTER (WHERE status = 'failed')::int AS failed, max(last_at) AS last_at
       FROM webhook_delivery WHERE endpoint_id = e.id
     ) d ON true
     WHERE $1::text IS NULL OR e.id = $1 ORDER BY lower(e.name)`,
    [id ?? null],
  );
  return rows.map((r) => ({
    id: String(r.id),
    name: String(r.name),
    url: String(r.url),
    events: r.events as string[],
    enabled: Boolean(r.enabled),
    createdAt: iso(r.created_at)!,
    waiting: Number(r.waiting),
    failed: Number(r.failed),
    lastAt: iso(r.last_at),
  }));
}

export async function listDeliveries(sql: Sql, endpointId: string): Promise<Delivery[]> {
  const rows = await sql.query(
    `SELECT d.*, e.type, e.data, e.created_at FROM webhook_delivery d
     JOIN webhook_event e ON e.id = d.event_id
     WHERE d.endpoint_id = $1 ORDER BY e.created_at DESC, d.id LIMIT 100`,
    [endpointId],
  );
  return rows.map((r) => ({
    id: String(r.id),
    type: String(r.type),
    data: r.data as Record<string, unknown>,
    status: r.status as Delivery["status"],
    attempts: Number(r.attempts),
    createdAt: iso(r.created_at)!,
    lastAt: iso(r.last_at),
    nextAt: r.status === "waiting" ? iso(r.next_at) : null,
    error: (r.error as string) ?? null,
  }));
}
