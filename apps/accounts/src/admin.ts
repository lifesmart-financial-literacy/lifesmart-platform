import type { Context, Hono } from "hono";
import type { AccessStore, EmailLog } from "./access";
import {
  INVITE_TTL_SECONDS,
  hashInviteToken,
  inviteMail,
  inviteStatus,
  inviteUrl,
  isEmail,
  newInviteToken,
  normalizeDomain,
  normalizeEmail,
} from "./access";
import type { Auth } from "./auth";
import {
  emailEnabled,
  fetchResendEmail,
  sendAndLogMail,
  shouldUpdateEmailStatus,
  statusFromResendEvent,
} from "./email";
import type { Env } from "./env";
import { parseEmployeeType, parseJobTitle } from "./staff";

// Staff-only admin API behind /admin (role "admin" in the accounts database).
// Every change is checked server-side, rate limited (from the audit log, so it holds across
// Worker isolates) and audit-logged. Better Auth's own /api/auth/admin/* routes are blocked
// in app.ts so nothing bypasses this.

type AppEnv = { Bindings: Env };
export interface AdminDeps {
  auth: (env: Env) => Auth;
  access: (env: Env) => AccessStore;
  fetch: typeof fetch;
}

/** Changes per admin per minute. */
export const ADMIN_RATE_LIMIT = 30;

type SessionUser = { id: string; email: string; name: string; role?: string | null; banned?: boolean | null };

export async function sessionUser(auth: Auth, headers: Headers): Promise<SessionUser | null> {
  // Straight from the database, not the 5-minute cookie cache: a new or removed admin role, or
  // a disabled account, takes effect immediately.
  const session = await auth.api.getSession({ headers, query: { disableCookieCache: true } });
  return session ? (session.user as SessionUser) : null;
}

export function isAdmin(user: SessionUser | null): boolean {
  return Boolean(user && user.role === "admin" && !user.banned);
}

const publicInvite = (i: Awaited<ReturnType<AccessStore["listInvites"]>>[number]) => ({
  id: i.id,
  email: i.email,
  name: i.name,
  jobTitle: i.jobTitle,
  employeeType: i.employeeType,
  status: inviteStatus(i),
  createdAt: i.createdAt.toISOString(),
  sentAt: i.sentAt.toISOString(),
  expiresAt: i.expiresAt.toISOString(),
  acceptedAt: i.acceptedAt?.toISOString() ?? null,
});

const publicEmail = (e: EmailLog) => ({
  id: e.id,
  to: e.toEmail,
  from: e.fromEmail,
  subject: e.subject,
  template: e.template,
  resendId: e.resendId,
  messageId: e.messageId,
  status: e.status,
  error: e.error,
  sentAt: e.sentAt.toISOString(),
  updatedAt: e.updatedAt.toISOString(),
});

