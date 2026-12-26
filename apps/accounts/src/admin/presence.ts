import type { Sql } from "../db";
import { isFresh } from "../account/step-up";
import { isMcpSession } from "../mcp/identity";

/** After this long away from the console, someone proves it is them before going back in. */
export const ADMIN_IDLE_MINUTES = 60;

type Session = { id: string; createdAt: Date | string };

const lastSeen = async (sql: Sql, sessionId: string) =>
  (
    await sql.query(
      `SELECT seen_at > now() - make_interval(mins => $2) AS recent,
         seen_at > now() - interval '1 minute' AS noted
       FROM admin_presence WHERE session_id = $1`,
      [sessionId, ADMIN_IDLE_MINUTES],
    )
  )[0];

/** True when this session was in the console recently, or has just proved who it is. */
export async function adminIsOpen(sql: Sql, session: Session): Promise<boolean> {
  const seen = await lastSeen(sql, session.id);
  return Boolean(seen?.recent) || isFresh(sql, session, ADMIN_IDLE_MINUTES);
}

/** At most one write a minute per session. */
export async function markAdminSeen(sql: Sql, sessionId: string) {
  // The MCP server has no session row to note this against.
  if (isMcpSession(sessionId)) return;
  if ((await lastSeen(sql, sessionId))?.noted) return;
  await sql.query(
    `INSERT INTO admin_presence (session_id) VALUES ($1)
     ON CONFLICT (session_id) DO UPDATE SET seen_at = now()
     WHERE admin_presence.seen_at < now() - interval '1 minute'`,
    [sessionId],
  );
}
