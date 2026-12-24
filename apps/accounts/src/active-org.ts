import type { Context } from "hono";
import { setCookie } from "hono/cookie";

/** The organisation this browser used last, so a new sign-in starts in the same place. */
export const ACTIVE_ORG_COOKIE = "ls_org";

export function rememberActiveOrg(c: Context, organisationId: string) {
  setCookie(c, ACTIVE_ORG_COOKIE, organisationId, {
    path: "/",
    httpOnly: true,
    secure: new URL(c.req.url).protocol === "https:",
    sameSite: "Lax",
    maxAge: 60 * 60 * 24 * 365,
  });
}
