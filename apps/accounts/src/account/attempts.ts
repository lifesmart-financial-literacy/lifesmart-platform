import { EMAIL_CODE_PATH, socialOf } from "../sign-in-ways";
import { t } from "../i18n";
import type { BetterAuthPlugin } from "better-auth";
import { APIError, createAuthMiddleware } from "better-auth/api";
import { errorFields, log } from "../observability";
import { hashKey } from "../rate-limit";
import type { Sql } from "../db";
import { countryDisplayName, deviceLabelFromUa, locationFromHeaders } from "../sessions";
import { recordEvent, type EventDeps } from "./events";

const WINDOW_MINUTES = 15;
/** Wrong passwords for one address from one place. */
const PER_PAIR = 8;
/** Different addresses tried from one place: someone working through a leaked list. */
const PER_PLACE = 25;
/** Failures on one account, from anywhere, before its owner hears about it. */
const WARN_AT = 10;
/** Two countries inside this many hours is too quick to be one person. */
const TRAVEL_HOURS = 2;

const METHODS: Record<string, string> = {
  "/sign-in/email": "password",
  "/two-factor/verify-totp": "authenticator",
  "/two-factor/verify-backup-code": "backup code",
  "/passkey/verify-authentication": "passkey",
  "/callback/:id": "google",
  [EMAIL_CODE_PATH]: "email code",
};

export const TOO_MANY = {
  code: "TOO_MANY_ATTEMPTS",
  get message() {
    return t("Too many tries. Wait 15 minutes, or reset your password.");
  },
} as const;

const placeOf = (headers?: Headers | null) =>
  hashKey(headers?.get("cf-connecting-ip")?.trim() || "unknown");

/** True when this address, or this place, has failed too often to try again yet. */
export async function isBlocked(sql: Sql, email: string, headers?: Headers | null) {
  // Without a known address everyone would share one counter.
  if (!headers?.get("cf-connecting-ip")) return false;
  const [row] = await sql.query(
    `SELECT count(*) FILTER (WHERE email = $1)::int AS pair, count(DISTINCT email)::int AS emails
     FROM sign_in_attempt
     WHERE ip_hash = $2 AND NOT ok AND at > now() - make_interval(mins => $3)
       AND at > coalesce((SELECT max(at) FROM sign_in_attempt
                          WHERE ip_hash = $2 AND email = $1 AND ok), '-infinity')`,
    [email, await placeOf(headers), WINDOW_MINUTES],
  );
  return Number(row?.pair ?? 0) >= PER_PAIR || Number(row?.emails ?? 0) >= PER_PLACE;
}

async function record(
  deps: EventDeps,
  attempt: {
    email: string;
    user: { id: string; email: string } | null;
    ok: boolean;
    method: string;
    reason: string | null;
    headers: Headers | null;
  },
) {
  const { sql } = deps;
  const email = attempt.email.trim().toLowerCase().slice(0, 254);
  const { country } = locationFromHeaders(attempt.headers);
  const [previous] = attempt.ok
    ? await sql.query(
        `SELECT country FROM sign_in_attempt
         WHERE email = $1 AND ok AND country IS NOT NULL
           AND at > now() - make_interval(hours => $2) ORDER BY at DESC LIMIT 1`,
        [email, TRAVEL_HOURS],
      )
    : [];
  await sql.query(
    `INSERT INTO sign_in_attempt (id, user_id, email, ok, method, reason, ip_hash, country, device)
     VALUES ($1, coalesce($2, (SELECT id FROM "user" WHERE lower(email) = $3)),
       $3, $4, $5, $6, $7, $8, $9)`,
    [
      crypto.randomUUID(),
      attempt.user?.id ?? null,
      email,
      attempt.ok,
      attempt.method,
      attempt.reason,
      await placeOf(attempt.headers),
      country,
      deviceLabelFromUa(attempt.headers?.get("user-agent")),
    ],
  );
  if (attempt.ok) {
    if (attempt.user && country && previous?.country && previous.country !== country) {
      await recordEvent(deps, attempt.user, "sign_in_far_away", {
        headers: attempt.headers,
        what: `${countryDisplayName(String(previous.country))}, then ${countryDisplayName(country)}`,
      });
    }
    return;
  }
  const [row] = await sql.query(
    `SELECT u.id, u.email, count(*)::int AS n FROM sign_in_attempt a
     JOIN "user" u ON lower(u.email) = a.email
     WHERE a.email = $1 AND NOT a.ok AND a.at > now() - make_interval(mins => $2)
     GROUP BY u.id, u.email`,
    [email, WINDOW_MINUTES],
  );
  // Exactly once as it crosses the line, so an attack cannot fill someone's inbox.
  if (Number(row?.n) === WARN_AT) {
    await recordEvent(deps, { id: String(row!.id), email: String(row!.email) }, "sign_in_attack", {
      what: `${WARN_AT} wrong tries in ${WINDOW_MINUTES} minutes`,
    });
  }
}

/** Slows password guessing down, and keeps the history that support and insights read. */
export function attemptsPlugin(deps: EventDeps): BetterAuthPlugin {
  return {
    id: "lifesmart-attempts",
    hooks: {
      before: [
        {
          matcher: (ctx) => ctx.path === "/sign-in/email" || ctx.path === EMAIL_CODE_PATH,
          handler: createAuthMiddleware(async (ctx) => {
            const email = (ctx.body as { email?: unknown } | undefined)?.email;
            if (typeof email !== "string") return;
            const headers = ctx.request?.headers ?? ctx.headers ?? null;
            const blocked = await isBlocked(deps.sql, email.trim().toLowerCase(), headers).catch(
              () => false,
            );
            if (blocked) throw new APIError("TOO_MANY_REQUESTS", TOO_MANY);
          }),
        },
      ],
      after: [
        {
          matcher: (ctx) => Boolean(ctx.path && ctx.path in METHODS),
          handler: createAuthMiddleware(async (ctx) => {
            const returned = ctx.context.returned;
            const failure = returned instanceof APIError ? returned : null;
            const made = ctx.context.newSession;
            // Signed in already: this was a check, not a sign-in. A redirect is not a failure,
            // and a password followed by a second step is recorded when that step finishes.
            if (!made && (!failure || ctx.context.session)) return;
            const status = failure && (failure as { statusCode?: number }).statusCode;
            if (!made && (!status || status < 400 || status === 429)) return;
            const typed = (ctx.body as { email?: unknown } | undefined)?.email;
            const email = made?.user.email ?? (typeof typed === "string" ? typed : "");
            if (!email) return;
            try {
              await record(deps, {
                email,
                user: made ? { id: made.user.id, email: made.user.email } : null,
                ok: Boolean(made),
                method: socialOf(ctx) ?? METHODS[ctx.path!]!,
                reason: made ? null : String(failure?.body?.code ?? "FAILED"),
                headers: ctx.request?.headers ?? ctx.headers ?? null,
              });
            } catch (error) {
              log("error", "sign_in_attempt_failed", errorFields(error));
            }
          }),
        },
      ],
    },
  };
}