export function registerAdminRoutes(app: Hono<AppEnv>, deps: AdminDeps) {
  type C = Context<AppEnv>;

  async function guard(c: C, change: boolean) {
    c.header("cache-control", "no-store");
    if (change && c.req.header("origin") !== new URL(c.env.ACCOUNTS_URL).origin) {
      return { error: c.json({ error: "FORBIDDEN_ORIGIN" }, 403) };
    }
    const auth = deps.auth(c.env);
    const user = await sessionUser(auth, c.req.raw.headers);
    if (!user) return { error: c.json({ error: "UNAUTHENTICATED" }, 401) };
    if (!isAdmin(user)) return { error: c.json({ error: "FORBIDDEN" }, 403) };
    const access = deps.access(c.env);
    if (change && (await access.countRecentActions(user.id, 60)) >= ADMIN_RATE_LIMIT) {
      return { error: c.json({ error: "RATE_LIMITED", message: "Too many changes. Wait a minute." }, 429) };
    }
    return { user, auth, access };
  }

  function log(c: C, access: AccessStore, user: SessionUser, action: string, target: string, detail?: Record<string, unknown>) {
    return access.audit({
      actorId: user.id,
      actorEmail: user.email,
      action,
      target,
      detail: detail ?? null,
      ip: c.req.header("cf-connecting-ip") ?? null,
    });
  }

  async function body(c: C): Promise<Record<string, unknown>> {
    try {
      const b = await c.req.json();
      return b && typeof b === "object" ? (b as Record<string, unknown>) : {};
    } catch {
      return {};
    }
  }

  async function send(
    c: C,
    access: AccessStore,
    user: SessionUser,
    to: string,
    name: string | null,
    token: string,
    inviteId: string,
  ) {
    await sendAndLogMail(
      c.env,
      inviteMail(c.env, { to, name, inviter: user.name || user.email, url: inviteUrl(c.env, token) }),
      deps.fetch,
      access,
      { inviteId, via: "admin" },
    );
  }

  // ---- invites
  app.get("/api/admin/invites", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    return c.json({ invites: (await g.access.listInvites(200)).map(publicInvite) });
  });

  app.post("/api/admin/invites", async (c) => {
    const g = await guard(c, true);
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env)) return c.json({ error: "EMAIL_DISABLED", message: "Email sending isn't configured." }, 503);
    const b = await body(c);
    const email = normalizeEmail(String(b.email ?? ""));
    const name = String(b.name ?? "").trim().slice(0, 100) || null;
    const jobTitle = parseJobTitle(b.jobTitle ?? b.job_title);
    const employeeType = parseEmployeeType(b.employeeType ?? b.employee_type ?? b.type);
    if (jobTitle === undefined) return c.json({ error: "INVALID_TITLE", message: "Enter a shorter job title." }, 400);
    if (employeeType === undefined) return c.json({ error: "INVALID_TYPE", message: "Choose intern, full-time, part-time, fractional or contractor." }, 400);
    if (!isEmail(email)) return c.json({ error: "INVALID_EMAIL", message: "Enter a valid email address." }, 400);
    const ctx = await g.auth.$context;
    if (await ctx.internalAdapter.findUserByEmail(email)) {
      return c.json({ error: "USER_EXISTS", message: "That email already has a LifeSmart account." }, 409);
    }
    const token = newInviteToken();
    const invite = await g.access.createInvite({
      email,
      name,
      invitedBy: g.user.id,
      tokenHash: await hashInviteToken(token),
      expiresAt: new Date(Date.now() + INVITE_TTL_SECONDS * 1000),
      jobTitle,
      employeeType,
    });
    await log(c, g.access, g.user, "invite.created", email, {
      inviteId: invite.id,
      jobTitle,
      employeeType,
    });
    try {
      await send(c, g.access, g.user, email, name, token, invite.id);
    } catch {
      return c.json({ error: "EMAIL_FAILED", message: "Invite saved, but the email didn't send. Try Resend.", invite: publicInvite(invite) }, 502);
    }
    return c.json({ invite: publicInvite(invite) }, 201);
  });

  app.post("/api/admin/invites/:id/resend", async (c) => {
    const g = await guard(c, true);
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env)) return c.json({ error: "EMAIL_DISABLED" }, 503);
    const token = newInviteToken();
    const invite = await g.access.refreshInvite(
      c.req.param("id"),
      await hashInviteToken(token),
      new Date(Date.now() + INVITE_TTL_SECONDS * 1000),
    );
    if (!invite) return c.json({ error: "NOT_FOUND", message: "That invite was accepted or revoked." }, 404);
    await log(c, g.access, g.user, "invite.resent", invite.email, { inviteId: invite.id });
    try {
      await send(c, g.access, g.user, invite.email, invite.name, token, invite.id);
    } catch {
      return c.json({ error: "EMAIL_FAILED", message: "The email didn't send. Try again." }, 502);
    }
    return c.json({ invite: publicInvite(invite) });
  });

  app.post("/api/admin/invites/:id/revoke", async (c) => {
    const g = await guard(c, true);
    if ("error" in g) return g.error;
    const invite = await g.access.revokeInvite(c.req.param("id"));
    if (!invite) return c.json({ error: "NOT_FOUND", message: "That invite was accepted or revoked." }, 404);
    await log(c, g.access, g.user, "invite.revoked", invite.email, { inviteId: invite.id });
    return c.json({ invite: publicInvite(invite) });
  });

  // ---- users
  app.get("/api/admin/users", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    const q = (c.req.query("q") ?? "").trim().toLowerCase().slice(0, 100);
    const offset = Math.max(0, Number(c.req.query("offset") ?? 0) || 0);
    const result = await g.auth.api.listUsers({
      headers: c.req.raw.headers,
      query: {
        limit: 50,
        offset,
        sortBy: "createdAt",
        sortDirection: "desc",
        ...(q ? { searchValue: q, searchField: "email", searchOperator: "contains" } : {}),
      },
    });
    const raw = result.users as (SessionUser & { emailVerified: boolean; createdAt: Date })[];
    const profiles = await g.access.getStaffProfiles(raw.map((u) => u.id));
    const users = raw.map((u) => {
      const staff = profiles.get(u.id) ?? { jobTitle: null, employeeType: null };
      return {
        id: u.id,
        email: u.email,
        name: u.name,
        role: u.role ?? "user",
        jobTitle: staff.jobTitle,
        employeeType: staff.employeeType,
        disabled: Boolean(u.banned),
        emailVerified: u.emailVerified,
        createdAt: new Date(u.createdAt).toISOString(),
      };
    });
    return c.json({ users, total: (result as { total?: number }).total ?? users.length });
  });

  for (const action of ["disable", "enable"] as const) {
    app.post(`/api/admin/users/:id/${action}`, async (c) => {
      const g = await guard(c, true);
      if ("error" in g) return g.error;
      const userId = c.req.param("id");
      if (userId === g.user.id) return c.json({ error: "SELF", message: "You can't disable your own account." }, 400);
      const ctx = await g.auth.$context;
      const target = await ctx.internalAdapter.findUserById(userId);
      if (!target) return c.json({ error: "NOT_FOUND" }, 404);
      if (action === "disable") {
        // Also signs them out everywhere.
        await g.auth.api.banUser({ headers: c.req.raw.headers, body: { userId, banReason: "Disabled by LifeSmart staff" } });
      } else {
        await g.auth.api.unbanUser({ headers: c.req.raw.headers, body: { userId } });
      }
      await log(c, g.access, g.user, `user.${action}d`, target.email, { userId });
      return c.json({ ok: true });
    });
  }

  // ---- allowed domains
  app.get("/api/admin/domains", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    return c.json({ domains: await g.access.listDomains() });
  });
  app.post("/api/admin/domains", async (c) => {
    const g = await guard(c, true);
    if ("error" in g) return g.error;
    const b = await body(c);
    const domain = normalizeDomain(String(b.domain ?? ""));
    if (!domain) return c.json({ error: "INVALID_DOMAIN", message: "Enter a domain like school.org.uk." }, 400);
    const note = String(b.note ?? "").trim().slice(0, 200) || null;
    await g.access.addDomain(domain, note, g.user.id);
    await log(c, g.access, g.user, "domain.added", domain, note ? { note } : undefined);
    return c.json({ ok: true, domain }, 201);
  });
  app.post("/api/admin/domains/:domain/remove", async (c) => {
    const g = await guard(c, true);
    if ("error" in g) return g.error;
    const domain = normalizeDomain(c.req.param("domain")) ?? "";
    if (!(await g.access.removeDomain(domain))) return c.json({ error: "NOT_FOUND" }, 404);
    await log(c, g.access, g.user, "domain.removed", domain);
    return c.json({ ok: true });
  });

  app.post("/api/admin/users/:id/staff", async (c) => {
    const g = await guard(c, true);
    if ("error" in g) return g.error;
    const userId = c.req.param("id");
    const ctx = await g.auth.$context;
    const target = await ctx.internalAdapter.findUserById(userId);
    if (!target) return c.json({ error: "NOT_FOUND" }, 404);
    const b = await body(c);
    const jobTitle = parseJobTitle(b.jobTitle ?? b.job_title);
    const employeeType = parseEmployeeType(b.employeeType ?? b.employee_type ?? b.type);
    if (jobTitle === undefined) return c.json({ error: "INVALID_TITLE", message: "Enter a shorter job title." }, 400);
    if (employeeType === undefined) return c.json({ error: "INVALID_TYPE", message: "Choose intern, full-time, part-time, fractional or contractor." }, 400);
    const before = await g.access.getStaffProfile(userId);
    await g.access.setStaffProfile(userId, { jobTitle, employeeType });
    await log(c, g.access, g.user, "staff.updated", target.email, {
      userId,
      from: before,
      to: { jobTitle, employeeType },
    });
    return c.json({ ok: true, jobTitle, employeeType });
  });

  // ---- email log
  app.get("/api/admin/emails", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    return c.json({ emails: (await g.access.listEmails(200)).map(publicEmail) });
  });

  async function refreshOne(env: Env, access: AccessStore, id: string) {
    const row = await access.getEmail(id);
    if (!row?.resendId) return row;
    const live = await fetchResendEmail(env, row.resendId, deps.fetch);
    if (!live?.lastEvent) return row;
    const next = statusFromResendEvent(live.lastEvent);
    if (!shouldUpdateEmailStatus(row.status, next) && !live.messageId) return row;
    if (!shouldUpdateEmailStatus(row.status, next) && live.messageId) {
      return (await access.updateEmailStatus(row.resendId, row.status, { messageId: live.messageId })) ?? row;
    }
    return (await access.updateEmailStatus(row.resendId, next, { messageId: live.messageId })) ?? row;
  }

  app.post("/api/admin/emails/refresh", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env)) return c.json({ error: "EMAIL_DISABLED" }, 503);
    const rows = await g.access.listEmails(200);
    let updated = 0;
    for (const row of rows) {
      if (!row.resendId) continue;
      const next = await refreshOne(c.env, g.access, row.id);
      if (next && next.status !== row.status) updated += 1;
    }
    return c.json({ ok: true, updated, emails: (await g.access.listEmails(200)).map(publicEmail) });
  });

  app.post("/api/admin/emails/:id/refresh", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env)) return c.json({ error: "EMAIL_DISABLED" }, 503);
    const row = await refreshOne(c.env, g.access, c.req.param("id"));
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    return c.json({ email: publicEmail(row) });
  });

  // ---- audit
  app.get("/api/admin/audit", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    const rows = await g.access.listAudit(100);
    return c.json({ entries: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })) });
  });
}
