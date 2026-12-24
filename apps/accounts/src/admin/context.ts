import type { Context, Hono } from "hono";
import type { AccessStore, EmailLog } from "../access";
import { ADMIN_LIST_PAGE, encodeListCursor, inviteMail, inviteStatus, inviteUrl } from "../access";
import { inviteIdFromMeta, type AuditRow } from "../log-query";
import type { Auth } from "../auth";
import { resolveMfa } from "../mfa";
import type { MfaStore } from "../mfa";
import { sendAndLogMail } from "../email";
import type { Env } from "../env";
import { resolveInviteTtlSeconds } from "../onboarding-flow";
import { canOpenAccountsAdmin, hasKey } from "../rbac";
import type { KeyStore } from "../keys";

export type AppEnv = { Bindings: Env };

export interface AdminDeps {
  auth: (env: Env) => Auth;
  access: (env: Env) => AccessStore;
  keys?: (env: Env) => KeyStore;
  mfa: (env: Env) => MfaStore;
  fetch: typeof fetch;
  onPermissionDenied?: (env: Env, resource: string) => void;
}

export const ADMIN_RATE_LIMIT = 30;

function slugResource(permission: string): string {
  return (
    permission
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .slice(0, 40) || "admin"
  );
}

export type SessionUser = {
  id: string;
  email: string;
  name: string;
  image?: string | null;
  role?: string | null;
  banned?: boolean | null;
};

export async function sessionUser(auth: Auth, headers: Headers): Promise<SessionUser | null> {
  const session = await auth.api.getSession({ headers, query: { disableCookieCache: true } });
  return session ? (session.user as SessionUser) : null;
}

export function isAdmin(user: SessionUser | null): boolean {
  return Boolean(user && user.role === "admin" && !user.banned);
}

export const publicInvite = (i: Awaited<ReturnType<AccessStore["listInvites"]>>[number]) => ({
  id: i.id,
  email: i.email,
  name: i.name,
  jobTitle: i.jobTitle,
  employeeType: i.employeeType,
  roleIds: i.roleIds ?? [],
  status: inviteStatus(i),
  createdAt: i.createdAt.toISOString(),
  sentAt: i.sentAt.toISOString(),
  expiresAt: i.expiresAt.toISOString(),
  acceptedAt: i.acceptedAt?.toISOString() ?? null,
});

export const publicEmail = (e: EmailLog) => ({
  id: e.id,
  to: e.toEmail,
  from: e.fromEmail,
  subject: e.subject,
  template: e.template,
  resendId: e.resendId,
  messageId: e.messageId,
  status: e.status,
  error: e.error,
  inviteId: inviteIdFromMeta(e.meta),
  sentAt: e.sentAt.toISOString(),
  updatedAt: e.updatedAt.toISOString(),
});

export const publicAudit = (r: AuditRow) => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
});

export async function maybePurgeLogs(access: AccessStore) {
  const settings = await access.getLogSettings();
  if (settings.lastPurgedAt && Date.now() - settings.lastPurgedAt.getTime() < 12 * 60 * 60 * 1000) {
    return;
  }
  await access.purgeExpiredLogs();
}

export function csvFile(c: Context<AppEnv>, filename: string, body: string) {
  c.header("content-type", "text/csv; charset=utf-8");
  c.header("content-disposition", `attachment; filename="${filename}"`);
  c.header("cache-control", "no-store");
  return c.body(body);
}

export function pageQuery(c: Context<AppEnv>, fallback = ADMIN_LIST_PAGE) {
  const limit = Math.min(100, Math.max(1, Number(c.req.query("limit") ?? fallback) || fallback));
  const cursor = (c.req.query("cursor") ?? "").trim().slice(0, 200) || undefined;
  return { limit, cursor };
}

export { encodeListCursor, ADMIN_LIST_PAGE };

export type GuardOk = {
  user: SessionUser;
  auth: Auth;
  access: AccessStore;
  effective: Awaited<ReturnType<AccessStore["effectivePermissions"]>>;
};

