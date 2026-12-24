import { createAuthMiddleware } from "better-auth/api";
import type { Env } from "./env";
import { verifyLegacyPassword } from "./firebase/legacy";
import type { LinkStore } from "./links";
import { log } from "./observability";

/**
 * Better Auth `before` hook: lazy migration of legacy Firebase email/password users.
 *
 * Runs on POST /api/auth/sign-in/email, inside Better Auth's router, so its rate
 * limiter and origin checks apply. When no LifeSmart account exists for the email and
 * Firebase (Home's project) accepts the password, we create the account with that
 * password and link the Firebase uid; Better Auth's own sign-in then proceeds normally.
 * An existing account is never touched, so this can't add a second password to an
 * account created another way (e.g. Google).
 */
export function legacyMigrationHook(env: Env, links: LinkStore, fetchImpl: typeof fetch) {
  return createAuthMiddleware(async (ctx) => {
    if (ctx.path !== "/sign-in/email") return;
    const apiKey = env.LEGACY_FIREBASE_WEB_API_KEY;
    const projectId = env.LEGACY_FIREBASE_PROJECT_ID;
    if (!apiKey || !projectId) return;

    const body = (ctx.body ?? {}) as { email?: unknown; password?: unknown };
    const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
    const password = typeof body.password === "string" ? body.password : "";
    if (!email || password.length < 8) return;

    const adapter = ctx.context.internalAdapter;
    if (await adapter.findUserByEmail(email)) return;

    const legacy = await verifyLegacyPassword(apiKey, email, password, fetchImpl);
    if (!legacy) return;

    const user = await adapter.createUser(
      {
        email,
        name: legacy.displayName || email.split("@")[0] || "LifeSmart user",
        emailVerified: false,
      },
      { method: "email-password" },
    );
    await adapter.linkAccount({
      userId: user.id,
      providerId: "credential",
      accountId: user.id,
      password: await ctx.context.password.hash(password),
    });
    await links.put(user.id, projectId, legacy.firebaseUid);
    // How we will know when nobody needs this any more: docs/infrastructure/legacy.md.
    log("info", "legacy.firebase_account_moved", { userId: user.id });
  });
}
