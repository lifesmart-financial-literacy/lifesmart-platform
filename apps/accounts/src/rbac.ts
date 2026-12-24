import type { Answer } from "./contracts";
import type { Rules } from "./orgs/security";
import {
  ACCESS_LEVELS,
  ACCESS_LEVEL_IDS,
  ALWAYS_OWNER_MESSAGE,
  LAST_ADMIN_MESSAGE,
  LAST_OWNER_MESSAGE,
  OWNER_ONLY_ASSIGN_MESSAGE,
  PERMISSION_KEYS,
  SYSTEM_ROLES,
  SYSTEM_ROLE_IDS,
  WILDCARD_PERMISSION,
  canAssignAccessLevel,
  canOpenAccountsAdmin,
  evaluateEffectivePermissions,
  hasKey,
  isAccessLevelId,
  isAlwaysOwnerEmail,
  isPermissionKey,
  isProtectedAdminEmail,
  primaryAccessLevel,
  type AccessLevelId,
  type PermissionEffect,
  type PermissionOverride,
} from "../../../packages/permissions/src/index";
import type { OrgClaim, OrgMembershipClaim, OrgResolution } from "./orgs";

export type RoleRecord = {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
  createdAt: Date;
  updatedAt: Date;
};

export type RbacError = { error: string };

export function isRbacError(value: unknown): value is RbacError {
  return Boolean(
    value &&
    typeof value === "object" &&
    "error" in value &&
    typeof (value as RbacError).error === "string",
  );
}

export type EffectivePermissions = {
  roleIds: string[];
  roles: { id: string; name: string }[];
  overrides: PermissionOverride[];
  permissions: string[];
  /** Permissions claim payload (may include `*` for owners). */
  permissionsClaim: string[];
  legacyAdmin: boolean;
  protectedAdmin: boolean;
  alwaysOwner: boolean;
  accessLevel: AccessLevelId | null;
  owner: boolean;
  principal: "employee" | "external";
  org: OrgClaim | null;
  entitlements: string[];
  memberships: OrgMembershipClaim[];
  /** Active organisation name for the profile claim. Null keeps the legacy text label. */
  organisationName: string | null;
  /** Sign-in rules from the person's organisations. Absent for LifeSmart staff. */
  rules?: Rules;
};

/** External accounts never receive the staff ladder, including Owner `*`. */
export function externalEffective(resolution: OrgResolution): EffectivePermissions {
  return {
    roleIds: [],
    roles: [],
    overrides: [],
    permissions: resolution.permissions,
    permissionsClaim: resolution.permissions,
    legacyAdmin: false,
    protectedAdmin: false,
    alwaysOwner: false,
    accessLevel: null,
    owner: false,
    principal: "external",
    org: resolution.org,
    entitlements: resolution.entitlements,
    memberships: resolution.memberships,
    organisationName: resolution.organisationName,
    rules: resolution.rules,
  };
}

/** Staff permissions stay as they are. A support session adds an org object only. */
export function employeeIdentity(
  resolution: OrgResolution,
): Pick<
  EffectivePermissions,
  "principal" | "org" | "entitlements" | "memberships" | "organisationName"
> {
  const support = Boolean(resolution.org?.support);
  return {
    principal: "employee",
    org: support ? resolution.org : null,
    entitlements: support ? resolution.entitlements : [],
    memberships: [],
    organisationName: support ? resolution.organisationName : null,
  };
}

export async function ensureSystemRoles(
  upsert: (role: {
    id: string;
    name: string;
    description: string;
    permissions: string[];
    isSystem: true;
  }) => Promise<"created" | "exists">,
  syncFullPermissions: (roleId: AccessLevelId, keys: string[]) => Promise<void>,
): Promise<void> {
  for (const id of SYSTEM_ROLE_IDS) {
    const def = SYSTEM_ROLES[id];
    const result = await upsert({
      id: def.id,
      name: def.name,
      description: def.description,
      permissions: def.permissions,
      isSystem: true,
    });
    if (result === "exists" || result === "created") {
      const keys = id === "admin" || id === "owner" ? PERMISSION_KEYS : def.permissions;
      await syncFullPermissions(id, keys);
    }
  }
}

