import type { Context, Hono } from "hono";
import type { AccessStore, EmailLog } from "../access";
import { ADMIN_LIST_PAGE, encodeListCursor, inviteMail, inviteStatus, inviteUrl } from "../access";
import { inviteIdFromMeta, type AuditRow } from "../log-query";
import type { Auth } from "../auth";
import { factorsFor, resolveMfa } from "../mfa";
import type { MfaStore } from "../mfa";
import { sendAndLogMail } from "../email";
import type { Sql } from "../db";
import type { Env } from "../env";
import { resolveInviteTtlSeconds } from "../onboarding-flow";
import { canOpenAccountsAdmin, hasKey } from "../rbac";
import { isFresh, STEP_UP_REQUIRED } from "../account/step-up";
import { isBatched, pageMemo } from "./internal";
import { adminIsOpen, markAdminSeen } from "./presence";
import type { KeyStore } from "../keys";

export type AppEnv = { Bindings: Env };

export interface AdminDeps {
  auth: (env: Env) => Auth;
  access: (env: Env) => AccessStore;
  keys?: (env: Env) => KeyStore;
  mfa: (env: Env) => MfaStore;
  sql: (env: Env) => Sql;
  fetch: typeof fetch;
  onPermissionDenied?: (env: Env, resource: string) => void;
}

export const ADMIN_RATE_LIMIT = 30;

/** Changes that decide who can get in, or take data out, ask for proof first. */
const NEEDS_PROOF = new Set([
  "accounts.users.roles",
  "accounts.users.mfa_reset",
  "accounts.users.view_as",
  "accounts.users.export",
  "accounts.roles.manage",
  "accounts.audit.export",
  "accounts.email_log.export",
  "accounts.orgs.support",
  "accounts.clients.manage",
  "api_keys.manage",
]);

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

export type AdminSession = { id: string; createdAt: Date | string };

export async function sessionUser(
  auth: Auth,
  headers: Headers,
): Promise<(SessionUser & { session: AdminSession }) | null> {
  const found = await auth.api.getSession({ headers, query: { disableCookieCache: true } });
  return found ? { ...(found.user as SessionUser), session: found.session } : null;
}

export const publicInvite = (i: Awaited<ReturnType<AccessStore["listInvites"]>>[number]) => ({
  id: i.id,
  email: i.email,
  name: i.name,
  jobTitle: i.jobTitle,
  employeeType: i.employeeType,
  roleIds: i.roleIds ?? [],
  organisationId: i.organisationId,
  orgRole: i.orgRole,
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
  user: SessionUser & { session: AdminSession };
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
    organisation?: { id: string; name: string } | null,
    extra?: { message?: string | null; validDays?: number | null },
  ) => Promise<void>;
  publicInvite: typeof publicInvite;
  publicEmail: typeof publicEmail;
};

export function createAdminContext(deps: AdminDeps): AdminRouteCtx {
  type C = Context<AppEnv>;

  /** Who is asking, and whether they may be in the console at all. */
  async function identify(c: C): Promise<GuardResult> {
    const auth = deps.auth(c.env);
    const user = await sessionUser(auth, c.req.raw.headers);
    if (!user) return { error: c.json({ error: "UNAUTHENTICATED" }, 401) };
    const access = deps.access(c.env);
    const ctx = await auth.$context;
    const [effective, factors] = await Promise.all([
      access.effectivePermissions(user.id, {
        email: user.email,
      }),
      factorsFor(ctx, user.id),
    ]);
    const mfaStatus = await resolveMfa(
      { ctx, mfa: deps.mfa(c.env) },
      user.id,
      effective,
      new Date(),
      factors,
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
    const open = canOpenAccountsAdmin(effective.permissions);
    if (!open) {
      deps.onPermissionDenied?.(c.env, "admin");
      return { error: c.json({ error: "FORBIDDEN" }, 403) };
    }
    const sql = deps.sql(c.env);
    if (!(await adminIsOpen(sql, user.session))) return { error: c.json(STEP_UP_REQUIRED, 403) };
    await markAdminSeen(sql, user.session.id);
    return { user, auth, access, effective };
  }

  async function guard(
    c: C,
    change: boolean,
    permission?: string | string[],
  ): Promise<GuardResult> {
    c.header("cache-control", "no-store");
    if (change && c.req.header("origin") !== new URL(c.env.ACCOUNTS_URL).origin) {
      return { error: c.json({ error: "FORBIDDEN_ORIGIN" }, 403) };
    }
    const memo = change ? undefined : pageMemo(c.req.raw);
    const who = (memo?.ok as GuardOk | undefined) ?? (await identify(c));
    if ("error" in who) return who;
    if (memo) memo.ok = who;
    const { user, access, effective } = who;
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
    if (
      change &&
      permission &&
      NEEDS_PROOF.has([permission].flat()[0]!) &&
      !(await isFresh(deps.sql(c.env), user.session))
    ) {
      return { error: c.json(STEP_UP_REQUIRED, 403) };
    }
    const batched = isBatched(c.req.raw);
    if (change && !batched && (await access.countRecentActions(user.id, 60)) >= ADMIN_RATE_LIMIT) {
      return {
        error: c.json({ error: "RATE_LIMITED", message: "Too many changes. Wait a minute." }, 429),
      };
    }
    return who;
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
      detail: isBatched(c.req.raw) ? { ...detail, bulk: true } : (detail ?? null),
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
    organisation?: { id: string; name: string } | null,
    extra: { message?: string | null; validDays?: number | null } = {},
  ) {
    const ttl = await resolveInviteTtlSeconds(access, extra.validDays);
    await sendAndLogMail(
      c.env,
      inviteMail(c.env, {
        to,
        name,
        inviter: user.name || user.email,
        url: inviteUrl(c.env, token),
        days: Math.round(ttl / 86400),
        organisation,
        message: extra.message,
      }),
      deps.fetch,
      access,
      { inviteId, via: "admin" },
    );
  }

  return { deps, guard, log, body, send, publicInvite, publicEmail };
}

export type AdminApp = Hono<AppEnv>;

/** Everyone, for stores that cannot search the directory themselves (the in-memory one). */
export async function everyUser(auth: Auth, sort: "newest" | "name" = "newest") {
  const { internalAdapter } = await auth.$context;
  const by = sort === "name" ? "name" : "createdAt";
  return internalAdapter.listUsers(10_000, 0, {
    field: by,
    direction: sort === "name" ? "asc" : "desc",
  });
}
