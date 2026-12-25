import type { Sql } from "../db";
import { readSecurity, strictest } from "./security";

/** The ways to sign in that an organisation with this proven domain allows, or that all are. */
export async function waysForDomain(sql: Sql, domain: string) {
  const [row] = domain
    ? await sql.query(
        `SELECT o.id, coalesce(o.display_name, o.name) AS name, o.security,
                p.name AS parent_name, p.security AS parent_security, coalesce(c.enabled, false) AS own
         FROM organisation_domain d JOIN organisation o ON o.id = d.organisation_id
         LEFT JOIN organisation p ON p.id = o.parent_id AND p.status = 'active'
         LEFT JOIN organisation_connection c ON c.organisation_id = o.id
         WHERE d.domain = $1 AND d.verified_at IS NOT NULL
           AND o.status = 'active' AND o.kind <> 'internal'`,
        [domain],
      )
    : [];
  if (!row)
    return { password: true, google: true, microsoft: true, code: true, organisation: null };
  const parent = readSecurity(row.parent_security);
  const rules = strictest([
    { name: String(row.name), security: readSecurity(row.security) },
    ...(parent.schools ? [{ name: String(row.parent_name), security: parent }] : []),
  ]);
  return {
    password: rules.password,
    google: rules.google,
    microsoft: rules.microsoft,
    code: rules.code,
    organisation: row.own
      ? { id: String(row.id), name: String(row.name), only: rules.sso.length > 0 }
      : null,
  };
}
