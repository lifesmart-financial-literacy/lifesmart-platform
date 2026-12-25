import { m } from "../i18n";
import type { Sql } from "../db";
import { emailEnabled, sendAndLogMail } from "../email";
import { wordedMail } from "../email-wording";
import type { EraseDeps } from "../governance/erase";
import { POLICIES } from "../governance/policies";
import { hashLinkToken, newLinkToken } from "./tokens";

export const COPY_HOURS = 24;

/** Emails a link to a copy of somebody's data. Opening it still needs them to be signed in. */
export async function emailCopyLink(
  deps: Omit<EraseDeps, "auth">,
  user: { id: string; email: string },
) {
  if (!emailEnabled(deps.env)) return false;
  const { token, hash } = await newLinkToken();
  await deps.sql.query(
    `INSERT INTO data_copy_link (token_hash, user_id, expires_at)
     VALUES ($1, $2, now() + make_interval(hours => $3))`,
    [hash, user.id, COPY_HOURS],
  );
  const url = new URL("/privacy/copy", deps.env.ACCOUNTS_URL);
  url.searchParams.set("token", token);
  await sendAndLogMail(
    deps.env,
    wordedMail("data_copy", { to: user.email, url: url.toString() }),
    deps.fetch,
    deps.access,
    { userId: user.id, via: "data_copy" },
  );
  return true;
}

/** True when this link was made for this person and still works. */
export async function copyLinkWorks(sql: Sql, userId: string, token: unknown) {
  if (typeof token !== "string" || !token) return false;
  const rows = await sql.query(
    `SELECT 1 FROM data_copy_link WHERE token_hash = $1 AND user_id = $2 AND expires_at > now()`,
    [await hashLinkToken(token), userId],
  );
  return rows.length > 0;
}

export async function recordAnalyticsChoice(sql: Sql, userId: string, allowed: boolean) {
  // The same answer again is not news.
  await sql.query(
    `INSERT INTO analytics_choice (id, user_id, allowed)
     SELECT $1, $2, $3 WHERE $3 IS DISTINCT FROM (
       SELECT allowed FROM analytics_choice WHERE user_id = $2 ORDER BY created_at DESC LIMIT 1)`,
    [crypto.randomUUID(), userId, allowed],
  );
}

export interface Agreement {
  what: string;
  version: string | null;
  at: string;
}
const ANALYTICS = { yes: m("Analytics allowed"), no: m("Analytics turned off") };

/** Everything somebody agreed to or refused, newest first. */
export async function agreements(sql: Sql, userId: string): Promise<Agreement[]> {
  const [policies, choices] = await Promise.all([
    sql.query(
      `SELECT v.policy, v.version, a.accepted_at AS at FROM policy_acceptance a
       JOIN policy_version v ON v.id = a.policy_version_id
       WHERE a.user_id = $1 ORDER BY a.accepted_at DESC LIMIT 50`,
      [userId],
    ),
    sql.query(
      `SELECT allowed, created_at AS at FROM analytics_choice
       WHERE user_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [userId],
    ),
  ]);
  const iso = (v: unknown) => new Date(v as string).toISOString();
  return [
    ...policies.map((r) => ({
      what: POLICIES[r.policy as keyof typeof POLICIES] ?? String(r.policy),
      version: String(r.version),
      at: iso(r.at),
    })),
    ...choices.map((r) => ({
      what: r.allowed ? ANALYTICS.yes : ANALYTICS.no,
      version: null,
      at: iso(r.at),
    })),
  ].sort((a, b) => b.at.localeCompare(a.at));
}
