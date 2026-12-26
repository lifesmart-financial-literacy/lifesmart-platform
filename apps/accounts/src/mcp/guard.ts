/**
 * The lock on everything under /api/mcp and /admin/mcp.
 *
 * One person may use the MCP server, its API, its tokens and its documents. Being an owner or an
 * admin is not enough, and nothing in a request can say who is asking: the answer always comes
 * from a live session or a token's row, joined to the account as it is right now.
 */
import { ALWAYS_OWNER_EMAILS } from "../../../../packages/permissions/src/index";
import type { Sql } from "../db";

/**
 * The first permanent owner, and never the others. It is fixed in code, not a setting, so no
 * deploy or environment value can widen it. test/mcp.pg.test.ts fails if the list changes order.
 */
export const MCP_DEVELOPER_EMAIL: string = ALWAYS_OWNER_EMAILS[0];

export const MCP_DEVELOPER_ONLY = {
  error: "mcp_developer_only",
  message: "Only the developer of this site can use this.",
} as const;

export interface DeveloperAccount {
  id: string;
  email: string;
  emailVerified: boolean;
  /** Disabled by staff. */
  banned: boolean;
  /** Marked as having left. */
  offboarded: boolean;
}

export type Refusal = "no_account" | "other_person" | "unverified" | "disabled" | "impersonated";

export const isDeveloperEmail = (email: string) =>
  email.trim().toLowerCase() === MCP_DEVELOPER_EMAIL;

/** Null when the account may pass. Otherwise why not, for the audit log and never for the caller. */
export function assertHumzaDeveloperAccess(
  account: DeveloperAccount | null | undefined,
): Refusal | null {
  if (!account) return "no_account";
  if (!isDeveloperEmail(account.email)) return "other_person";
  if (account.emailVerified !== true) return "unverified";
  if (account.banned || account.offboarded) return "disabled";
  return null;
}

/** The account as it is now. A session or a token only says which one to look at. */
export async function developerAccount(sql: Sql, userId: string): Promise<DeveloperAccount | null> {
  const [row] = await sql.query(
    `SELECT u.id, u.email, u.email_verified, coalesce(u.banned, false) AS banned,
            l.offboarded_at IS NOT NULL AS offboarded
     FROM "user" u LEFT JOIN user_lifecycle l ON l.user_id = u.id WHERE u.id = $1`,
    [userId],
  );
  return row
    ? {
        id: String(row.id),
        email: String(row.email),
        emailVerified: row.email_verified === true,
        banned: row.banned === true,
        offboarded: row.offboarded === true,
      }
    : null;
}
