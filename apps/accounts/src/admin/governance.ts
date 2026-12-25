import { USERS_DISABLE_PERMISSION } from "../disable-user";
import { dataRequests, keepAccount } from "../governance/deletion";
import { auditSafety } from "../governance/audit-chain";
import { acceptanceRows, isPolicy, listPolicies, POLICIES } from "../governance/policies";
import {
  listEmergencyAccounts,
  listReviews,
  openReview,
  settleReview,
} from "../governance/reviews";
import { toCsv } from "../log-query";
import type { AdminApp, AdminRouteCtx } from "./context";
import { csvFile } from "./context";

const text = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);

/** Policies, access reviews, emergency accounts and whether the audit log still holds. */
export function registerGovernanceRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body } = ctx;

  // ---- Policies
  app.get("/api/admin/policies", async (c) => {
    const g = await guard(c, false, "accounts.platform.manage");
    if ("error" in g) return g.error;
    return c.json({ policies: await listPolicies(c.env, deps.sql(c.env)) });
  });

  app.post("/api/admin/policies", async (c) => {
    const g = await guard(c, true, "accounts.platform.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    const bad = (field: string, message: string) =>
      c.json({ error: "INVALID", field, message }, 400);
    if (!isPolicy(b.policy)) return bad("policy", "Choose which policy it is.");
    const version = text(b.version, 40);
    if (!version) return bad("version", "Give it a version, such as 2 or January 2027.");
    const url = text(b.url, 500) || null;
    if (url && !/^https:\/\/[^\s]+$/.test(url)) {
      return bad("url", "Enter an address starting with https://");
    }
    if (b.policy === "dpa" && !url) return bad("url", "Enter the address of the agreement.");
    const summary = text(b.summary, 500) || null;
    const askAgain = b.askAgain === true;
    if (askAgain && !summary) return bad("summary", "Say what changed, so people know.");
    const id = `${b.policy}-${crypto.randomUUID()}`;
    const rows = await deps.sql(c.env).query(
      `INSERT INTO policy_version (id, policy, version, url, summary, ask_again, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING RETURNING id`,
      [id, b.policy, version, url, summary, askAgain, g.user.email],
    );
    if (!rows.length) return bad("version", "There is already a version with that name.");
    await log(c, g.access, g.user, "policy.published", `${POLICIES[b.policy]} ${version}`, {
      url,
      summary,
      askAgain,
    });
    return c.json({ ok: true });
  });

  app.post("/api/admin/policies/export", async (c) => {
    const g = await guard(c, true, "accounts.audit.export");
    if ("error" in g) return g.error;
    const rows = await acceptanceRows(deps.sql(c.env));
    await log(c, g.access, g.user, "policy.acceptance_exported", "policy_acceptance", {
      count: rows.length,
    });
    return csvFile(
      c,
      "policy-acceptance.csv",
      toCsv(
        ["policy", "version", "accepted_by", "user_id", "organisation", "how", "time"],
        rows.map((r) => [
          POLICIES[r.policy as keyof typeof POLICIES],
          r.version,
          r.accepted_by,
          r.user_id,
          r.organisation,
          r.via,
          new Date(r.accepted_at as string).toISOString(),
        ]),
      ),
    );
  });

  // ---- Audit log safety
  app.get("/api/admin/audit/safety", async (c) => {
    const g = await guard(c, false, "accounts.audit.view");
    if ("error" in g) return g.error;
    return c.json(await auditSafety(c.env, deps.sql(c.env)));
  });

  // ---- What people asked for about their own data
  app.get("/api/admin/data-requests", async (c) => {
    const g = await guard(c, false, USERS_DISABLE_PERMISSION);
    if ("error" in g) return g.error;
    return c.json(await dataRequests(deps.sql(c.env)));
  });

  app.post("/api/admin/data-requests/:id/keep", async (c) => {
    const g = await guard(c, true, USERS_DISABLE_PERMISSION);
    if ("error" in g) return g.error;
    const parts = { access: g.access, sql: deps.sql(c.env), env: c.env, fetch: deps.fetch };
    const by = { userId: c.req.param("id"), staff: { id: g.user.id, email: g.user.email } };
    return (await keepAccount(parts, by, c.req.raw.headers))
      ? c.json({ ok: true })
      : c.json({ error: "NOT_FOUND", message: "It is too late, or they already kept it." }, 404);
  });

  // ---- Access reviews and emergency accounts
  const REVIEW = "accounts.roles.manage";
  app.get("/api/admin/reviews", async (c) => {
    const g = await guard(c, false, REVIEW);
    if ("error" in g) return g.error;
    const sql = deps.sql(c.env);
    const [reviews, emergency, owners] = await Promise.all([
      listReviews(sql),
      listEmergencyAccounts(sql),
      sql.query(
        `SELECT u.id, u.name, u.email FROM "user" u JOIN user_role r ON r.user_id = u.id
         WHERE r.role_id = 'owner' AND NOT coalesce(u.banned, false)
           AND NOT EXISTS (SELECT 1 FROM emergency_account e WHERE e.user_id = u.id)
         ORDER BY u.email`,
      ),
    ]);
    return c.json({ reviews, emergency, owners });
  });

  app.post("/api/admin/reviews", async (c) => {
    const g = await guard(c, true, REVIEW);
    if ("error" in g) return g.error;
    const id = await openReview(deps.sql(c.env));
    if (!id) return c.json({ error: "OPEN", message: "A review is already open." }, 409);
    await log(c, g.access, g.user, "review.opened", id);
    return c.json({ ok: true });
  });

  app.post("/api/admin/reviews/:id/keep", async (c) => {
    const g = await guard(c, true, REVIEW);
    if ("error" in g) return g.error;
    const sql = deps.sql(c.env);
    const userId = text((await body(c)).userId, 100);
    const [others] = await sql.query(
      `SELECT count(DISTINCT r.user_id)::int AS n FROM user_role r JOIN "user" u ON u.id = r.user_id
       WHERE r.role_id = 'owner' AND r.user_id <> $1 AND NOT coalesce(u.banned, false)`,
      [g.user.id],
    );
    if (userId === g.user.id && Number(others?.n) > 0) {
      return c.json(
        { error: "OWN_ACCESS", message: "Someone else needs to confirm your access." },
        409,
      );
    }
    const [item] = await sql.query(
      `UPDATE access_review_item i SET decision = 'keep', decided_by = $3, decided_at = now()
       FROM access_review v WHERE v.id = i.review_id AND v.closed_at IS NULL
         AND i.review_id = $1 AND i.user_id = $2 AND i.decision IS NULL RETURNING i.email, i.level`,
      [c.req.param("id"), userId, g.user.email],
    );
    if (!item) return c.json({ error: "NOT_FOUND", message: "That is already answered." }, 404);
    await log(c, g.access, g.user, "review.kept", String(item.email), {
      reviewId: c.req.param("id"),
      level: item.level,
    });
    await settleReview(sql);
    return c.json({ ok: true });
  });

  app.post("/api/admin/reviews/:id/export", async (c) => {
    const g = await guard(c, true, REVIEW);
    if ("error" in g) return g.error;
    const review = (await listReviews(deps.sql(c.env), 100)).find(
      (r) => r.id === c.req.param("id"),
    );
    if (!review) return c.json({ error: "NOT_FOUND" }, 404);
    await log(c, g.access, g.user, "review.exported", review.id);
    return csvFile(
      c,
      `access-review-${review.openedAt.slice(0, 10)}.csv`,
      toCsv(
        ["name", "email", "level", "decision", "decided_by", "decided_at", "last_seen"],
        review.items.map((i) => [
          i.name,
          i.email,
          i.level,
          i.decision ?? "waiting",
          i.decidedBy,
          i.decidedAt,
          i.lastSeenAt,
        ]),
      ),
    );
  });

  app.post("/api/admin/emergency", async (c) => {
    const g = await guard(c, true, REVIEW);
    if ("error" in g) return g.error;
    const b = await body(c);
    const sql = deps.sql(c.env);
    const userId = text(b.userId, 100);
    const keptAt = text(b.keptAt, 200);
    const [person] = await sql.query(
      `SELECT u.email, (SELECT count(*)::int FROM passkey p WHERE p.user_id = u.id) AS passkeys
       FROM "user" u JOIN user_role r ON r.user_id = u.id AND r.role_id = 'owner' WHERE u.id = $1`,
      [userId],
    );
    const bad = (field: string, message: string) =>
      c.json({ error: "INVALID", field, message }, 400);
    if (!person) return bad("userId", "Choose an owner.");
    if (!Number(person.passkeys)) {
      return bad("userId", "Add a security key to that account first.");
    }
    if (!keptAt) return bad("keptAt", "Say where the key and password are kept.");
    await sql.query(
      `INSERT INTO emergency_account (user_id, kept_at, added_by) VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET kept_at = EXCLUDED.kept_at`,
      [userId, keptAt, g.user.email],
    );
    await log(c, g.access, g.user, "emergency.added", String(person.email));
    return c.json({ ok: true });
  });

  app.post("/api/admin/emergency/remove", async (c) => {
    const g = await guard(c, true, REVIEW);
    if ("error" in g) return g.error;
    const [gone] = await deps.sql(c.env).query(
      `DELETE FROM emergency_account e USING "user" u
       WHERE u.id = e.user_id AND e.user_id = $1 RETURNING u.email, e.kept_at, e.user_id`,
      [text((await body(c)).userId, 100)],
    );
    if (!gone) return c.json({ error: "NOT_FOUND" }, 404);
    await log(c, g.access, g.user, "emergency.removed", String(gone.email));
    return c.json({
      ok: true,
      undo: { path: "/api/admin/emergency", body: { userId: gone.user_id, keptAt: gone.kept_at } },
    });
  });
}
