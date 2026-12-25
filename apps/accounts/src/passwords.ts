import { t } from "./i18n";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware, getSessionFromCtx } from "better-auth/api";
import type { AccessStore } from "./access";
import { errorFields, log } from "./observability";

/**
 * Password rules, following NIST SP 800-63B and the NCSC: length first, no forced mixture of
 * character types, and nothing that is already known to attackers.
 *
 * They apply when a password is chosen. Existing shorter passwords keep working at sign-in.
 */
export const PASSWORD_MIN = 12;
export const PASSWORD_MAX = 128;

const PATHS: Record<string, "password" | "newPassword"> = {
  "/sign-up/email": "password",
  "/reset-password": "newPassword",
  "/change-password": "newPassword",
};

const RANGE_URL = "https://api.pwnedpasswords.com/range/";

/**
 * True when the password is in the Have I Been Pwned list. Only the first five characters of its
 * SHA-1 hash leave this server, and "Add-Padding" hides how many matches came back.
 * Fails open: their outage must not stop anyone setting a password.
 */
export async function isBreached(password: string, fetchImpl: typeof fetch): Promise<boolean> {
  try {
    const digest = await crypto.subtle.digest("SHA-1", new TextEncoder().encode(password));
    const hash = [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("")
      .toUpperCase();
    const res = await fetchImpl(RANGE_URL + hash.slice(0, 5), {
      headers: { "Add-Padding": "true" },
      signal: AbortSignal.timeout(2000),
    });
    if (!res.ok) throw new Error(`breach check answered ${res.status}`);
    return (await res.text()).split("\n").some((line) => {
      const [suffix, count] = line.trim().split(":");
      return suffix === hash.slice(5) && Number(count) > 0;
    });
  } catch (error) {
    log("warn", "password.breach_check_unavailable", errorFields(error));
    return false;
  }
}

/** Why a password cannot be used, or null. `personal` is the name and email it must not contain. */
export function weakness(
  password: string,
  personal: (string | null | undefined)[],
  min = PASSWORD_MIN,
): string | null {
  if (password.length < min) return t`Use at least ${min} characters.`;
  const lower = password.toLowerCase();
  if (new Set(lower).size < 6) return t("Use more than a few different characters.");
  const words = personal.flatMap((p) => (p ?? "").toLowerCase().split(/[@.\s]+/));
  if (words.some((word) => word.length >= 4 && lower.replace(word, "").length < 8)) {
    return t("Do not base your password on your name or email address.");
  }
  return null;
}

/** Whose password a reset link is for. */
async function resetUser(
  db: {
    findVerificationValue: (id: string) => Promise<{ value: string } | null | undefined>;
    findUserById: (id: string) => Promise<{ id: string; name: string; email: string } | null>;
  },
  token: unknown,
) {
  if (typeof token !== "string") return null;
  const row = await db.findVerificationValue(`reset-password:${token}`);
  return row ? db.findUserById(row.value) : null;
}

/** Checks every request that sets a password before Better Auth handles it. */
export function passwordPlugin(fetchImpl: typeof fetch, access: AccessStore): BetterAuthPlugin {
  return {
    id: "lifesmart-passwords",
    hooks: {
      before: [
        {
          matcher: (ctx) => Boolean(ctx.path && ctx.path in PATHS),
          handler: createAuthMiddleware(async (ctx) => {
            const field = PATHS[ctx.path]!;
            const body = (ctx.body ?? {}) as Record<string, unknown>;
            const password = body[field];
            if (typeof password !== "string") return;
            const reject = (code: string, message: string) => {
              throw new APIError("BAD_REQUEST", { code, message, field });
            };
            const user =
              (await getSessionFromCtx(ctx).catch(() => null))?.user ??
              (await resetUser(ctx.context.internalAdapter, body.token));
            const min = user && (await access.orgs.resolve(user.id)).rules?.passwordMin;
            const text = (v: unknown) => (typeof v === "string" ? v : null);
            const problem = weakness(
              password,
              [text(body.name) ?? user?.name, text(body.email) ?? user?.email],
              Math.max(PASSWORD_MIN, min || 0),
            );
            if (problem) reject("PASSWORD_WEAK", problem);
            if (await isBreached(password, fetchImpl)) {
              reject(
                "PASSWORD_COMPROMISED",
                t(
                  "That password has been leaked from another site, so it is easy to guess. Use three or more words that do not belong together, such as “teapot gravel sunny”. Pick your own words, not these.",
                ),
              );
            }
          }),
        },
      ],
    },
  };
}