export function parseRoleName(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const name = value.trim().replace(/\s+/g, " ");
  if (name.length < 1 || name.length > 60) return null;
  return name;
}

export function parsePermissionList(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    if (!isPermissionKey(item)) return null;
    if (!out.includes(item)) out.push(item);
  }
  return out;
}

export function parseEffect(value: unknown): PermissionEffect | null {
  return value === "grant" || value === "deny" ? value : null;
}

export function parseReason(value: unknown): string | null {
  if (value == null || value === "") return null;
  if (typeof value !== "string") return null;
  const t = value.trim();
  return t.length ? t.slice(0, 200) : null;
}

export function parseRoleIds(value: unknown): string[] | null {
  if (!Array.isArray(value)) return null;
  const out: string[] = [];
  for (const item of value) {
    if (typeof item !== "string" || !item.trim()) return null;
    const id = item.trim();
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

export function parseAccessLevel(value: unknown): AccessLevelId | null {
  if (typeof value !== "string") return null;
  const id = value.trim().toLowerCase();
  return isAccessLevelId(id) ? id : null;
}

/** CLI / forms accept "Admin, intern" or ["leadership"]. */
export function parseRoleTokens(value: unknown): string[] {
  if (value == null || value === "") return [];
  const parts = Array.isArray(value) ? value.map((v) => String(v)) : String(value).split(/[,+\s]+/);
  return parts.map((s) => s.trim()).filter(Boolean);
}

export function resolveRoleTokens(
  tokens: string[],
  roles: { id: string; name: string }[],
): { ids: string[]; unknown: string[] } {
  const ids: string[] = [];
  const unknown: string[] = [];
  for (const token of tokens) {
    const n = token.trim().toLowerCase();
    const match = roles.find((r) => r.id.toLowerCase() === n || r.name.toLowerCase() === n);
    if (!match) unknown.push(token);
    else if (!ids.includes(match.id)) ids.push(match.id);
  }
  return { ids, unknown };
}

/** True when the actor holds Owner (role, always-owner email, or wildcard claim). */
export function actorIsOwner(actor: {
  legacyAdmin?: boolean;
  roleIds?: string[];
  protectedAdmin?: boolean;
  alwaysOwner?: boolean;
  effective?: string[];
  accessLevel?: AccessLevelId | null;
}): boolean {
  return Boolean(
    actor.alwaysOwner ||
    actor.protectedAdmin ||
    actor.roleIds?.includes("owner") ||
    actor.accessLevel === "owner" ||
    actor.effective?.includes(WILDCARD_PERMISSION),
  );
}

/** Full Admin or Owner - may assign Admin (but only Owner may assign Owner). */
export function actorIsFullAdmin(actor: {
  legacyAdmin?: boolean;
  roleIds?: string[];
  protectedAdmin?: boolean;
  alwaysOwner?: boolean;
  effective?: string[];
  accessLevel?: AccessLevelId | null;
}): boolean {
  if (actorIsOwner(actor)) return true;
  return Boolean(
    actor.legacyAdmin ||
    actor.roleIds?.includes("admin") ||
    actor.accessLevel === "admin" ||
    (actor.effective &&
      hasKey(actor.effective, "accounts.roles.manage") &&
      actor.effective.filter((k) => k !== WILDCARD_PERMISSION).length >= PERMISSION_KEYS.length),
  );
}

export function actorAccessLevel(actor: {
  roleIds?: string[];
  legacyAdmin?: boolean;
  alwaysOwner?: boolean;
  protectedAdmin?: boolean;
  accessLevel?: AccessLevelId | null;
}): AccessLevelId | null {
  if (actor.alwaysOwner || actor.protectedAdmin) return "owner";
  if (actor.accessLevel) return actor.accessLevel;
  const fromRoles = primaryAccessLevel(actor.roleIds ?? []);
  if (fromRoles) return fromRoles;
  if (actor.legacyAdmin) return "admin";
  return null;
}

/**
 * Merge a chosen access level into role ids: replaces any previous access-level
 * role, keeps custom roles.
 */
export function withAccessLevel(roleIds: readonly string[], level: AccessLevelId): string[] {
  const custom = roleIds.filter((id) => !isAccessLevelId(id));
  return [level, ...custom];
}

export function guardRoleAssignment(opts: {
  email: string;
  nextRoleIds: string[];
  previousRoleIds: string[];
  adminCount: number;
  ownerCount: number;
  actorIsAdmin: boolean;
  actorIsOwner: boolean;
  actorLevel: AccessLevelId | null;
  alwaysOwnerEnv?: string | null;
}): RbacError | null {
  const nextLevel = primaryAccessLevel(opts.nextRoleIds);
  const prevLevel = primaryAccessLevel(opts.previousRoleIds);
  const hadOwner = opts.previousRoleIds.includes("owner") || prevLevel === "owner";
  const hasOwner = opts.nextRoleIds.includes("owner") || nextLevel === "owner";
  const hadAdmin =
    opts.previousRoleIds.includes("admin") ||
    opts.previousRoleIds.includes("owner") ||
    prevLevel === "admin" ||
    prevLevel === "owner";
  const hasAdmin =
    opts.nextRoleIds.includes("admin") ||
    opts.nextRoleIds.includes("owner") ||
    nextLevel === "admin" ||
    nextLevel === "owner";

  if (isAlwaysOwnerEmail(opts.email, opts.alwaysOwnerEnv)) {
    if (!hasOwner) return { error: ALWAYS_OWNER_MESSAGE };
  }

  if (hasOwner && !opts.actorIsOwner) {
    return { error: OWNER_ONLY_ASSIGN_MESSAGE };
  }
  if (hadOwner && !hasOwner) {
    if (!opts.actorIsOwner) return { error: OWNER_ONLY_ASSIGN_MESSAGE };
    if (opts.ownerCount <= 1) return { error: LAST_OWNER_MESSAGE };
  }

  if (nextLevel && !canAssignAccessLevel(opts.actorLevel, nextLevel)) {
    if (nextLevel === "owner") return { error: OWNER_ONLY_ASSIGN_MESSAGE };
    const actorName = opts.actorLevel ? ACCESS_LEVELS[opts.actorLevel].name : "your level";
    return { error: `You can only assign access levels below ${actorName}.` };
  }

  if (hadAdmin && !hasAdmin) {
    if (isAlwaysOwnerEmail(opts.email, opts.alwaysOwnerEnv)) return { error: ALWAYS_OWNER_MESSAGE };
    if (opts.adminCount <= 1) return { error: LAST_ADMIN_MESSAGE };
  }

  return null;
}

/** The part of a session answer that says who someone is and where they belong. */
type IdentityClaims = Pick<
  Answer<"session">,
  | "principal"
  | "access_level"
  | "org"
  | "org_id"
  | "org_slug"
  | "org_name"
  | "org_kind"
  | "org_role"
  | "entitlements"
  | "organisations"
>;

export function identityClaims(effective: EffectivePermissions): IdentityClaims {
  const claims: IdentityClaims = { principal: effective.principal };
  if (effective.principal === "external") {
    claims.access_level = null;
    claims.entitlements = effective.entitlements;
    if (effective.org) {
      claims.org_id = effective.org.id;
      claims.org_slug = effective.org.slug;
      claims.org_name = effective.org.name;
      claims.org_kind = effective.org.kind;
      claims.org_role = effective.org.role;
      claims.org = effective.org;
    }
    if (effective.memberships.length > 1) claims.organisations = effective.memberships;
    return claims;
  }
  if (effective.org?.support) {
    claims.org = effective.org;
    claims.entitlements = effective.entitlements;
  }
  return claims;
}

export {
  ACCESS_LEVELS,
  ACCESS_LEVEL_IDS,
  canOpenAccountsAdmin,
  evaluateEffectivePermissions,
  hasKey,
  isAccessLevelId,
  isAlwaysOwnerEmail,
  isProtectedAdminEmail,
  primaryAccessLevel,
  LAST_ADMIN_MESSAGE,
  LAST_OWNER_MESSAGE,
  ALWAYS_OWNER_MESSAGE,
  OWNER_ONLY_ASSIGN_MESSAGE,
  WILDCARD_PERMISSION,
};
