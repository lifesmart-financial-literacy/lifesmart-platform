import type { AdminApp, AdminRouteCtx, GuardOk } from "./context";
import { ACCESS_LEVELS, hasKey, parseAccessLevel } from "../rbac";
import type { Env } from "../env";
import type { Sql } from "../db";
import { callSelf } from "./internal";
import { emailEnabled } from "../email";
import { isEmail, normalizeEmail } from "../access";
import { isOrgRole } from "../orgs";
import { type ListedPerson, readList } from "../invites/list";
import { inviteRoles, roleGuard } from "./invites";

/** The most people in one list, and the most sent in one request. The browser sends the rest. */
export const MAX_LIST = 100;
export const SEND_AT_ONCE = 10;
/** Resend's free plan. EMAIL_DAILY_LIMIT says otherwise when the plan changes. */
const FREE_PLAN = 100;

/** What everyone on the list gets unless their own row says something else. */
interface Shared {
  organisationId: string | null;
  role: string;
  accessLevel: string;
}

export interface CheckedRow {
  email: string;
  name: string | null;
  /** Where they are going and as what, in words. */
  joining: string;
  organisationId: string | null;
  role: string;
  /** Why they are left out. Null when an invitation will go. */
  problem: string | null;
}

export async function emailsToday(sql: Sql, env: Env) {
  const [row] = await sql.query(
    `SELECT count(*)::int AS n FROM email_log
     WHERE sent_at >= date_trunc('day', now()) AND status <> 'suppressed'`,
  );
  return { sent: Number(row?.n ?? 0), limit: Number(env.EMAIL_DAILY_LIMIT) || FREE_PLAN };
}

const levelNamed = (text: string) =>
  parseAccessLevel(text.toLowerCase()) ??
  Object.values(ACCESS_LEVELS).find((l) => l.name.toLowerCase() === text.toLowerCase())?.id ??
  null;

/** Looks at every person before anything is sent, with a few queries for the whole list. */
async function check(
  g: GuardOk,
  sql: Sql,
  people: ListedPerson[],
  shared: Shared,
): Promise<CheckedRow[]> {
  const emails = [...new Set(people.map((p) => p.email))];
  const [orgs, accounts, waiting, guard] = await Promise.all([
    sql.query(`SELECT id, name, status FROM organisation`),
    sql.query(
      `SELECT lower(u.email) AS email, u.principal,
         array(SELECT m.organisation_id FROM organisation_member m WHERE m.user_id = u.id) AS orgs
       FROM "user" u WHERE lower(u.email) = ANY($1)`,
      [emails],
    ),
    sql.query(
      `SELECT email FROM invite WHERE email = ANY($1) AND accepted_at IS NULL
         AND revoked_at IS NULL AND expires_at > now()`,
      [emails],
    ),
    roleGuard(g),
  ]);
  const claim = g.effective.permissionsClaim ?? g.effective.permissions;
  const account = new Map(accounts.map((a) => [String(a.email), a]));
  const invited = new Set(waiting.map((w) => String(w.email)));
  const seen = new Set<string>();

  return people.map((person): CheckedRow => {
    const given = person.organisation?.toLowerCase();
    const staff = given === "lifesmart" || (!given && !shared.organisationId);
    const org = staff
      ? null
      : orgs.find((o) =>
          given ? String(o.name).toLowerCase() === given : o.id === shared.organisationId,
        );
    const role = staff
      ? person.role
        ? levelNamed(person.role)
        : shared.accessLevel
      : (person.role?.toLowerCase() ?? shared.role);
    const row = {
      email: person.email,
      name: person.name,
      joining: staff
        ? `LifeSmart${role ? `, ${ACCESS_LEVELS[levelNamed(role)!].name}` : ""}`
        : `${org ? org.name : person.organisation}${role ? `, ${role}` : ""}`,
      organisationId: org ? String(org.id) : null,
      role: role ?? "",
    };
    const why = (): string | null => {
      if (!person.email) return "No email address";
      if (!isEmail(person.email)) return "Not an email address";
      if (seen.has(person.email)) return "On the list twice";
      seen.add(person.email);
      if (!staff && !org) return "We do not know that organisation";
      if (org && org.status !== "active") return "That organisation is not active";
      if (role === null || (!staff && !isOrgRole(role))) return `"${person.role}" is not a role`;
      if (!hasKey(claim, staff ? "accounts.invites.send" : "accounts.orgs.members"))
        return "You cannot invite people there";
      const has = account.get(person.email);
      if (has && staff) return "Already has an account";
      if (has?.principal === "employee") return "LifeSmart staff, so cannot join an organisation";
      if (has && (has.orgs as string[]).includes(String(org!.id))) return "Already a member";
      if (invited.has(person.email)) return "Already invited";
      return staff ? guard(person.email, inviteRoles({ accessLevel: role })) : null;
    };
    return { ...row, problem: why() };
  });
}

