import type { Sql } from "../db";
import type { Env } from "../env";

export const POLICIES = {
  privacy: "Privacy policy",
  terms: "Terms of use",
  dpa: "Data processing agreement",
} as const;
export type PolicyKind = keyof typeof POLICIES;
export const isPolicy = (v: unknown): v is PolicyKind =>
  typeof v === "string" && Object.hasOwn(POLICIES, v);

/** Sent by the sign-up form when its box is ticked. */
export const AGREED_HEADER = "x-lifesmart-agreed";

export interface PolicyVersion {
  id: string;
  policy: PolicyKind;
  version: string;
  url: string;
  summary: string | null;
  askAgain: boolean;
  publishedAt: string;
  publishedBy: string | null;
}

const address = (env: Env, policy: PolicyKind) =>
  policy === "terms"
    ? env.TERMS_URL || "https://lifesmartfinance.com/terms"
    : env.PRIVACY_URL || "https://lifesmartfinance.com/privacy";

const toVersion = (env: Env, r: Record<string, unknown>): PolicyVersion => ({
  id: String(r.id),
  policy: r.policy as PolicyKind,
  version: String(r.version),
  url: (r.url as string | null) ?? address(env, r.policy as PolicyKind),
  summary: (r.summary as string | null) ?? null,
  askAgain: Boolean(r.ask_again),
  publishedAt: new Date(r.published_at as string).toISOString(),
  publishedBy: (r.created_by as string | null) ?? null,
});

export async function listPolicies(env: Env, sql: Sql) {
  const rows = await sql.query(
    `SELECT v.*, count(a.id)::int AS accepted FROM policy_version v
     LEFT JOIN policy_acceptance a ON a.policy_version_id = v.id
     GROUP BY v.id ORDER BY v.published_at DESC, v.id`,
  );
  return rows.map((r) => ({ ...toVersion(env, r), accepted: Number(r.accepted) }));
}

/** The newest version of each. */
const CURRENT = `SELECT DISTINCT ON (policy) * FROM policy_version ORDER BY policy, published_at DESC, id DESC`;

/**
 * What this person still has to agree to: policies published before they joined and never agreed
 * to (Google sign-ups do not see the box), and any version since marked "ask again".
 */
export async function outstandingPolicies(
  env: Env,
  sql: Sql,
  userId: string,
): Promise<PolicyVersion[]> {
  const rows = await sql.query(
    `WITH current AS (${CURRENT}),
     agreed AS (
       SELECT v.policy, max(v.published_at) AS at FROM policy_acceptance a
       JOIN policy_version v ON v.id = a.policy_version_id
       WHERE a.user_id = $1 AND a.organisation_id IS NULL GROUP BY v.policy
     )
     SELECT c.* FROM current c JOIN "user" u ON u.id = $1
     LEFT JOIN agreed g ON g.policy = c.policy
     WHERE c.policy IN ('privacy', 'terms') AND (
       EXISTS (SELECT 1 FROM policy_version v WHERE v.policy = c.policy AND v.ask_again
                 AND (g.at IS NULL OR v.published_at > g.at))
       OR (g.at IS NULL AND u.created_at >
             (SELECT min(v.published_at) FROM policy_version v WHERE v.policy = c.policy)))
     ORDER BY c.policy`,
    [userId],
  );
  return rows.map((r) => toVersion(env, r));
}

/** The agreement an organisation's owner signs. Null when LifeSmart has not published one. */
export async function organisationAgreement(env: Env, sql: Sql, organisationId: string) {
  const [row] = await sql.query(
    `WITH current AS (SELECT * FROM (${CURRENT}) c WHERE policy = 'dpa')
     SELECT c.*, a.accepted_at, a.accepted_by, v.version AS accepted_version,
       NOT EXISTS (SELECT 1 FROM policy_version n WHERE n.policy = 'dpa' AND n.ask_again
                     AND n.published_at > v.published_at) AS still_good
     FROM current c
     LEFT JOIN LATERAL (
       SELECT x.* FROM policy_acceptance x JOIN policy_version y ON y.id = x.policy_version_id
       WHERE x.organisation_id = $1 AND y.policy = 'dpa' ORDER BY y.published_at DESC LIMIT 1
     ) a ON true
     LEFT JOIN policy_version v ON v.id = a.policy_version_id`,
    [organisationId],
  );
  if (!row) return null;
  return {
    current: toVersion(env, row),
    accepted: row.accepted_at
      ? {
          at: new Date(row.accepted_at as string).toISOString(),
          by: String(row.accepted_by),
          version: String(row.accepted_version),
        }
      : null,
    due: !row.accepted_at || !row.still_good,
  };
}
export type OrganisationAgreement = NonNullable<Awaited<ReturnType<typeof organisationAgreement>>>;

/** Records the newest version of each policy named. Agreeing twice changes nothing. */
export async function acceptPolicies(
  sql: Sql,
  who: { id: string; email: string },
  policies: PolicyKind[],
  via: string,
  organisationId: string | null = null,
): Promise<string[]> {
  const rows = await sql.query(
    `INSERT INTO policy_acceptance (id, policy_version_id, user_id, organisation_id, accepted_by, via)
     SELECT gen_random_uuid()::text, c.id, $1, $2, $3, $4 FROM (${CURRENT}) c
     WHERE c.policy = ANY($5::text[]) ON CONFLICT DO NOTHING RETURNING policy_version_id`,
    [who.id, organisationId, who.email, via, policies],
  );
  return rows.map((r) => String(r.policy_version_id));
}

export async function acceptanceRows(sql: Sql) {
  return sql.query(
    `SELECT v.policy, v.version, a.accepted_by, a.user_id, o.name AS organisation, a.via, a.accepted_at
     FROM policy_acceptance a JOIN policy_version v ON v.id = a.policy_version_id
     LEFT JOIN organisation o ON o.id = a.organisation_id
     ORDER BY a.accepted_at DESC LIMIT 50000`,
  );
}
