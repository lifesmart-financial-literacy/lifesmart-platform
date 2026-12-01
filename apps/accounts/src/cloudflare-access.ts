/**
 * Optional Cloudflare Access (Zero Trust) sync when disabling / re-enabling accounts.
 *
 * Staging sites allow @lifesmartfinance.com plus the Access group
 * `lifesmart-registered-staff` (see docs/zero-trust-access.md and
 * scripts/sync-access-group.mjs). Domain users are not in that group, so a
 * separate deny group + session revoke cuts their staging access.
 *
 * Skips cleanly when CF_ACCOUNT_ID or CF_API_TOKEN is unset.
 */
import { normalizeEmail } from "./access";
import type { Env } from "./env";

export const DEFAULT_STAFF_GROUP = "lifesmart-registered-staff";
export const DEFAULT_DENY_GROUP = "lifesmart-disabled-accounts";
export const LIFESMART_DOMAIN = "lifesmartfinance.com";

export type AccessGroupRule = Record<string, unknown> & {
  email?: { email?: string };
};

export type AccessGroup = {
  id: string;
  name: string;
  include?: AccessGroupRule[];
};

export type CloudflareAccessConfig = {
  accountId: string;
  apiToken: string;
  staffGroupName: string;
  denyGroupName: string;
  fetch: typeof fetch;
};

export type AccessCutResult =
  | { skipped: true; reason: "not_configured" }
  | {
      skipped: false;
      email: string;
      domainUser: boolean;
      removedFromStaffGroup: boolean;
      addedToDenyGroup: boolean;
      sessionsRevoked: boolean;
      error?: string;
    };

export type AccessRestoreResult =
  | { skipped: true; reason: "not_configured" }
  | {
      skipped: false;
      email: string;
      domainUser: boolean;
      removedFromDenyGroup: boolean;
      addedToStaffGroup: boolean;
      error?: string;
    };

export function cloudflareAccessConfig(
  env: Pick<
    Env,
    | "CF_ACCOUNT_ID"
    | "CF_API_TOKEN"
    | "CF_ACCESS_STAFF_GROUP"
    | "CF_ACCESS_DENY_GROUP"
  >,
  fetchImpl: typeof fetch = fetch,
): CloudflareAccessConfig | null {
  const accountId = env.CF_ACCOUNT_ID?.trim();
  const apiToken = env.CF_API_TOKEN?.trim();
  if (!accountId || !apiToken) return null;
  return {
    accountId,
    apiToken,
    staffGroupName: env.CF_ACCESS_STAFF_GROUP?.trim() || DEFAULT_STAFF_GROUP,
    denyGroupName: env.CF_ACCESS_DENY_GROUP?.trim() || DEFAULT_DENY_GROUP,
    fetch: fetchImpl,
  };
}

export function isLifesmartDomainEmail(email: string): boolean {
  return normalizeEmail(email).endsWith(`@${LIFESMART_DOMAIN}`);
}

/** Keep non-email rules; add or remove a single email include. */
export function patchEmailInInclude(
  include: AccessGroupRule[] | undefined,
  email: string,
  present: boolean,
): AccessGroupRule[] {
  const normalized = normalizeEmail(email);
  const kept = (include ?? []).filter((rule) => {
    const e = rule.email?.email;
    if (!e) return true;
    return normalizeEmail(e) !== normalized;
  });
  if (present) kept.push({ email: { email: normalized } });
  return kept;
}

export function includeHasEmail(
  include: AccessGroupRule[] | undefined,
  email: string,
): boolean {
  const normalized = normalizeEmail(email);
  return (include ?? []).some((r) => r.email?.email && normalizeEmail(r.email.email) === normalized);
}

type CfEnvelope<T> = { success: boolean; errors?: { message: string }[]; result: T };

