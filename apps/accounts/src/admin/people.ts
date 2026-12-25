import { exportPerson } from "../account/export";
import { isFresh, STEP_UP_REQUIRED } from "../account/step-up";
import { SUPPORT_TOPICS } from "../account/support";
import type { Auth } from "../auth";
import type { Sql } from "../db";
import type { Context } from "hono";
import { csvCell } from "../log-query";
import { listEvents } from "../account/events";
import { factorsFor, forgetTrustedDevices, trustedDevices } from "../mfa";
import type { AuthContext } from "../mfa";
import { listConnectedApps } from "../connected-apps";
import { USERS_DISABLE_PERMISSION } from "../disable-user";
import { erasePerson } from "../governance/erase";
import { hasKey } from "../rbac";
import { sessionAdapter, deleteSessionById, listUserSessions } from "../sessions";
import type { AdminApp, AdminRouteCtx, AppEnv } from "./context";
import { csvFile } from "./context";
import { callSelf } from "./internal";

type C = Context<AppEnv>;
const MAX_BULK = 100;
const people = (n: number) => `${n} ${n === 1 ? "person" : "people"}`;

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);

/** Everything about one person that staff need, beyond roles and profile. */
export function registerPeopleRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body } = ctx;

  async function find(c: C, auth: Auth) {
    const user = await (await auth.$context).internalAdapter.findUserById(c.req.param("id") ?? "");
    return user as (typeof user & { role?: string | null; banned?: boolean | null }) | null;
  }

  // One page to answer "why can they not get in?"
  app.get("/api/admin/users/:id/support", async (c) => {
    const g = await guard(c, false, "accounts.users.view");
    if ("error" in g) return g.error;
    const target = await find(c, g.auth);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const sql = deps.sql(c.env);
    const authContext = (await g.auth.$context) as AuthContext;
    const [factors, trusted, accounts, events, emails, failures, orgs, life, apps, requests] =
      await Promise.all([
        factorsFor(authContext, target.id),
        trustedDevices(authContext, target.id),
        (await g.auth.$context).internalAdapter.findAccounts(target.id),
        listEvents(sql, target.id, { limit: 20 }),
        sql.query(
          `SELECT id, subject, template, status, error, sent_at FROM email_log
           WHERE lower(to_email) = lower($1) ORDER BY sent_at DESC LIMIT 10`,
          [target.email],
        ),
        sql.query(
          `SELECT at, method, reason, country, device FROM sign_in_attempt
           WHERE email = lower($1) AND NOT ok AND at > now() - interval '30 days' ORDER BY at DESC LIMIT 10`,
          [target.email],
        ),
        sql.query(
          `SELECT o.id, o.name, o.status, m.role FROM organisation_member m
           JOIN organisation o ON o.id = m.organisation_id WHERE m.user_id = $1 ORDER BY o.name`,
          [target.id],
        ),
        sql.query(
          `SELECT l.*, u.ban_reason FROM "user" u LEFT JOIN user_lifecycle l ON l.user_id = u.id
           WHERE u.id = $1`,
          [target.id],
        ),
        listConnectedApps(g.auth, target.id).catch(() => []),
        sql.query(
          `SELECT id, topic, status, created_at FROM support_request
           WHERE user_id = $1 ORDER BY created_at DESC LIMIT 5`,
          [target.id],
        ),
      ]);
    const l = life[0] ?? {};
    const state = target.banned
      ? l.offboarded_at
        ? "offboarded"
        : "suspended"
      : l.leaves_at
        ? "leaving"
        : "active";
    return c.json({
      signIn: {
        password: accounts.some((a) => a.providerId === "credential" && a.password),
        google: accounts.some((a) => a.providerId === "google"),
        microsoft: accounts.some((a) => a.providerId === "microsoft"),
        totp: factors.totp,
        passkeys: factors.passkeys,
        trustedDevices: trusted.length,
      },
      lifecycle: {
        state,
        reason: (target.banned ? l.ban_reason : l.leave_reason) ?? null,
        leavesAt: iso(l.leaves_at),
        offboardedAt: iso(l.offboarded_at),
      },
      events,
      failures: failures.map((f) => ({ ...f, at: iso(f.at) })),
      emails: emails.map((e) => ({ ...e, sentAt: iso(e.sent_at) })),
      organisations: orgs,
      apps,
      requests: requests.map((r) => ({
        ...r,
        topic: SUPPORT_TOPICS.find((x) => x.value === r.topic)?.label ?? r.topic,
        createdAt: iso(r.created_at),
      })),
    });
  });

  app.post("/api/admin/users/:id/trust/clear", async (c) => {
    const g = await guard(c, true, "accounts.users.mfa_reset");
    if ("error" in g) return g.error;
    const target = await find(c, g.auth);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const count = await forgetTrustedDevices((await g.auth.$context) as AuthContext, target.id);
    await log(c, g.access, g.user, "user.trust_cleared", target.email, {
      userId: target.id,
      count,
    });
    return c.json({ ok: true, count });
  });

  app.post("/api/admin/users/:id/sessions/revoke-all", async (c) => {
    const g = await guard(c, true, USERS_DISABLE_PERMISSION);
    if ("error" in g) return g.error;
    const target = await find(c, g.auth);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const adapter = await sessionAdapter(g.auth);
    let count = 0;
    for (const row of await listUserSessions(adapter, target.id)) {
      if (await deleteSessionById(adapter, row.id)) count += 1;
    }
    await log(c, g.access, g.user, "user.signed_out", target.email, { userId: target.id, count });
    return c.json({ ok: true, count });
  });

  // A leaving date. The scheduled-leavers job closes the account when it arrives.
  app.post("/api/admin/users/:id/leaving", async (c) => {
    const g = await guard(c, true, USERS_DISABLE_PERMISSION);
    if ("error" in g) return g.error;
    const target = await find(c, g.auth);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    if (target.id === g.user.id) {
      return c.json({ error: "SELF", message: "You can't schedule your own account." }, 400);
    }
    const b = await body(c);
    const sql = deps.sql(c.env);
    if (!b.date) {
      const [before] = await sql.query(
        `UPDATE user_lifecycle l SET leaves_at = NULL, leave_reason = NULL, updated_at = now()
         FROM (SELECT leaves_at, leave_reason FROM user_lifecycle WHERE user_id = $1) old
         WHERE l.user_id = $1 RETURNING old.leaves_at, old.leave_reason`,
        [target.id],
      );
      await log(c, g.access, g.user, "user.leaving_cancelled", target.email, { userId: target.id });
      return c.json({
        ok: true,
        undo: before?.leaves_at
          ? {
              path: `/api/admin/users/${target.id}/leaving`,
              body: { date: iso(before.leaves_at)!.slice(0, 10), reason: before.leave_reason },
            }
          : undefined,
      });
    }
    const at = new Date(`${String(b.date).slice(0, 10)}T23:00:00Z`);
    if (Number.isNaN(at.getTime()) || at.getTime() < Date.now()) {
      return c.json(
        { error: "INVALID", field: "date", message: "Choose a date from today onwards." },
        400,
      );
    }
    const reason =
      String(b.reason ?? "")
        .trim()
        .slice(0, 200) || null;
    await sql.query(
      `INSERT INTO user_lifecycle (user_id, leaves_at, leave_reason, scheduled_by)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (user_id) DO UPDATE SET leaves_at = EXCLUDED.leaves_at,
         leave_reason = EXCLUDED.leave_reason, scheduled_by = EXCLUDED.scheduled_by,
         updated_at = now()`,
      [target.id, at.toISOString(), reason, g.user.email],
    );
    await log(c, g.access, g.user, "user.leaving_scheduled", target.email, {
      userId: target.id,
      leavesAt: at.toISOString(),
      reason,
    });
    return c.json({ ok: true });
  });

  // Leaving for good: the account closes and every membership and role goes with it.
  app.post("/api/admin/users/:id/offboard", async (c) => {
    const g = await guard(c, true, USERS_DISABLE_PERMISSION);
    if ("error" in g) return g.error;
    const target = await find(c, g.auth);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const b = await body(c);
    const closed = await callSelf<{ error?: string; message?: string }>(
      app,
      c,
      `/api/admin/users/${target.id}/disable`,
      { method: "POST", body: { reason: b.reason || "Left" }, batch: true },
    );
    if (!closed.ok) return c.json(closed.data, closed.status as 400);
    const removed = await offboard(deps.sql(c.env), target.id);
    await log(c, g.access, g.user, "user.offboarded", target.email, {
      userId: target.id,
      ...removed,
    });
    return c.json({ ok: true });
  });

  // What the law calls a subject access request, for somebody who cannot sign in to do it.
  app.post("/api/admin/users/:id/data", async (c) => {
    const g = await guard(c, true, "accounts.users.export");
    if ("error" in g) return g.error;
    if (!hasKey(g.effective.permissionsClaim, "accounts.roles.manage")) {
      return c.json({ error: "FORBIDDEN", message: "Only an admin or an owner can do that." }, 403);
    }
    const sql = deps.sql(c.env);
    const id = c.req.param("id");
    const file = await exportPerson(g.auth, sql, id);
    if (!file) return c.json({ error: "NOT_FOUND" }, 404);
    const [notes, labels] = await Promise.all([
      sql.query(
        `SELECT body, created_at FROM staff_note WHERE entity = 'user' AND entity_id = $1`,
        [id],
      ),
      sql.query(`SELECT tag FROM entity_tag WHERE entity = 'user' AND entity_id = $1`, [id]),
    ]);
    await log(c, g.access, g.user, "user.data_exported", file.account.email, { userId: id });
    return c.json({
      filename: "lifesmart-account.json",
      file: {
        ...file,
        checkBeforeSending: {
          why: "Staff wrote these. Take out anything about somebody else before you send the file.",
          notes,
          labels: labels.map((row) => row.tag),
        },
      },
    });
  });

  // Deleting for good. The account has to be closed first, so one wrong click is never enough.
  app.post("/api/admin/users/:id/erase", async (c) => {
    const g = await guard(c, true, USERS_DISABLE_PERMISSION);
    if ("error" in g) return g.error;
    if (!hasKey(g.effective.permissionsClaim, "accounts.roles.manage")) {
      return c.json({ error: "FORBIDDEN", message: "Only an admin or an owner can do that." }, 403);
    }
    const sql = deps.sql(c.env);
    if (!(await isFresh(sql, g.user.session))) return c.json(STEP_UP_REQUIRED, 403);
    const target = await find(c, g.auth);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    if (!(target as { banned?: boolean | null }).banned) {
      return c.json(
        { error: "STILL_OPEN", message: "Disable or offboard the account before deleting it." },
        409,
      );
    }
    const b = await body(c);
    const why = String(b.reason ?? "")
      .trim()
      .slice(0, 200);
    if (
      String(b.confirm ?? "")
        .trim()
        .toLowerCase() !== target.email.toLowerCase()
    ) {
      const message = "Type their email address exactly.";
      return c.json({ error: "INVALID", field: "confirm", message }, 400);
    }
    if (why.length < 5) {
      const message = "Say why, for example who asked and when.";
      return c.json({ error: "INVALID", field: "reason", message }, 400);
    }
    const parts = { auth: g.auth, access: g.access, sql, env: c.env, fetch: deps.fetch };
    await erasePerson(parts, target, {
      id: g.user.id,
      email: g.user.email,
      why,
      ip: c.req.header("cf-connecting-ip") ?? null,
    });
    return c.json({ ok: true });
  });

  // ---- Many people at once. Each goes through the single endpoint, so every rule and audit
  // entry is the same as doing them one by one.
  const BULK: Record<
    string,
    { said: string; path: (id: string) => string; body?: (b: Record<string, unknown>) => unknown }
  > = {
    disable: {
      said: "disabled",
      path: (id) => `/api/admin/users/${id}/disable`,
      body: (b) => ({ reason: b.reason }),
    },
    enable: { said: "enabled", path: (id) => `/api/admin/users/${id}/enable` },
    "sign-out": { said: "signed out", path: (id) => `/api/admin/users/${id}/sessions/revoke-all` },
    "mfa-reset": {
      said: "reset",
      path: (id) => `/api/admin/users/${id}/mfa-reset`,
      body: (b) => ({ reason: b.reason }),
    },
    resend: { said: "sent a new link", path: (id) => `/api/admin/users/${id}/resend-invite` },
    "add-role": { said: "updated", path: (id) => `/api/admin/users/${id}/roles` },
    "remove-role": { said: "updated", path: (id) => `/api/admin/users/${id}/roles` },
    "invite-to-org": { said: "invited", path: (id) => `/api/admin/users/${id}` },
  };
  app.post("/api/admin/users/bulk", async (c) => {
    const g = await guard(c, true, "accounts.users.view");
    if ("error" in g) return g.error;
    const b = await body(c);
    const action = String(b.action ?? "");
    const spec = Object.hasOwn(BULK, action) ? BULK[action]! : null;
    const ids = Array.isArray(b.ids) ? [...new Set(b.ids.map(String))] : [];
    if (!spec || !ids.length || ids.length > MAX_BULK) {
      return c.json({ error: "INVALID", message: `Choose up to ${MAX_BULK} people.` }, 400);
    }
    const role = String(b.role ?? "");
    const org = String(b.organisationId ?? "");
    const roles = action.endsWith("-role") ? await g.access.getUsersRoleIds(ids) : null;
    const worked: string[] = [];
    const problems = new Map<string, number>();
    for (const id of ids) {
      let path = spec.path(id);
      let payload = spec.body?.(b) ?? {};
      if (roles) {
        const now = roles.get(id) ?? [];
        const has = now.includes(role);
        if (has === (action === "add-role")) continue;
        payload = { roleIds: has ? now.filter((r) => r !== role) : [...now, role] };
      }
      if (action === "invite-to-org") {
        const user = await (await g.auth.$context).internalAdapter.findUserById(id);
        path = `/api/admin/orgs/${encodeURIComponent(org)}/invites`;
        payload = { email: user?.email, name: user?.name, role: "member" };
      }
      const res = await callSelf<{ error?: string; message?: string }>(app, c, path, {
        method: "POST",
        body: payload,
        batch: true,
      });
      if (res.ok) worked.push(id);
      // Nothing has changed yet, so the browser can ask for proof and send it all again.
      else if (res.data.error === "STEP_UP_REQUIRED") return c.json(res.data, 403);
      else {
        const why = res.data.message ?? "Something went wrong.";
        problems.set(why, (problems.get(why) ?? 0) + 1);
      }
    }
    const failed = [...problems.values()].reduce((a, n) => a + n, 0);
    if (!worked.length && failed) {
      return c.json({ error: "NONE", message: [...problems.keys()].join(" ") }, 400);
    }
    const why = [...problems].map(([text, n]) => ` ${people(n)} skipped: ${text}`).join("");
    const reverse =
      {
        disable: "enable",
        enable: "disable",
        "add-role": "remove-role",
        "remove-role": "add-role",
      }[action] ?? null;
    return c.json({
      ok: true,
      said: worked.length ? `${people(worked.length)} ${spec.said}.${why}` : "Nothing to change.",
      undo:
        reverse && worked.length
          ? { path: "/api/admin/users/bulk", body: { action: reverse, ids: worked, role } }
          : undefined,
    });
  });

  app.post("/api/admin/users/export", async (c) => {
    const g = await guard(c, true, "accounts.users.export");
    if ("error" in g) return g.error;
    const b = await body(c);
    const ids = Array.isArray(b.ids) ? b.ids.map(String).slice(0, MAX_BULK) : null;
    const query = new URLSearchParams(typeof b.query === "string" ? b.query : "");
    const rows: Record<string, unknown>[] = [];
    // The list endpoint, so the file holds exactly what the filters show.
    for (let offset = 0; offset < 5000; offset += 50) {
      query.set("offset", String(offset));
      query.set("limit", "50");
      const page = await callSelf<{ users: Record<string, unknown>[]; total: number }>(
        app,
        c,
        `/api/admin/users?${query}`,
      );
      rows.push(...(page.data.users ?? []));
      if (!page.ok || offset + 50 >= page.data.total) break;
    }
    const chosen = ids ? rows.filter((u) => ids.includes(String(u.id))) : rows;
    await log(c, g.access, g.user, "users.exported", "users", { count: chosen.length });
    const cols = [
      "name",
      "email",
      "accessLevel",
      "jobTitle",
      "employeeType",
      "organisation",
      "disabled",
      "emailVerified",
      "createdAt",
      "lastActiveAt",
    ];
    const text = [cols.join(","), ...chosen.map((u) => cols.map((k) => csvCell(u[k])).join(","))];
    return csvFile(c, "people.csv", `${text.join("\n")}\n`);
  });
}

/** Removes what a leaver should no longer hold. History (audit, notes) stays. */
export async function offboard(sql: Sql, userId: string) {
  const [roles, orgs] = await sql.transaction([
    { text: `DELETE FROM user_role WHERE user_id = $1 RETURNING role_id`, params: [userId] },
    {
      text: `DELETE FROM organisation_member WHERE user_id = $1 RETURNING organisation_id`,
      params: [userId],
    },
    { text: `DELETE FROM permission_override WHERE user_id = $1`, params: [userId] },
    {
      text: `INSERT INTO user_lifecycle (user_id, offboarded_at) VALUES ($1, now())
             ON CONFLICT (user_id) DO UPDATE
               SET offboarded_at = now(), leaves_at = NULL, updated_at = now()`,
      params: [userId],
    },
  ]);
  return { roles: roles!.length, organisations: orgs!.length };
}
