import type { BetterAuthPlugin } from "better-auth";
import { createAuthEndpoint } from "better-auth/api";
import { z } from "zod";

/** The path Better Auth gives an endpoint that has none. No request can have it. */
export const LISTED_PATH = "virtual:";

/**
 * Ends sessions and makes accounts on behalf of our own routes. Never reachable over HTTP:
 * `auth.api` only.
 *
 * Better Auth tells connected apps that a session ended (OIDC back-channel logout) only when it
 * runs inside one of its endpoints. Calling the internal adapter from our routes would sign
 * people out here and leave every other app signed in.
 */
export const sessionPlugin = {
  id: "lifesmart-sessions",
  endpoints: {
    endSession: createAuthEndpoint.serverOnly(
      { method: "POST", body: z.object({ token: z.string() }) },
      async (ctx) => {
        await ctx.context.internalAdapter.deleteSession(ctx.body.token);
        return { ok: true };
      },
    ),
    endUserSessions: createAuthEndpoint.serverOnly(
      { method: "POST", body: z.object({ userId: z.string() }) },
      async (ctx) => {
        await ctx.context.internalAdapter.deleteUserSessions(ctx.body.userId);
        return { ok: true };
      },
    ),
    /** For someone an organisation's directory lists. The caller has checked the domain is proven. */
    createListedUser: createAuthEndpoint.serverOnly(
      { method: "POST", body: z.object({ email: z.string(), name: z.string() }) },
      async (ctx) => {
        const user = await ctx.context.internalAdapter.createUser(
          { ...ctx.body, emailVerified: true },
          { method: "scim" },
        );
        return { id: user.id };
      },
    ),
  },
} satisfies BetterAuthPlugin;
