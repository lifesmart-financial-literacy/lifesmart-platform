/**
 * Organisations beside the staff access ladder.
 * Employees stay on Owner → Viewer. External people receive tenant keys only,
 * and only for tools entitled to the organisation they belong to.
 */

import {
  evaluateTenantAccess,
  isEntitlementActive,
  isTenantToolId,
  matchesDomainDefault,
  tenantTool,
  type EntitlementStatus,
  type OrgMemberRole,
} from "../../../../packages/permissions/src/index";

export const LIFESMART_ORG_ID = "org_lifesmart";
export const LIFESMART_ORG_SLUG = "lifesmart";

export const ORG_KINDS = ["internal", "school", "trust", "business", "charity", "partner"] as const;
export type OrgKind = (typeof ORG_KINDS)[number];
export const CUSTOMER_ORG_KINDS = ["school", "trust", "business", "charity", "partner"] as const;

export const ORG_ROLES = ["owner", "admin", "member"] as const;
export type OrgRole = OrgMemberRole;

export const SIGNUP_POLICIES = ["invite", "domain"] as const;
export type SignupPolicy = (typeof SIGNUP_POLICIES)[number];

export const ENTITLEMENT_STATUSES = ["active", "trial", "paused"] as const;

export class OrgRuleError extends Error {
  readonly code: string;
  constructor(code: string, message: string) {
    super(message);
    this.name = "OrgRuleError";
    this.code = code;
  }
}

export function isOrgRuleError(value: unknown): value is OrgRuleError {
  return value instanceof OrgRuleError;
}

export type Row = Record<string, unknown>;
export type SqlQuery = (sql: string, params?: unknown[]) => Promise<Row[]>;

export type OrgSummary = {
  id: string;
  slug: string;
  name: string;
  kind: OrgKind;
  status: "active" | "suspended";
  parentId: string | null;
  signupPolicy: SignupPolicy;
  country: string | null;
  notes: string | null;
  memberCount: number;
  domainCount: number;
  createdAt: Date;
};

export type OrgEntitlement = {
  toolId: string;
  status: EntitlementStatus;
  seats: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
};

export type OrgMember = {
  userId: string;
  email: string | null;
  role: OrgRole;
  createdAt: Date;
};

export type OrgDetail = OrgSummary & {
  domains: { domain: string; verifiedAt: Date | null }[];
  entitlements: OrgEntitlement[];
  members: OrgMember[];
  children: {
    id: string;
    name: string;
    slug: string;
    kind: OrgKind;
    status: "active" | "suspended";
  }[];
  pendingInvites: number;
  invites: { id: string; email: string; name: string | null; role: OrgRole; expiresAt: Date }[];
};

export type OrgClaim = {
  id: string;
  slug: string;
  name: string;
  kind: OrgKind;
  role: OrgRole | null;
  support: boolean;
  entitlements: string[];
};

export type OrgMembershipClaim = {
  id: string;
  slug: string;
  name: string;
  role: OrgRole;
};

export type OrgResolution = {
  principal: "employee" | "external";
  permissions: string[];
  entitlements: string[];
  org: OrgClaim | null;
  memberships: OrgMembershipClaim[];
  organisationName: string | null;
};

export type CreateOrgInput = {
  name: string;
  kind: string;
  slug?: string | null;
  parentId?: string | null;
  signupPolicy?: string | null;
  country?: string | null;
  notes?: string | null;
  domains?: string[];
  entitlements?: EntitlementInput[];
};

export type UpdateOrgInput = {
  name?: string;
  kind?: string;
  parentId?: string | null;
  signupPolicy?: string;
  country?: string | null;
  notes?: string | null;
};

export type EntitlementInput = {
  toolId: string;
  status?: string | null;
  seats?: number | string | null;
  startsAt?: string | Date | null;
  endsAt?: string | Date | null;
};

export type ParsedEntitlement = {
  toolId: string;
  status: EntitlementStatus;
  seats: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
};

const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

/** Same shape as access.normalizeDomain. Kept here so this module does not import access.ts. */
export function normalizeOrgDomain(domain: string): string | null {
  const value = domain.trim().toLowerCase().replace(/^@/, "");
  return DOMAIN_RE.test(value) ? value : null;
}

export function slugifyOrgName(name: string): string {
  const slug = name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
  return slug || "organisation";
}

export function isOrgKind(value: string): value is OrgKind {
  return (ORG_KINDS as readonly string[]).includes(value);
}