async function cfApi<T>(
  cfg: CloudflareAccessConfig,
  method: string,
  path: string,
  body?: unknown,
): Promise<T> {
  const res = await cfg.fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${cfg.apiToken}`,
      "Content-Type": "application/json",
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const json = (await res.json()) as CfEnvelope<T>;
  if (!json.success) {
    const msg = json.errors?.map((e) => e.message).join("; ") || `HTTP ${res.status}`;
    throw new Error(`${method} ${path}: ${msg}`);
  }
  return json.result;
}

async function listGroups(cfg: CloudflareAccessConfig): Promise<AccessGroup[]> {
  const result = await cfApi<AccessGroup[] | { result?: AccessGroup[] }>(
    cfg,
    "GET",
    `/accounts/${cfg.accountId}/access/groups`,
  );
  return Array.isArray(result) ? result : ((result as { result?: AccessGroup[] }).result ?? []);
}

async function findGroup(
  cfg: CloudflareAccessConfig,
  name: string,
): Promise<AccessGroup | undefined> {
  const groups = await listGroups(cfg);
  return groups.find((g) => g.name === name);
}

async function putGroupEmails(
  cfg: CloudflareAccessConfig,
  name: string,
  include: AccessGroupRule[],
  existing?: AccessGroup,
): Promise<AccessGroup> {
  const body = { name, include };
  if (existing) {
    return cfApi<AccessGroup>(
      cfg,
      "PUT",
      `/accounts/${cfg.accountId}/access/groups/${existing.id}`,
      body,
    );
  }
  return cfApi<AccessGroup>(cfg, "POST", `/accounts/${cfg.accountId}/access/groups`, body);
}

async function revokeSessions(cfg: CloudflareAccessConfig, email: string): Promise<void> {
  await cfApi(cfg, "POST", `/accounts/${cfg.accountId}/access/organizations/revoke_user`, {
    email: normalizeEmail(email),
  });
}

/**
 * Cut staging Access for a disabled account.
 * - Always remove from the staff group (no-op if absent).
 * - Domain users: add to the deny group (blocks the domain allow rule path).
 * - Always revoke Access sessions when possible.
 */
export async function cutStagingAccess(
  env: Env,
  email: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AccessCutResult> {
  const cfg = cloudflareAccessConfig(env, fetchImpl);
  if (!cfg) return { skipped: true, reason: "not_configured" };
  const normalized = normalizeEmail(email);
  const domainUser = isLifesmartDomainEmail(normalized);
  const out: AccessCutResult = {
    skipped: false,
    email: normalized,
    domainUser,
    removedFromStaffGroup: false,
    addedToDenyGroup: false,
    sessionsRevoked: false,
  };
  try {
    const staff = await findGroup(cfg, cfg.staffGroupName);
    if (staff && includeHasEmail(staff.include, normalized)) {
      await putGroupEmails(
        cfg,
        cfg.staffGroupName,
        patchEmailInInclude(staff.include, normalized, false),
        staff,
      );
      out.removedFromStaffGroup = true;
    }

    if (domainUser) {
      const deny = await findGroup(cfg, cfg.denyGroupName);
      if (!includeHasEmail(deny?.include, normalized)) {
        await putGroupEmails(
          cfg,
          cfg.denyGroupName,
          patchEmailInInclude(deny?.include, normalized, true),
          deny,
        );
        out.addedToDenyGroup = true;
      }
    }

    await revokeSessions(cfg, normalized);
    out.sessionsRevoked = true;
  } catch (err) {
    out.error = err instanceof Error ? err.message : "cloudflare_access_failed";
  }
  return out;
}

/**
 * Reverse staging Access cuts on re-enable.
 * - Remove from deny group.
 * - Non-domain staff/admins: put back in the staff group when `restoreStaffGroup`.
 */
export async function restoreStagingAccess(
  env: Env,
  email: string,
  opts: { restoreStaffGroup?: boolean } = {},
  fetchImpl: typeof fetch = fetch,
): Promise<AccessRestoreResult> {
  const cfg = cloudflareAccessConfig(env, fetchImpl);
  if (!cfg) return { skipped: true, reason: "not_configured" };
  const normalized = normalizeEmail(email);
  const domainUser = isLifesmartDomainEmail(normalized);
  const out: AccessRestoreResult = {
    skipped: false,
    email: normalized,
    domainUser,
    removedFromDenyGroup: false,
    addedToStaffGroup: false,
  };
  try {
    const deny = await findGroup(cfg, cfg.denyGroupName);
    if (deny && includeHasEmail(deny.include, normalized)) {
      await putGroupEmails(
        cfg,
        cfg.denyGroupName,
        patchEmailInInclude(deny.include, normalized, false),
        deny,
      );
      out.removedFromDenyGroup = true;
    }

    if (!domainUser && opts.restoreStaffGroup) {
      const staff = await findGroup(cfg, cfg.staffGroupName);
      if (!includeHasEmail(staff?.include, normalized)) {
        await putGroupEmails(
          cfg,
          cfg.staffGroupName,
          patchEmailInInclude(staff?.include, normalized, true),
          staff,
        );
        out.addedToStaffGroup = true;
      }
    }
  } catch (err) {
    out.error = err instanceof Error ? err.message : "cloudflare_access_failed";
  }
  return out;
}

/** Eligible for lifesmart-registered-staff (mirrors scripts/sync-access-group.mjs). */
export function eligibleForStaffAccessGroup(user: {
  email: string;
  emailVerified?: boolean | null;
  role?: string | null;
  employeeType?: string | null;
}): boolean {
  if (!user.emailVerified) return false;
  if (isLifesmartDomainEmail(user.email)) return false;
  return user.role === "admin" || Boolean(user.employeeType);
}
