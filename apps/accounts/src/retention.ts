import type { Sql } from "./db";
import { KEEP } from "./governance/data-map";

/**
 * How long short-lived rows are kept. Audit and email logs have their own settings on the same
 * row (see AccessStore.getLogSettings).
 */
export interface DataRetention {
  /** Null keeps analytics events for good. */
  analyticsDays: number | null;
  /** Days an expired session row stays, so new-device detection still knows old devices. */
  sessionDays: number;
  /** Days after expiry for verification links, OAuth tokens and similar. */
  tokenDays: number;
  /** Days the account of somebody who has left is kept. Null keeps it until a person deletes it. */
  closedAccountDays: number | null;
}

export const DEFAULT_RETENTION: DataRetention = {
  analyticsDays: null,
  sessionDays: 30,
  tokenDays: 7,
  closedAccountDays: null,
};

const RANGES = {
  analyticsDays: [30, 3650],
  sessionDays: [1, 365],
  tokenDays: [1, 90],
  closedAccountDays: [30, 3650],
} as const;

export async function getRetention(sql: Sql): Promise<DataRetention> {
  const [row] = await sql.query(
    `SELECT analytics_retention_days, session_retention_days, token_retention_days,
            closed_account_days
     FROM log_settings WHERE id = 'default'`,
  );
  if (!row) return DEFAULT_RETENTION;
  return {
    analyticsDays:
      row.analytics_retention_days == null ? null : Number(row.analytics_retention_days),
    sessionDays: Number(row.session_retention_days),
    tokenDays: Number(row.token_retention_days),
    closedAccountDays: row.closed_account_days == null ? null : Number(row.closed_account_days),
  };
}

/** Validates a partial update. A string is the message to show. */
export function parseRetentionPatch(
  input: Record<string, unknown>,
): Partial<DataRetention> | string {
  const out: Partial<DataRetention> = {};
  for (const key of Object.keys(RANGES) as (keyof typeof RANGES)[]) {
    const raw = input[key];
    if (raw === undefined) continue;
    const optional = key === "analyticsDays" || key === "closedAccountDays";
    if (optional && (raw === null || raw === "" || raw === 0)) {
      out[key] = null;
      continue;
    }
    const days = Number(raw);
    const [min, max] = RANGES[key];
    if (!Number.isInteger(days) || days < min || days > max) {
      return `Choose a whole number of days between ${min} and ${max}.`;
    }
    out[key] = days;
  }
  return out;
}

export async function setRetention(
  sql: Sql,
  patch: Partial<DataRetention>,
  updatedBy: string,
): Promise<DataRetention> {
  const next = { ...(await getRetention(sql)), ...patch };
  await sql.query(
    `INSERT INTO log_settings (id, analytics_retention_days, session_retention_days, token_retention_days, closed_account_days, updated_by)
     VALUES ('default', $1, $2, $3, $4, $5)
     ON CONFLICT (id) DO UPDATE SET
       analytics_retention_days = EXCLUDED.analytics_retention_days,
       session_retention_days = EXCLUDED.session_retention_days,
       token_retention_days = EXCLUDED.token_retention_days,
       closed_account_days = EXCLUDED.closed_account_days,
       updated_at = now(), updated_by = EXCLUDED.updated_by`,
    [next.analyticsDays, next.sessionDays, next.tokenDays, next.closedAccountDays, updatedBy],
  );
  return next;
}