export type GuardResult = GuardOk | { error: Response };

export type AdminRouteCtx = {
  deps: AdminDeps;
  guard: (
    c: Context<AppEnv>,
    change: boolean,
    permission?: string | string[],
  ) => Promise<GuardResult>;
  log: (
    c: Context<AppEnv>,
    access: AccessStore,
    user: SessionUser,
    action: string,
    target: string,
    detail?: Record<string, unknown>,
  ) => ReturnType<AccessStore["audit"]>;
  body: (c: Context<AppEnv>) => Promise<Record<string, unknown>>;
  send: (
    c: Context<AppEnv>,
    access: AccessStore,
    user: SessionUser,
    to: string,
    name: string | null,
    token: string,
    inviteId: string,
  ) => Promise<void>;
  publicInvite: typeof publicInvite;
  publicEmail: typeof publicEmail;
};

export function createAdminContext(deps: AdminDeps): AdminRouteCtx {
  type C = Context<AppEnv>;

  async function guard(
    c: C,
    change: boolean,
    permission?: string | string[],
  ): Promise<GuardResult> {
    c.header("cache-control", "no-store");
    if (change && c.req.header("origin") !== new URL(c.env.ACCOUNTS_URL).origin) {
      return { error: c.json({ error: "FORBIDDEN_ORIGIN" }, 403) };
    }
    const auth = deps.auth(c.env);
    const user = await sessionUser(auth, c.req.raw.headers);
    if (!user) return { error: c.json({ error: "UNAUTHENTICATED" }, 401) };
    const access = deps.access(c.env);
    const effective = await access.effectivePermissions(user.id, {
      email: user.email,
      legacyAdmin: user.role === "admin",
    });
    const mfaStatus = await resolveMfa(
      { ctx: await auth.$context, mfa: deps.mfa(c.env) },
      user.id,
      effective,
    );
    if (mfaStatus.state === "blocked") {
      deps.onPermissionDenied?.(c.env, "mfa");
      return {
        error: c.json(
          {
            error: "MFA_REQUIRED",
            message:
              "Your role requires two-step sign-in or a passkey. Set one up under Security to use the admin area.",
          },
          403,
        ),
      };
    }
    const open = canOpenAccountsAdmin(effective.permissions, effective.legacyAdmin);
    if (!open) {
      deps.onPermissionDenied?.(c.env, "admin");
      return { error: c.json({ error: "FORBIDDEN" }, 403) };
    }
    if (permission) {
      const need = Array.isArray(permission) ? permission : [permission];
      const claim = effective.permissionsClaim ?? effective.permissions;
      const ok = need.some((k) => hasKey(claim, k));
      if (!ok) {
        const resource = slugResource(need[0] ?? "admin");
        deps.onPermissionDenied?.(c.env, resource);
        return {
          error: c.json(
            { error: "FORBIDDEN", message: "You don't have permission to do that." },
            403,
          ),
        };
      }
    }
    if (change && (await access.countRecentActions(user.id, 60)) >= ADMIN_RATE_LIMIT) {
      return {
        error: c.json({ error: "RATE_LIMITED", message: "Too many changes. Wait a minute." }, 429),
      };
    }
    return { user, auth, access, effective };
  }

  function log(
    c: C,
    access: AccessStore,
    user: SessionUser,
    action: string,
    target: string,
    detail?: Record<string, unknown>,
  ) {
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
    const ttl = await resolveInviteTtlSeconds(access);
    await sendAndLogMail(
      c.env,
      inviteMail(c.env, {
        to,
        name,
        inviter: user.name || user.email,
        url: inviteUrl(c.env, token),
        days: Math.round(ttl / 86400),
      }),
      deps.fetch,
      access,
      { inviteId, via: "admin" },
    );
  }

  return { deps, guard, log, body, send, publicInvite, publicEmail };
}

export type AdminApp = Hono<AppEnv>;
