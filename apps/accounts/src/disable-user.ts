/**
 * Disable / re-enable account helpers.
 *
 * Builds on Better Auth's banned flag (admin plugin). Sessions are revoked by
 * banUser; this module also revokes OIDC tokens (including offline_access
 * refresh tokens that survive session delete) and any API keys the person created.
 */
import type { Auth } from "./auth";
import { normalizeEmail } from "./access";
import { neonKeyStore, revokeApiKey, type KeyStore } from "./keys";
import type { AccessStore } from "./access";
import { isAlwaysOwnerEmail, isProtectedAdminEmail } from "./rbac";
import { cutStagingAccess } from "./cloudflare-access";
import { endUserSessions } from "./sessions";
import { log } from "./observability";
import type { Env } from "./env";

export const DEFAULT_DISABLE_REASON = "Disabled by LifeSmart staff";
export const USERS_DISABLE_PERMISSION = "accounts.users.disable";

type AdapterRow = {
  id: string;
  revoked?: Date | string | null;
};

type AuthAdapter = {
  findMany: (opts: {
    model: string;
    where: { field: string; value: string }[];
  }) => Promise<AdapterRow[]>;
  update: (opts: {
    model: string;
    where: { field: string; value: string }[];
    update: Record<string, unknown>;
  }) => Promise<unknown>;
};

/** Mark every OIDC access + refresh token for this user as revoked. */
export async function revokeOidcTokensForUser(
  auth: Auth,
  userId: string,
): Promise<{ access: number; refresh: number }> {
  const ctx = await auth.$context;
  const adapter = ctx.adapter as AuthAdapter;
  const now = new Date();
  let access = 0;
  let refresh = 0;

  const accessRows = await adapter
    .findMany({
      model: "oauthAccessToken",
      where: [{ field: "userId", value: userId }],
    })
    .catch(() => [] as AdapterRow[]);
  for (const row of accessRows) {
    if (row.revoked) continue;
    await adapter.update({
      model: "oauthAccessToken",
      where: [{ field: "id", value: row.id }],
      update: { revoked: now },
    });
    access += 1;
  }

  const refreshRows = await adapter
    .findMany({
      model: "oauthRefreshToken",
      where: [{ field: "userId", value: userId }],
    })
    .catch(() => [] as AdapterRow[]);
  for (const row of refreshRows) {
    if (row.revoked) continue;
    await adapter.update({
      model: "oauthRefreshToken",
      where: [{ field: "id", value: row.id }],
      update: { revoked: now },
    });
    refresh += 1;
  }

  return { access, refresh };
}

/**
 * Revoke active API keys created by this person (created_by is their email).
 * Service keys have owners only in that sense - no-op when none match.
 */
export async function revokeApiKeysCreatedBy(
  store: KeyStore,
  ownerEmail: string,
  actor: string | null,
): Promise<string[]> {
  const email = normalizeEmail(ownerEmail);
  if (!email) return [];
  const rows = await store.list();
  const revoked: string[] = [];
  for (const row of rows) {
    if (row.revokedAt) continue;
    if (!row.createdBy || normalizeEmail(row.createdBy) !== email) continue;
    const out = await revokeApiKey(store, { id: row.id, actor });
    if (out) revoked.push(out.id);
  }
  return revoked;
}

export function resolveDisableReason(reason: string | null | undefined): string {
  const t = (reason ?? "").trim();
  return t ? t.slice(0, 200) : DEFAULT_DISABLE_REASON;
}

export interface CloseTarget {
  id: string;
  email: string;
  role?: string | null;
}

/** Why this account must stay open, or null when it can be disabled. */
export async function whyNotDisable(access: AccessStore, target: CloseTarget) {
  if (isProtectedAdminEmail(target.email) || isAlwaysOwnerEmail(target.email)) {
    return { error: "PROTECTED", message: "This account can't be disabled." };
  }
  const effective = await access.effectivePermissions(target.id, {
    email: target.email,
  });
  const owner = effective.owner || effective.roleIds.includes("owner");
  if (owner && (await access.countOwners()) <= 1) {
    return {
      error: "LAST_OWNER",
      message: "The last owner can't be removed. Make someone else an owner first.",
    };
  }
  if ((owner || effective.roleIds.includes("admin")) && (await access.countAdmins()) <= 1) {
    return {
      error: "LAST_ADMIN",
      message: "The last admin can't be removed. Make someone else an admin first.",
    };
  }
  return null;
}

/**
 * Closes every way in: sign-in, live sessions, tokens other apps hold (refresh tokens outlive a
 * session), API keys they made, and staging. The caller checks `whyNotDisable` and audits.
 */
export async function closeAccount(
  deps: { auth: Auth; env: Env; keys?: (env: Env) => KeyStore; fetch: typeof fetch },
  target: CloseTarget,
  reason: string,
  actorEmail: string | null,
) {
  const ctx = await deps.auth.$context;
  await ctx.internalAdapter.updateUser(target.id, {
    banned: true,
    banReason: reason,
    banExpires: null,
    updatedAt: new Date(),
  });
  await endUserSessions(deps.auth, target.id);
  const oidc = await revokeOidcTokensForUser(deps.auth, target.id);
  const apiKeysRevoked = await revokeApiKeysCreatedBy(
    (deps.keys ?? neonKeyStore)(deps.env),
    target.email,
    actorEmail,
  );
  const cloudflareAccess = await cutStagingAccess(deps.env, target.email, deps.fetch);
  if (!cloudflareAccess.skipped && cloudflareAccess.error) {
    log("error", "cloudflare_access.cut_failed", {
      userId: target.id,
      error: cloudflareAccess.error,
    });
  }
  return { oidc, apiKeysRevoked, cloudflareAccess };
}
