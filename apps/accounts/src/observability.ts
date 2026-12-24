import { AsyncLocalStorage } from "node:async_hooks";
import type { Env } from "./env";

/**
 * Structured logs, request ids and background work.
 *
 * Every log line is one JSON object, so Workers Logs can filter on its fields. The request id
 * comes from AsyncLocalStorage, so code deep inside a store or an auth hook logs it without
 * having it passed down.
 */
interface RequestContext {
  requestId: string;
  env: Env;
  waitUntil?: (promise: Promise<unknown>) => void;
}

const storage = new AsyncLocalStorage<RequestContext>();

export type LogLevel = "info" | "warn" | "error";
export type LogFields = Record<string, unknown>;

/** Field names whose values never reach a log line. */
const SECRET = /pass(word)?|secret|token|cookie|authorization|api_?key|backup_?codes?|otp/i;

function redact(fields: LogFields): LogFields {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [
      key,
      SECRET.test(key) && typeof value !== "boolean" && typeof value !== "number"
        ? "[redacted]"
        : value,
    ]),
  );
}

export function errorFields(error: unknown): LogFields {
  if (!(error instanceof Error)) return { message: String(error) };
  const code = (error as { code?: unknown }).code;
  return {
    message: error.message,
    name: error.name,
    ...(typeof code === "string" ? { code } : {}),
    stack: error.stack?.split("\n").slice(0, 8).join("\n"),
  };
}

export function currentRequestId(): string | null {
  return storage.getStore()?.requestId ?? null;
}

export function log(level: LogLevel, event: string, fields: LogFields = {}): void {
  const line = JSON.stringify({
    level,
    event,
    requestId: currentRequestId() ?? undefined,
    ...redact(fields),
  });
  if (level === "error") console.error(line);
  else if (level === "warn") console.warn(line);
  else console.log(line);
}

/** Cloudflare's ray id when there is one, so a support reference matches the edge logs. */
export function requestIdFrom(headers: Headers): string {
  const ray = headers.get("cf-ray") ?? "";
  return /^[a-f0-9]{16}(-[A-Z]{3})?$/i.test(ray) ? ray : crypto.randomUUID();
}

export function withRequestContext<T>(context: RequestContext, fn: () => T): T {
  return storage.run(context, fn);
}

/**
 * Work that must finish but should not hold up the response. Workers cancel a promise nobody
 * waits for once the response is sent, so a bare `void promise` can silently lose an email.
 */
export function background(label: string, work: Promise<unknown>): void {
  const settled = work.catch((error) =>
    log("error", "background.failed", { label, ...errorFields(error) }),
  );
  try {
    storage.getStore()?.waitUntil?.(settled);
  } catch {
    // No execution context (tests): the promise still runs.
  }
}

const ALERT_EVERY_MS = 60_000;
const alerted = new Map<string, { at: number; suppressed: number }>();

/**
 * Logs an unexpected error and, when ERROR_WEBHOOK_URL is set, posts it there. Repeats of the
 * same failure on the same route are counted and sent at most once a minute per isolate.
 */
export function reportError(
  env: Env,
  error: unknown,
  fields: LogFields = {},
  fetchImpl: typeof fetch = fetch,
): void {
  const details = errorFields(error);
  log("error", "request.failed", { ...fields, ...details });
  const url = env.ERROR_WEBHOOK_URL?.trim();
  if (!url) return;
  const key = `${String(fields.route ?? "")}:${String(details.message)}`;
  const last = alerted.get(key);
  if (last && Date.now() - last.at < ALERT_EVERY_MS) {
    last.suppressed += 1;
    return;
  }
  const suppressed = last?.suppressed ?? 0;
  if (alerted.size > 200) alerted.clear();
  alerted.set(key, { at: Date.now(), suppressed: 0 });
  const summary = `accounts: ${String(details.message)}${fields.route ? ` on ${String(fields.route)}` : ""}`;
  background(
    "error-alert",
    fetchImpl(url, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // `text` is what Slack, Discord-compatible and Teams-compatible relays show.
      body: JSON.stringify({
        text: summary,
        service: "accounts",
        environment: new URL(env.ACCOUNTS_URL).hostname,
        requestId: currentRequestId(),
        suppressed,
        ...redact(fields),
        message: details.message,
      }),
    }),
  );
}
