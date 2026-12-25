import { t } from "../i18n";
import type { Sql } from "../db";
import { OrgRuleError } from "./core";

export const UNDO_MINUTES = 10;

/** What the log keeps about a domain that was taken away, so taking it away can be undone. */
export async function domainSnapshot(sql: Sql, organisationId: string, domain: string) {
  const [row] = await sql.query(
    `SELECT d.token, d.verified_at, d.verified_by, o.signup_policy FROM organisation_domain d
     JOIN organisation o ON o.id = d.organisation_id
     WHERE d.organisation_id = $1 AND d.domain = $2`,
    [organisationId, domain],
  );
  return row
    ? {
        token: row.token,
        verifiedAt: row.verified_at ? new Date(row.verified_at as string).toISOString() : null,
        verifiedBy: row.verified_by,
        signupPolicy: row.signup_policy,
      }
    : {};
}

/** Puts back a domain removed in the last few minutes, still proven if it was. */
export async function restoreDomain(sql: Sql, organisationId: string, domain: string) {
  const [last] = await sql.query(
    `SELECT detail FROM audit_log WHERE action = 'org.domain.removed' AND target = $2
       AND detail ->> 'organisationId' = $1 AND detail ? 'token'
       AND created_at > now() - make_interval(mins => $3)
     ORDER BY seq DESC LIMIT 1`,
    [organisationId, domain, UNDO_MINUTES],
  );
  if (!last) throw new OrgRuleError("NOT_FOUND", t("It is too late to undo that. Add it again."));
  const was = last.detail as {
    token: string;
    verifiedAt: string | null;
    verifiedBy: string | null;
    signupPolicy: string;
  };
  const added = await sql.query(
    `INSERT INTO organisation_domain (domain, organisation_id, token, verified_at, verified_by)
     SELECT $1, $2, $3, $4, $5
     WHERE $4::timestamptz IS NULL OR NOT EXISTS (
       SELECT 1 FROM organisation_domain WHERE domain = $1 AND verified_at IS NOT NULL)
     ON CONFLICT DO NOTHING RETURNING domain`,
    [domain, organisationId, was.token, was.verifiedAt, was.verifiedBy],
  );
  if (!added.length) throw new OrgRuleError("DOMAIN_TAKEN", t`${domain} is already in use.`);
  await sql.query(`UPDATE organisation SET signup_policy = $2 WHERE id = $1`, [
    organisationId,
    was.signupPolicy,
  ]);
}

/** Brings back an invitation cancelled in the last few minutes. Its link works again. */
export async function restoreInvite(sql: Sql, id: string) {
  const [invite] = await sql.query(
    `UPDATE invite i SET revoked_at = NULL
     WHERE id = $1 AND accepted_at IS NULL AND revoked_at > now() - make_interval(mins => $2)
       AND NOT EXISTS (SELECT 1 FROM invite x WHERE x.email = i.email AND x.id <> i.id
         AND x.accepted_at IS NULL AND x.revoked_at IS NULL
         AND x.organisation_id IS NOT DISTINCT FROM i.organisation_id)
     RETURNING id, email, organisation_id, org_role`,
    [id, UNDO_MINUTES],
  );
  return invite ?? null;
}