export function isCustomerOrgKind(value: string): boolean {
  return (CUSTOMER_ORG_KINDS as readonly string[]).includes(value);
}

export function isOrgRole(value: string): value is OrgRole {
  return (ORG_ROLES as readonly string[]).includes(value);
}

export function isSignupPolicy(value: string): value is SignupPolicy {
  return (SIGNUP_POLICIES as readonly string[]).includes(value);
}

export function asDate(value: unknown): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value as string);
  return Number.isNaN(date.getTime()) ? null : date;
}

export function parseOptionalText(value: unknown, max: number): string | null {
  if (value == null) return null;
  const text = String(value).trim();
  return text ? text.slice(0, max) : null;
}

function parseWhen(value: unknown, label: string): Date | null {
  if (value == null || value === "") return null;
  const date = value instanceof Date ? value : new Date(String(value));
  if (Number.isNaN(date.getTime()))
    throw new OrgRuleError("INVALID_DATE", `Enter a valid ${label}.`);
  return date;
}

export function parseEntitlement(input: EntitlementInput): ParsedEntitlement {
  const toolId = String(input.toolId ?? "").trim();
  if (!isTenantToolId(toolId)) {
    throw new OrgRuleError("INVALID_TOOL", "Choose a tool from the organisation catalogue.");
  }
  const status = String(input.status ?? "active").trim() || "active";
  if (!(ENTITLEMENT_STATUSES as readonly string[]).includes(status)) {
    throw new OrgRuleError("INVALID_STATUS", "Tool status must be active, trial or paused.");
  }
  let seats: number | null = null;
  if (input.seats != null && input.seats !== "") {
    const parsed = typeof input.seats === "number" ? input.seats : Number(input.seats);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100000) {
      throw new OrgRuleError(
        "INVALID_SEATS",
        "Seats must be a whole number, or left empty for no cap.",
      );
    }
    seats = parsed;
  }
  const startsAt = parseWhen(input.startsAt, "start date");
  const endsAt = parseWhen(input.endsAt, "end date");
  if (startsAt && endsAt && endsAt.getTime() <= startsAt.getTime()) {
    throw new OrgRuleError("INVALID_DATE", "The end date must be after the start date.");
  }
  return { toolId, status: status as EntitlementStatus, seats, startsAt, endsAt };
}

export function employeeMembershipRole(roleIds: readonly string[]): OrgRole {
  if (roleIds.includes("owner")) return "owner";
  if (roleIds.includes("admin")) return "admin";
  return "member";
}

export function emptyResolution(principal: "employee" | "external"): OrgResolution {
  return {
    principal,
    permissions: [],
    entitlements: [],
    org: null,
    memberships: [],
    organisationName: null,
  };
}

export async function applyAcceptedOrgInvites(
  orgs: OrgApi,
  userId: string,
  email: string,
  accepted: { organisationId: string | null; orgRole: string | null; principal: string }[],
  hasAccessLevel: boolean,
): Promise<void> {
  const wanted = accepted.filter(
    (invite) => invite.principal === "external" && invite.organisationId,
  );
  if (!wanted.length) return;
  const principal = await orgs.getPrincipal(userId);
  if (principal !== "external" && (hasAccessLevel || matchesDomainDefault(email))) return;
  if (principal !== "external") await orgs.setPrincipal(userId, "external");
  let lastOrg = "";
  for (const invite of wanted) {
    const role = isOrgRole(invite.orgRole ?? "") ? (invite.orgRole as OrgRole) : "member";
    await orgs.addMember(invite.organisationId!, userId, role, null, { skipSeat: true });
    lastOrg = invite.organisationId!;
  }
  if (lastOrg) await orgs.setActive(userId, lastOrg, null);
}

/** Returns true when a domain policy created an external membership (caller clears staff roles). */
export async function provisionDomainOrganisation(
  orgs: OrgApi,
  userId: string,
  email: string,
  hasAccessLevel: boolean,
): Promise<boolean> {
  if ((await orgs.getPrincipal(userId)) === "external") return false;
  if (hasAccessLevel || matchesDomainDefault(email)) return false;
  const org = await customerDomainOrg(orgs, email);
  if (!org) return false;
  await orgs.setPrincipal(userId, "external");
  const internal = await orgs.get(LIFESMART_ORG_ID);
  if (internal?.members.some((member) => member.userId === userId)) {
    await orgs.removeMember(LIFESMART_ORG_ID, userId);
  }
  await orgs.addMember(org.id, userId, "member", null);
  await orgs.setActive(userId, org.id, null);
  return true;
}