/** Inviting a list of people: read and check it, then send it a few at a time. */
export function registerBulkInviteRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, body } = ctx;

  app.post("/api/admin/invites/bulk", async (c) => {
    const g = await guard(c, true, ["accounts.invites.send", "accounts.orgs.members"]);
    if ("error" in g) return g.error;
    const b = await body(c);
    const fail = (message: string, field?: string) =>
      c.json({ error: "INVALID", field, message }, 400);

    if (b.confirm !== true) {
      const people = readList(String(b.text ?? ""));
      if (!people.length) return fail("Add at least one email address.", "text");
      if (people.length > MAX_LIST) {
        const message = `That is ${people.length} people. Send up to ${MAX_LIST} at a time.`;
        return fail(message, "text");
      }
      const sql = deps.sql(c.env);
      const rows = await check(g, sql, people, {
        organisationId: String(b.organisationId ?? "") || null,
        role: String(b.role ?? "") || "member",
        accessLevel: parseAccessLevel(b.accessLevel) ?? "",
      });
      const ready = rows.filter((r) => !r.problem).length;
      const { sent, limit } = await emailsToday(sql, c.env);
      return c.json({
        rows,
        ready,
        atOnce: SEND_AT_ONCE,
        warning:
          ready && sent + ready > limit
            ? `The email plan allows ${limit} a day and ${sent} have gone today, so some of these may not arrive. Send the rest tomorrow.`
            : null,
      });
    }

    if (!emailEnabled(c.env))
      return c.json(
        {
          error: "EMAIL_DISABLED",
          message:
            "Email is not set up here, so nothing was sent. Copy the link and send it yourself.",
        },
        503,
      );
    const rows = Array.isArray(b.rows) ? (b.rows as Record<string, unknown>[]) : [];
    if (!rows.length || rows.length > SEND_AT_ONCE)
      return fail(`Send between 1 and ${SEND_AT_ONCE} people at a time.`);
    // Each goes through the same door as a single invitation, so the same rules and the same
    // log entry apply. One after another, because the email service limits how fast we send.
    const results: { email: string; problem: string | null }[] = [];
    for (const row of rows) {
      const email = normalizeEmail(String(row.email ?? ""));
      const res = await callSelf<{ message?: string }>(app, c, "/api/admin/invites", {
        method: "POST",
        batch: true,
        body: {
          email,
          name: row.name,
          organisationId: row.organisationId,
          ...(row.organisationId ? { role: row.role } : { accessLevel: row.role }),
          jobTitle: b.jobTitle,
          employeeType: b.employeeType,
          message: b.message,
          days: b.days,
        },
      });
      results.push({ email, problem: res.ok ? null : (res.data.message ?? "It did not send.") });
    }
    return c.json({ results });
  });

  /** One group of a bigger job. The browser asks again until nothing is left. */
  function sweep(action: "resend" | "revoke") {
    const permission = action === "resend" ? "accounts.invites.send" : "accounts.invites.revoke";
    const which = action === "resend" ? "expires_at <= now()" : "expires_at > now()";
    app.post(`/api/admin/invites/${action}-all`, async (c) => {
      const g = await guard(c, true, permission);
      if ("error" in g) return g.error;
      const b = await body(c);
      const org = String(b.organisationId ?? "");
      // Taking back every waiting invitation everywhere is never what someone means.
      if (action === "revoke" && !org)
        return c.json({ error: "INVALID", message: "Choose an organisation first." }, 400);
      const rows = await deps.sql(c.env).query(
        `SELECT id, count(*) OVER ()::int AS total FROM invite i
         WHERE accepted_at IS NULL AND revoked_at IS NULL AND ${which}
           AND ($1 = '' OR coalesce(organisation_id, 'staff') = $1)
           AND NOT (id = ANY($2::text[]))
         ORDER BY created_at LIMIT ${SEND_AT_ONCE}`,
        [org, Array.isArray(b.skip) ? b.skip.map(String).slice(0, 1000) : []],
      );
      const failed: string[] = [];
      for (const { id } of rows) {
        const res = await callSelf(app, c, `/api/admin/invites/${id}/${action}`, {
          method: "POST",
          batch: true,
        });
        if (!res.ok) failed.push(String(id));
      }
      return c.json({
        done: rows.length - failed.length,
        failed,
        left: Number(rows[0]?.total ?? 0) - rows.length,
      });
    });
  }
  sweep("resend");
  sweep("revoke");
}
