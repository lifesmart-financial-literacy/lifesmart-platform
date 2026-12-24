import type { Sql } from "../db";
import { isFresh } from "../account/step-up";

/** After this long away from the console, someone proves it is them before going back in. */
export const ADMIN_IDLE_MINUTES = 60;

type Session = { id: string; createdAt: Date | string };

/** True when this session was in the console recently, or has just proved who it is. */
export async function adminIsOpen(sql: Sql, session: Session): Promise<boolean> {
  const [row] = await sql.query(
    `SELECT 1 AS ok FROM admin_presence
     WHERE session_id = $1 AND seen_at > now() - make_interval(mins => $2)`,
    [session.id, ADMIN_IDLE_MINUTES],
  );
  return Boolean(row) || isFresh(sql, session, ADMIN_IDLE_MINUTES);
}

/** At most one write a minute per session. */
export const markAdminSeen = (sql: Sql, sessionId: string) =>
  sql.query(
    `INSERT INTO admin_presence (session_id) VALUES ($1)
     ON CONFLICT (session_id) DO UPDATE SET seen_at = now()
     WHERE admin_presence.seen_at < now() - interval '1 minute'`,
    [sessionId],
  );
