import type { AlertEnv } from "./alerts";
import { sendAlerts } from "./alerts";
import type { Fetch } from "./checks";
import { runChecks } from "./checks";
import type { MonitorStore } from "./monitor";
import { statusPage } from "./page";

export interface Settings extends AlertEnv {
  ACCOUNTS_URL: string;
  STATUS_URL: string;
  HEARTBEAT_URL?: string;
  NOTICE_KEY?: string;
}

/** One round: check, write it down, tell people, and say that we are still here. */
export async function round(store: MonitorStore, env: Settings, fetcher: Fetch, clock = Date.now) {
  const results = await runChecks(fetcher, env.ACCOUNTS_URL);
  const now = clock();
  store.record(results, now);
  await sendAlerts(store, env, fetcher, now);
  if (env.HEARTBEAT_URL) {
    await fetcher(env.HEARTBEAT_URL, { signal: AbortSignal.timeout(5000) }).catch(() => {
      console.error(JSON.stringify({ event: "heartbeat.failed" }));
    });
  }
  return results;
}

const HEADERS = {
  "cache-control": "public, max-age=15",
  "content-security-policy":
    "default-src 'none'; style-src 'self'; img-src 'self'; font-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'",
  "referrer-policy": "strict-origin-when-cross-origin",
  "strict-transport-security": "max-age=31536000",
  "x-content-type-options": "nosniff",
};

const json = (body: unknown, status = 200, extra: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { "cache-control": "no-store", ...extra } });

async function sameKey(given: string, key: string) {
  const hash = async (text: string) =>
    new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text)));
  const [a, b] = await Promise.all([hash(given), hash(key)]);
  return a.reduce((diff, byte, i) => diff | (byte ^ b[i]!), 0) === 0;
}

export async function handle(
  request: Request,
  store: MonitorStore,
  env: Settings,
  now = Date.now(),
): Promise<Response> {
  const { pathname } = new URL(request.url);
  if (request.method === "GET" || request.method === "HEAD") {
    if (pathname === "/") {
      return new Response(statusPage(store.status(now), now, env.ACCOUNTS_URL), {
        headers: { ...HEADERS, "content-type": "text/html; charset=utf-8" },
      });
    }
    if (pathname === "/status.json") {
      return json(store.status(now), 200, {
        "access-control-allow-origin": "*",
        "cache-control": "public, max-age=15",
      });
    }
  }
  const notice = /^\/notices(?:\/(\d{1,9}))?$/.exec(pathname);
  if (!notice) return json({ message: "There is nothing here." }, 404);
  const key = env.NOTICE_KEY ?? "";
  const given = /^Bearer (.+)$/.exec(request.headers.get("authorization") ?? "")?.[1] ?? "";
  if (key.length < 32 || !(await sameKey(given, key))) {
    return json({ message: "This needs the notice key." }, 401);
  }
  if (request.method === "DELETE" && notice[1]) {
    const gone = store.removeNotice(Number(notice[1]));
    return gone ? json({ ok: true }) : json({ message: "That notice is not there." }, 404);
  }
  if (request.method === "POST" && !notice[1]) {
    const body = (await request.json().catch(() => null)) as Record<string, unknown> | null;
    const [title, text] = [body?.title, body?.text].map((v) =>
      typeof v === "string" ? v.trim() : "",
    );
    if (!title || !text || title.length > 100 || text.length > 1000) {
      return json(
        { message: "Send a title (up to 100 letters) and a text (up to 1,000 letters)." },
        400,
      );
    }
    return json({ id: store.addNotice(title, text, now) }, 201);
  }
  return json({ message: "Use POST to add a notice, or DELETE to remove one." }, 405);
}
