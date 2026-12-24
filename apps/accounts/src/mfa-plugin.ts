import type { BetterAuthPlugin, GenericEndpointContext } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import type { AccessStore } from "./access";
import { forgetTrustedDevices, mfaRequired, wouldLeaveWithout } from "./mfa";

/**
 * LifeSmart rules around Better Auth's twoFactor and passkey plugins (ENG-35):
 *
 * - "Remember this device" for the second step only works for people whose role does not require
 *   a strong sign-in. Everyone else is asked every time.
 * - Someone whose role requires a strong sign-in cannot remove their last factor.
 * - Enrolment, use of a backup code, regeneration, removal and passkey changes are audited.
 *   Codes, secrets and passkey material never go in the audit detail.
 */
const CHALLENGE_PREFIX = "/two-factor/verify-";

const AUDITED: Record<string, string> = {
  "/two-factor/enable": "mfa.totp.setup_started",
  "/two-factor/disable": "mfa.totp.disabled",
  "/two-factor/generate-backup-codes": "mfa.backup_codes.regenerated",
  "/two-factor/verify-backup-code": "mfa.backup_code.used",
  "/passkey/verify-registration": "mfa.passkey.added",
  "/passkey/delete-passkey": "mfa.passkey.removed",
  "/passkey/update-passkey": "mfa.passkey.renamed",
};

export function mfaPlugin(deps: {
  access: AccessStore;
  /** Legacy admin flag is the Better Auth role, so the caller passes it through. */
  legacyAdmin: (user: { role?: string | null }) => boolean;
}): BetterAuthPlugin {
  type Person = { id: string; email: string; role?: string | null };
  const effectiveFor = (user: Person) =>
    deps.access.effectivePermissions(user.id, {
      email: user.email,
      legacyAdmin: deps.legacyAdmin(user),
    });
  /** Who the code is for, from the signed cookie Better Auth set after the password step. */
  async function challengedUser(ctx: GenericEndpointContext): Promise<Person | null> {
    const cookie = ctx.context.createAuthCookie("two_factor");
    const identifier = await ctx.getSignedCookie(cookie.name, ctx.context.secret);
    if (!identifier) return null;
    const row = await ctx.context.internalAdapter.findVerificationValue(identifier);
    return row ? ctx.context.internalAdapter.findUserById(row.value) : null;
  }
  return {
    id: "lifesmart-mfa",
    hooks: {
      before: [
        {
          // Someone promoted to a role that needs a strong sign-in loses any earlier shortcut.
          matcher: (ctx) => ctx.path === "/sign-in/email",
          handler: createAuthMiddleware(async (ctx) => {
            const cookie = ctx.context.createAuthCookie("trust_device");
            if (!ctx.getCookie(cookie.name)) return;
            const email = (ctx.body as { email?: unknown } | undefined)?.email;
            if (typeof email !== "string") return;
            const found = await ctx.context.internalAdapter.findUserByEmail(email.toLowerCase());
            if (!found || !mfaRequired(await effectiveFor(found.user))) return;
            await forgetTrustedDevices(ctx.context, found.user.id);
          }),
        },
        {
          matcher: (ctx) => Boolean(ctx.path?.startsWith(CHALLENGE_PREFIX)),
          handler: createAuthMiddleware(async (ctx) => {
            const body = (ctx.body ?? {}) as Record<string, unknown>;
            if (!body.trustDevice) return;
            const user = await challengedUser(ctx);
            if (user && !mfaRequired(await effectiveFor(user))) return;
            return { context: { ...ctx, body: { ...body, trustDevice: false } } };
          }),
        },
        {
          matcher: (ctx) =>
            ctx.path === "/two-factor/disable" || ctx.path === "/passkey/delete-passkey",
          handler: createAuthMiddleware(async (ctx) => {
            const session = await getSessionFromCtx(ctx);
            if (!session) return;
            const user = session.user as typeof session.user & { role?: string | null };
            if (!mfaRequired(await effectiveFor(user))) return;
            const body = (ctx.body ?? {}) as { id?: unknown };
            const removing =
              ctx.path === "/two-factor/disable"
                ? { totp: true }
                : { passkeyId: typeof body.id === "string" ? body.id : "" };
            if (await wouldLeaveWithout(ctx.context, user.id, removing)) {
              throw new APIError("BAD_REQUEST", {
                code: "MFA_REQUIRED_FOR_ROLE",
                message:
                  "Your role requires two-step sign-in or a passkey. Add another one before removing this.",
              });
            }
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) =>
            Boolean(ctx.path && (ctx.path in AUDITED || ctx.path.startsWith(CHALLENGE_PREFIX))),
          handler: createAuthMiddleware(async (ctx) => {
            if (ctx.context.returned instanceof Error) return;
            const path = ctx.path ?? "";
            let action = AUDITED[path];
            const session = ctx.context.session ?? null;
            const fresh = ctx.context.newSession ?? null;
            if (!action && path === "/two-factor/verify-totp") {
              // A sign-in challenge arrives with the short-lived two_factor cookie from the
              // password step; confirming enrolment arrives with a normal session instead.
              const cookies = ctx.request?.headers.get("cookie") ?? "";
              action = /(^|[;\s])[^=;\s]*two_factor=/.test(cookies)
                ? "mfa.totp.challenge_passed"
                : "mfa.totp.enabled";
            }
            if (!action) return;
            const actor = (fresh ?? session)?.user;
            if (!actor) return;
            // Enrolling a second step or a passkey completes the welcome checklist's
            // security step on its own.
            if (action === "mfa.totp.enabled" || action === "mfa.passkey.added") {
              await deps.access.setOnboardingProgress(actor.id, { securityDone: true });
              // Older sessions were created without the new factor: end them so every other
              // browser has to sign in again. The session making this change stays.
              const keep = (fresh ?? session)?.session?.id;
              const others = await ctx.context.adapter.findMany<{ id: string }>({
                model: "session",
                where: [{ field: "userId", value: actor.id }],
              });
              for (const old of others) {
                if (old.id === keep) continue;
                await ctx.context.adapter.delete({
                  model: "session",
                  where: [{ field: "id", value: old.id }],
                });
              }
            }
            await deps.access.audit({
              actorId: actor.id,
              actorEmail: actor.email,
              action,
              target: actor.id,
              detail: null,
              ip: ctx.request?.headers.get("cf-connecting-ip") ?? null,
            });
          }),
        },
      ],
    },
  };
}