/** Deletes expired rows and returns how many went from each table. */
export async function purgeExpiredData(sql: Sql): Promise<Record<string, number>> {
  const keep = await getRetention(sql);
  const removed: Record<string, number> = {};
  const purge = async (table: string, where: string, params: unknown[]) => {
    const rows = await sql.query(
      `WITH gone AS (DELETE FROM ${table} WHERE ${where} RETURNING 1) SELECT count(*)::int AS n FROM gone`,
      params,
    );
    removed[table] = Number(rows[0]?.n ?? 0);
  };
  const expired = `expires_at < now() - make_interval(days => $1)`;
  await purge("session", expired, [keep.sessionDays]);
  await purge("session_auth", `NOT EXISTS (SELECT 1 FROM session s WHERE s.id = session_id)`, []);
  await purge("verification", expired, [keep.tokenDays]);
  // While its session lives, a token row is how sign-out knows which apps to tell.
  const spent = (table: string) => `${expired}
    AND NOT EXISTS (SELECT 1 FROM session s WHERE s.id = ${table}.session_id AND s.expires_at > now())`;
  await purge("oauth_access_token", spent("oauth_access_token"), [keep.tokenDays]);
  await purge("oauth_refresh_token", spent("oauth_refresh_token"), [keep.tokenDays]);
  await purge("oauth_client_assertion", expired, [keep.tokenDays]);
  await purge("rate_counter", `expires_at < now() - interval '2 days'`, []);
  const older = (column: string) => `${column} < now() - make_interval(days => $1)`;
  await purge("sign_in_attempt", older("at"), [KEEP.signInAttempts]);
  // After 30 days only the counts matter, so what identifies a device or a typed address goes.
  await sql.query(
    `UPDATE sign_in_attempt SET email = '', ip_hash = '', device = NULL
     WHERE at < now() - make_interval(days => $1) AND ip_hash <> ''`,
    [KEEP.signInDetails],
  );
  await purge("sent_alert", older("at"), [KEEP.alerts]);
  await purge("api_key_use", older("at"), [KEEP.keyUse]);
  await purge("mcp_request", older("at"), [KEEP.mcpRequests]);
  // Ended tokens stay long enough to explain what they did in the audit log.
  await purge("mcp_token", `least(revoked_at, expires_at) < now() - make_interval(days => $1)`, [
    KEEP.mcpTokens,
  ]);
  await purge("view_as", `expires_at < now()`, []);
  await purge("data_copy_link", `expires_at < now()`, []);
  await purge("job_run", older("finished_at"), [KEEP.jobRuns]);
  await purge("backup_run", older("finished_at"), [KEEP.backups]);
  await purge("stripe_event", older("received_at"), [KEEP.stripeEvents]);
  await purge("notice", older("ends_at"), [KEEP.notices]);
  await purge("security_event", older("created_at"), [KEEP.securityActivity]);
  await purge("email_change", `status <> 'pending' AND ${older("created_at")}`, [
    KEEP.emailChanges,
  ]);
  await purge("recovery_request", older("created_at"), [KEEP.recoveryRequests]);
  await purge("invite_link", older("expires_at"), [KEEP.invites]);
  await purge("invite", older("coalesce(accepted_at, revoked_at, expires_at)"), [KEEP.invites]);
  await purge("support_request", older("closed_at"), [KEEP.support]);
  await purge("access_request", `status <> 'waiting' AND ${older("decided_at")}`, [KEEP.requests]);
  await purge("organisation_request", `status <> 'waiting' AND ${older("decided_at")}`, [
    KEEP.requests,
  ]);
  await purge("access_review", older("closed_at"), [KEEP.accessReviews]);
  await purge("organisation_support_session", older("coalesce(closed_at, expires_at)"), [
    KEEP.supportSessions,
  ]);
  await purge("directory_run", `status <> 'waiting' AND ${older("created_at")}`, [
    KEEP.directoryRuns,
  ]);
  await purge("directory_person", `NOT active AND ${older("closed_at")}`, [KEEP.directoryLeavers]);
  // For somebody who still has an account, forgetting they agreed would mean asking again.
  await purge(
    "policy_acceptance",
    `${older("accepted_at")} AND NOT EXISTS (SELECT 1 FROM "user" u WHERE u.id = user_id)`,
    [KEEP.policyAcceptances],
  );
  await purge(
    "key_audit",
    `created_at < now() - make_interval(days =>
       coalesce((SELECT audit_retention_days FROM log_settings WHERE id = 'default'), 365))`,
    [],
  );
  if (keep.analyticsDays) {
    await purge("analytics_event", `created_at < now() - make_interval(days => $1)`, [
      keep.analyticsDays,
    ]);
  }
  return removed;
}
