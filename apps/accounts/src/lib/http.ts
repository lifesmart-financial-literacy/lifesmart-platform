import type { Context } from "hono";
import type { Env } from "../env";
import { isTrustedOrigin } from "../origins";

type C = Context<{ Bindings: Env }>;

/**
 * Cookie-authenticated POSTs must come from a trusted origin (CSRF guard). Browsers
 * always send Origin on cross-origin and same-origin POSTs made with fetch.
 */
export const sameSiteRequest = (c: C): boolean => isTrustedOrigin(c.env, c.req.header("origin"));

export async function readJson<T = Record<string, unknown>>(c: C): Promise<Partial<T>> {
  try {
    const body = await c.req.json();
    return body && typeof body === "object" ? (body as Partial<T>) : {};
  } catch {
    return {};
  }
}
