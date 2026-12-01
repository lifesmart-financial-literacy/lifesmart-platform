import {
  LAST_ADMIN_MESSAGE,
  PERMISSION_KEYS,
  PROTECTED_ADMIN_MESSAGE,
  SYSTEM_ROLES,
  SYSTEM_ROLE_IDS,
  canOpenAccountsAdmin,
  evaluateEffectivePermissions,
  isPermissionKey,
  isProtectedAdminEmail,
  isSystemRoleId,
  type PermissionEffect,
  type PermissionOverride,
} from "../../../packages/permissions/src/index";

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
  return Boolean(value && typeof value === "object" && "error" in value && typeof (value as RbacError).error === "string");
}

export type EffectivePermissions = {
  roleIds: string[];
  roles: { id: string; name: string }[];
  overrides: PermissionOverride[];
  permissions: string[];
  legacyAdmin: boolean;
  protectedAdmin: boolean;
};

export async function ensureSystemRoles(
  upsert: (role: { id: string; name: string; description: string; permissions: string[]; isSystem: true }) => Promise<"created" | "exists">,
  syncAdminPermissions: (keys: string[]) => Promise<void>,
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
    if (result === "exists" && id === "admin") await syncAdminPermissions(PERMISSION_KEYS);
    if (result === "created" && id === "admin") await syncAdminPermissions(PERMISSION_KEYS);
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

/** CLI / forms accept "Admin, intern" or ["leadership"]. */
export function parseRoleTokens(value: unknown): string[] {
  if (value == null || value === "") return [];
  const parts = Array.isArray(value)
    ? value.map((v) => String(v))
    : String(value).split(/[,+\s]+/);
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

export function actorIsFullAdmin(actor: { legacyAdmin?: boolean; roleIds?: string[]; protectedAdmin?: boolean; effective?: string[] }): boolean {
  return Boolean(
    actor.protectedAdmin ||
      actor.legacyAdmin ||
      actor.roleIds?.includes("admin") ||
      (actor.effective && actor.effective.length === PERMISSION_KEYS.length && actor.effective.includes("accounts.roles.manage")),
  );
}

export function guardRoleAssignment(opts: {
  email: string;
  nextRoleIds: string[];
  previousRoleIds: string[];
  adminCount: number;
  actorIsAdmin: boolean;
}): RbacError | null {
  const hadAdmin = opts.previousRoleIds.includes("admin");
  const hasAdmin = opts.nextRoleIds.includes("admin");
  if (hasAdmin && !opts.actorIsAdmin) {
    return { error: "Only an admin can assign the Admin role." };
  }
  if (hadAdmin && !hasAdmin) {
    if (isProtectedAdminEmail(opts.email)) return { error: PROTECTED_ADMIN_MESSAGE };
    if (opts.adminCount <= 1) return { error: LAST_ADMIN_MESSAGE };
  }
  return null;
}

export { canOpenAccountsAdmin, evaluateEffectivePermissions, isProtectedAdminEmail, LAST_ADMIN_MESSAGE, PROTECTED_ADMIN_MESSAGE };
