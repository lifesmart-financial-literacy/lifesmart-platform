import type { Sql } from "../db";
import type { JobContext } from "../jobs";
import { mailOwners, once } from "../admin/reminders";
import { reportError } from "../observability";
import { ukDate } from "../ui/format";

const EVERY_DAYS = 90;
const DUE_DAYS = 14;
export const EMERGENCY_TEST_DAYS = 180;
const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

/** Everyone with owner or admin access, by their strongest level. */
const STRONG = `SELECT u.id, u.name, u.email,
    CASE WHEN bool_or(r.role_id = 'owner') THEN 'owner' ELSE 'admin' END AS level
  FROM "user" u JOIN user_role r ON r.user_id = u.id
  WHERE r.role_id IN ('owner', 'admin') AND NOT coalesce(u.banned, false)
  GROUP BY u.id, u.name, u.email`;

/** Starts a review listing everyone who has owner or admin access. Null when one is open. */
export async function openReview(sql: Sql): Promise<string | null> {
  const id = crypto.randomUUID();
  const rows = await sql.query(
    `WITH review AS (
       INSERT INTO access_review (id, due_at) VALUES ($1, now() + make_interval(days => $2))
       ON CONFLICT DO NOTHING RETURNING id
     )
     INSERT INTO access_review_item (review_id, user_id, name, email, level)
     SELECT review.id, s.id, s.name, s.email, s.level FROM review CROSS JOIN (${STRONG}) s
     RETURNING review_id`,
    [id, DUE_DAYS],
  );
  return rows.length ? id : null;
}

/** People whose access has since gone or changed need no answer. Closes a finished review. */
export async function settleReview(sql: Sql): Promise<void> {
  await sql.query(
    `UPDATE access_review_item i SET decision = 'changed', decided_at = now()
     FROM access_review v
     WHERE v.id = i.review_id AND v.closed_at IS NULL AND i.decision IS NULL
       AND NOT EXISTS (SELECT 1 FROM (${STRONG}) s WHERE s.id = i.user_id AND s.level = i.level)`,
  );
  await sql.query(
    `UPDATE access_review v SET closed_at = now() WHERE closed_at IS NULL
       AND NOT EXISTS (SELECT 1 FROM access_review_item i WHERE i.review_id = v.id AND i.decision IS NULL)`,
  );
}

export interface ReviewItem {
  userId: string;
  name: string;
  email: string;
  level: string;
  decision: "keep" | "changed" | null;
  decidedBy: string | null;
  decidedAt: string | null;
  lastSeenAt: string | null;
}
export interface Review {
  id: string;
  openedAt: string;
  dueAt: string;
  closedAt: string | null;
  items: ReviewItem[];
}

export async function listReviews(sql: Sql, limit = 12): Promise<Review[]> {
  await settleReview(sql);
  const reviews = await sql.query(
    `SELECT * FROM access_review ORDER BY opened_at DESC LIMIT ${Number(limit)}`,
  );
  const items = await sql.query(
    `SELECT i.*, (SELECT max(s.updated_at) FROM session s WHERE s.user_id = i.user_id) AS last_seen
     FROM access_review_item i WHERE i.review_id = ANY($1::text[]) ORDER BY i.level DESC, i.email`,
    [reviews.map((r) => r.id)],
  );
  return reviews.map((r) => ({
    id: String(r.id),
    openedAt: iso(r.opened_at)!,
    dueAt: iso(r.due_at)!,
    closedAt: iso(r.closed_at),
    items: items
      .filter((i) => i.review_id === r.id)
      .map((i) => ({
        userId: String(i.user_id),
        name: String(i.name),
        email: String(i.email),
        level: String(i.level),
        decision: (i.decision as ReviewItem["decision"]) ?? null,
        decidedBy: (i.decided_by as string | null) ?? null,
        decidedAt: iso(i.decided_at),
        lastSeenAt: iso(i.last_seen),
      })),
  }));
}

/** Daily: opens a review every quarter and chases one that is late. */
export async function runReviews(ctx: JobContext) {
  const { sql } = ctx;
  await settleReview(sql);
  const [last] = await sql.query(
    `SELECT id, closed_at, due_at, opened_at < now() - make_interval(days => $1) AS old, due_at < now() AS late
     FROM access_review ORDER BY opened_at DESC LIMIT 1`,
    [EVERY_DAYS],
  );
  let opened = false;
  let id = last && !last.closed_at ? String(last.id) : null;
  if (!last || (last.closed_at && last.old)) {
    id = await openReview(sql);
    opened = Boolean(id);
  }
  if (id && (opened || last?.late)) {
    if (await once(sql, `review:${id}:${opened ? "open" : "late"}`)) {
      const [row] = await sql.query(`SELECT due_at FROM access_review WHERE id = $1`, [id]);
      await mailOwners(ctx, "access_review", "/admin/reviews", {
        date: ukDate(iso(row?.due_at)!),
      });
    }
  }
  return { opened };
}

export interface EmergencyAccount {
  userId: string;
  name: string;
  email: string;
  keptAt: string;
  addedAt: string;
  lastUsedAt: string | null;
  passkeys: number;
  untested: boolean;
}

export async function listEmergencyAccounts(sql: Sql): Promise<EmergencyAccount[]> {
  const rows = await sql.query(
    `SELECT e.*, u.name, u.email, (SELECT count(*)::int FROM passkey p WHERE p.user_id = u.id) AS passkeys,
       coalesce(e.last_used_at, e.added_at) < now() - make_interval(days => $1) AS untested
     FROM emergency_account e JOIN "user" u ON u.id = e.user_id ORDER BY u.email`,
    [EMERGENCY_TEST_DAYS],
  );
  return rows.map((r) => ({
    userId: String(r.user_id),
    name: String(r.name),
    email: String(r.email),
    keptAt: String(r.kept_at),
    addedAt: iso(r.added_at)!,
    lastUsedAt: iso(r.last_used_at),
    passkeys: Number(r.passkeys),
    untested: Boolean(r.untested),
  }));
}

/** Any sign-in to an emergency account is news, whether it is a test, a crisis or a break-in. */
export async function noteEmergencySignIn(
  ctx: Pick<JobContext, "sql" | "env" | "access" | "fetch">,
  user: { id: string; email: string },
  where: { ip: string | null },
): Promise<boolean> {
  const rows = await ctx.sql.query(
    `UPDATE emergency_account SET last_used_at = now() WHERE user_id = $1 RETURNING user_id`,
    [user.id],
  );
  if (!rows.length) return false;
  await ctx.access.audit({
    actorId: user.id,
    actorEmail: user.email,
    action: "emergency.used",
    target: user.email,
    detail: null,
    ip: where.ip,
  });
  // Reported as an error as well, because email may be the thing that is broken.
  reportError(ctx.env, new Error("An emergency account signed in"), { userId: user.id }, ctx.fetch);
  await mailOwners(ctx, "emergency_used", "/admin/reviews", {
    account: user.email,
    ip: where.ip ?? "unknown",
  });
  return true;
}
