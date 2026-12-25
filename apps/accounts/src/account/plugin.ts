import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import type { EventDeps, EventType } from "./events";
import { recordEvent } from "./events";
import { isFresh, STEP_UP_REQUIRED } from "./step-up";

/** Better Auth endpoints that need a recent proof of identity, not just a signed-in browser. */
const SENSITIVE = new Set([
  "/passkey/generate-register-options",
  "/passkey/delete-passkey",
  "/two-factor/enable",
  "/two-factor/disable",
  "/two-factor/generate-backup-codes",
  "/unlink-account",
  "/link-social",
  "/delete-user",
]);

const EVENTS: Record<string, EventType> = {
  "/change-password": "password_changed",
  "/two-factor/disable": "totp_off",
  "/two-factor/generate-backup-codes": "backup_codes_new",
  "/two-factor/verify-backup-code": "backup_code_used",
  "/passkey/verify-registration": "passkey_added",
  "/passkey/delete-passkey": "passkey_removed",
  "/unlink-account": "google_unlinked",
};

/** Step-up before sensitive changes, and an entry in the person's own timeline after them. */
export function accountPlugin(deps: EventDeps): BetterAuthPlugin {
  return {
    id: "lifesmart-account",
    hooks: {
      before: [
        {
          matcher: (ctx) => SENSITIVE.has(ctx.path ?? ""),
          handler: createAuthMiddleware(async (ctx) => {
            // Server-side calls have no request: the caller has already checked.
            if (!ctx.request) return;
            const session = await getSessionFromCtx(ctx);
            // Turning two-step sign-in on with a password proves as much as a step-up would.
            if (session && ctx.path === "/two-factor/enable" && ctx.body?.password) {
              const accounts = await ctx.context.internalAdapter.findAccounts(session.user.id);
              if (accounts.some((a) => a.providerId === "credential" && a.password)) return;
            }
            if (!session || (await isFresh(deps.sql, session.session))) return;
            throw new APIError("FORBIDDEN", STEP_UP_REQUIRED);
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) =>
            Boolean(ctx.path && ctx.path in EVENTS) ||
            ctx.path === "/two-factor/verify-totp" ||
            ctx.path === "/passkey/verify-authentication",
          handler: createAuthMiddleware(async (ctx) => {
            if (ctx.context.returned instanceof Error) return;
            if (ctx.path === "/passkey/verify-authentication") {
              const id = (ctx.body as { response?: { id?: unknown } } | undefined)?.response?.id;
              if (typeof id === "string") {
                await deps.sql.query(
                  `UPDATE passkey SET last_used_at = now() WHERE credential_id = $1`,
                  [id],
                );
              }
              return;
            }
            const before = ctx.context.session?.user as
              { twoFactorEnabled?: boolean | null } | undefined;
            // Only the code that finishes setup matters: one typed at sign-in arrives without a
            // session, and one typed to confirm identity finds two-step sign-in already on.
            const type =
              ctx.path === "/two-factor/verify-totp"
                ? before && !before.twoFactorEnabled
                  ? "totp_on"
                  : null
                : ctx.path === "/unlink-account" && ctx.body?.providerId === "microsoft"
                  ? "microsoft_unlinked"
                  : EVENTS[ctx.path ?? ""];
            const now = ctx.context.newSession ?? ctx.context.session;
            if (!type || !now) return;
            await recordEvent(deps, now.user, type, {
              headers: ctx.request?.headers ?? ctx.headers ?? null,
              sessionId: now.session.id,
            });
          }),
        },
      ],
    },
  };
}
