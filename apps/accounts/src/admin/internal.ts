import type { Context } from "hono";
import type { AppEnv } from "./context";
import { carryCaller } from "../mcp/identity";

/**
 * Pages and bulk actions use the same JSON endpoints as everything else, in process. Marking the
 * request (not a header, which anyone could send) lets a bulk action count as one change.
 */
const known = new WeakMap<Request, { ok?: unknown }>();
/**
 * One page asks several endpoints. The first guard's answer (who, and what they may do) serves
 * the rest of that page, so each extra read costs only its own query.
 */
export const pageMemo = (request: Request) => known.get(request);

const batched = new WeakSet<Request>();
export const isBatched = (request: Request) => batched.has(request);

type Fetcher = {
  request: (req: Request, init: undefined, env: AppEnv["Bindings"]) => Response | Promise<Response>;
};

export async function callSelf<T = Record<string, unknown>>(
  app: unknown,
  c: Context<AppEnv>,
  path: string,
  opts: { method?: string; body?: unknown; batch?: boolean; memo?: { ok?: unknown } } = {},
): Promise<{ ok: boolean; status: number; data: T }> {
  const headers = new Headers();
  for (const name of ["cookie", "user-agent", "cf-connecting-ip", "x-request-id"]) {
    const value = c.req.header(name);
    if (value) headers.set(name, value);
  }
  const method = opts.method ?? "GET";
  if (method !== "GET") {
    // Never vouch for a request that came from somewhere else.
    const origin = c.req.header("origin");
    if (origin) headers.set("origin", origin);
    headers.set("content-type", "application/json");
  }
  const request = new Request(new URL(path, c.env.ACCOUNTS_URL), {
    method,
    headers,
    body: method === "GET" ? undefined : JSON.stringify(opts.body ?? {}),
  });
  carryCaller(c.req.raw.headers, request.headers);
  if (opts.batch) batched.add(request);
  if (opts.memo && method === "GET") known.set(request, opts.memo);
  const res = await (app as Fetcher).request(request, undefined, c.env);
  const data = (await res.json().catch(() => ({}))) as T;
  return { ok: res.ok, status: res.status, data };
}
