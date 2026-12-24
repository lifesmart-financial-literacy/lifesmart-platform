import type { Sql } from "../db";
import { isAlwaysOwnerEmail } from "../rbac";
import type { AdminApp, AdminRouteCtx } from "./context";

export const VIEW_AS_MINUTES = 30;

export interface ViewAs {
  targetId: string;
  expiresAt: string;
}

/** Who this session is currently looking at the portal as, if anyone. */
export async function currentViewAs(
  sql: Sql,
  session: { id: string },
  actorId: string,
): Promise<ViewAs | null> {
  const [row] = await sql.query(
    `SELECT target_id, expires_at FROM view_as
     WHERE session_id = $1 AND actor_id = $2 AND expires_at > now()`,
    [session.id, actorId],
  );
  return row
    ? {
        targetId: String(row.target_id),
        expiresAt: new Date(row.expires_at as string).toISOString(),
      }
    : null;
}

/**
 * View as someone. The staff member keeps their own session throughout: account pages are drawn
 * with the other person's data, and every change is refused until they stop. There is never a
 * session, cookie or token that could act as the other person.
 */
export function registerViewAsRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body } = ctx;

  app.post("/api/admin/users/:id/view-as", async (c) => {
    const g = await guard(c, true, "accounts.users.view_as");
    if ("error" in g) return g.error;
    const target = await (await g.auth.$context).internalAdapter.findUserById(c.req.param("id"));
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    if (target.id === g.user.id) {
      return c.json({ error: "SELF", message: "That is your own account." }, 400);
    }
    const reason = String((await body(c)).reason ?? "")
      .trim()
      .slice(0, 200);
    if (reason.length < 5) {
      return c.json(
        { error: "INVALID", field: "reason", message: "Say why you need to look." },
        400,
      );
    }
    const theirs = await g.access.effectivePermissions(target.id, {
      email: target.email,
      legacyAdmin: (target as { role?: string }).role === "admin",
    });
    const powerful =
      theirs.owner ||
      theirs.legacyAdmin ||
      theirs.roleIds.includes("admin") ||
      isAlwaysOwnerEmail(target.email);
    if (powerful && !g.effective.owner) {
      return c.json(
        { error: "OWNER_ONLY", message: "Only an owner can view as an admin or an owner." },
        403,
      );
    }
    await deps.sql(c.env).query(
      `INSERT INTO view_as (session_id, actor_id, target_id, reason, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5))
       ON CONFLICT (session_id) DO UPDATE SET actor_id = EXCLUDED.actor_id,
         target_id = EXCLUDED.target_id, reason = EXCLUDED.reason, started_at = now(),
         expires_at = EXCLUDED.expires_at`,
      [g.user.session.id, g.user.id, target.id, reason, VIEW_AS_MINUTES],
    );
    await log(c, g.access, g.user, "view_as.started", target.email, {
      userId: target.id,
      reason,
      minutes: VIEW_AS_MINUTES,
    });
    return c.json({ ok: true, next: "/" });
  });

  app.post("/api/admin/view-as/stop", async (c) => {
    const g = await guard(c, true);
    if ("error" in g) return g.error;
    const [row] = await deps.sql(c.env).query(
      `DELETE FROM view_as v USING "user" u
       WHERE v.session_id = $1 AND u.id = v.target_id RETURNING u.id, u.email`,
      [g.user.session.id],
    );
    if (!row) return c.json({ ok: true, next: "/admin" });
    await log(c, g.access, g.user, "view_as.ended", String(row.email), { userId: row.id });
    return c.json({ ok: true, next: `/admin/users/${row.id}` });
  });
}