/** True when this email should become an external member, not a LifeSmart employee. */
export async function joinsCustomerByDomain(orgs: OrgApi, email: string): Promise<boolean> {
  if (matchesDomainDefault(email)) return false;
  return (await customerDomainOrg(orgs, email)) != null;
}

async function customerDomainOrg(orgs: OrgApi, email: string) {
  const domain = email.trim().toLowerCase().split("@")[1] ?? "";
  const org = await orgs.findSignupDomain(domain);
  if (!org || org.signupPolicy !== "domain" || org.status !== "active") return null;
  return org;
}

export type MembershipRow = {
  id: string;
  slug: string;
  name: string;
  kind: OrgKind;
  status: "active" | "suspended";
  role: OrgRole;
};

export type StoreHooks = {
  pendingInvites(
    organisationId: string,
  ): { id: string; email: string; name: string | null; role: OrgRole; expiresAt: Date }[];
  userEmail(userId: string): string | null;
};

export type MemOrg = {
  id: string;
  slug: string;
  name: string;
  kind: OrgKind;
  status: "active" | "suspended";
  parentId: string | null;
  signupPolicy: SignupPolicy;
  country: string | null;
  notes: string | null;
  createdAt: Date;
  updatedAt: Date;
  domains: { domain: string; verifiedAt: Date | null }[];
  members: { userId: string; role: OrgRole; createdBy: string | null; createdAt: Date }[];
  entitlements: ParsedEntitlement[];
};

export type MemSupport = {
  id: string;
  organisationId: string;
  userId: string;
  reason: string | null;
  expiresAt: Date;
  closedAt: Date | null;
  createdAt: Date;
};

export function toolLabel(toolId: string): string {
  return tenantTool(toolId)?.name ?? toolId;
}

export function assertCustomerKind(kind: string): OrgKind {
  if (!isCustomerOrgKind(kind)) {
    throw new OrgRuleError("INVALID_KIND", "Choose school, trust, business, charity or partner.");
  }
  return kind as OrgKind;
}

export interface OrgApi {
  getPrincipal(userId: string): Promise<"employee" | "external">;
  setPrincipal(userId: string, principal: "employee" | "external"): Promise<void>;
  ensureEmployeeMembership(userId: string, roleIds: readonly string[]): Promise<void>;
  findSignupDomain(domain: string): Promise<OrgSummary | null>;
  domainOwners(): Promise<Map<string, string>>;
  assertCapacity(organisationId: string): Promise<void>;
  list(q?: string): Promise<OrgSummary[]>;
  get(id: string): Promise<OrgDetail | null>;
  create(input: CreateOrgInput): Promise<OrgDetail>;
  update(id: string, patch: UpdateOrgInput): Promise<OrgDetail>;
  setStatus(id: string, status: "active" | "suspended"): Promise<OrgDetail>;
  addDomain(organisationId: string, domain: string): Promise<void>;
  removeDomain(organisationId: string, domain: string): Promise<boolean>;
  upsertEntitlement(organisationId: string, input: EntitlementInput): Promise<void>;
  removeEntitlement(organisationId: string, toolId: string): Promise<boolean>;
  listMembers(organisationId: string): Promise<OrgMember[]>;
  addMember(
    organisationId: string,
    userId: string,
    role: OrgRole,
    createdBy: string | null,
    opts?: { skipSeat?: boolean },
  ): Promise<void>;
  setMemberRole(organisationId: string, userId: string, role: OrgRole): Promise<void>;
  removeMember(organisationId: string, userId: string): Promise<boolean>;
  openSupport(input: {
    organisationId: string;
    userId: string;
    reason: string | null;
    sessionId?: string | null;
    hours?: number;
  }): Promise<{ id: string; expiresAt: Date }>;
  closeSupport(userId: string, sessionId?: string | null): Promise<boolean>;
  setActive(userId: string, organisationId: string, sessionId: string | null): Promise<void>;
  resolve(userId: string): Promise<OrgResolution>;
}

export function summaryFrom(org: MemOrg): OrgSummary {
  return {
    id: org.id,
    slug: org.slug,
    name: org.name,
    kind: org.kind,
    status: org.status,
    parentId: org.parentId,
    signupPolicy: org.signupPolicy,
    country: org.country,
    notes: org.notes,
    memberCount: org.members.length,
    domainCount: org.domains.length,
    createdAt: org.createdAt,
  };
}

