import type { JobContext } from "../jobs";
import { closeAccount, whyNotDisable } from "../disable-user";
import { errorFields, log } from "../observability";
import { offboard } from "./people";

/** Closes the accounts whose leaving date has arrived. */
export async function closeLeavers({ sql, auth, access, env, fetch }: JobContext) {
  const due = await sql.query(
    `SELECT u.id, u.email, u.role, l.leave_reason, l.scheduled_by FROM user_lifecycle l
     JOIN "user" u ON u.id = l.user_id
     WHERE l.leaves_at <= now() AND l.offboarded_at IS NULL ORDER BY l.leaves_at LIMIT 50`,
  );
  let closed = 0;
  let held = 0;
  for (const row of due) {
    const target = { id: String(row.id), email: String(row.email), role: row.role as string };
    try {
      const blocked = await whyNotDisable(access, target);
      if (blocked) {
        held += 1;
        log("warn", "leaver_held", { userId: target.id, reason: blocked.error });
        continue;
      }
      const by = (row.scheduled_by as string | null) ?? null;
      await closeAccount(
        { auth, env, fetch },
        target,
        (row.leave_reason as string | null) || "Left",
        by,
      );
      const removed = await offboard(sql, target.id);
      await access.audit({
        actorId: null,
        actorEmail: null,
        action: "user.offboarded",
        target: target.email,
        detail: { userId: target.id, scheduledBy: by, ...removed },
        ip: null,
      });
      closed += 1;
    } catch (error) {
      held += 1;
      log("error", "leaver_failed", { userId: target.id, ...errorFields(error) });
    }
  }
  return { closed, held };
}
