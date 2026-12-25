/**
 * Organisations beside the staff access ladder.
 * Employees stay on Owner → Viewer. External people receive tenant keys only,
 * and only for tools entitled to the organisation they belong to.
 */

import { t } from "../i18n";
import type { Rules } from "./security";
import {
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
  /** Days it keeps working after the end date. */
  graceDays?: number;
  /** Only admins and chosen groups or people may open it. */
  restricted?: boolean;
  /** A subscription decides it, so it cannot be changed by hand. */
  billed?: boolean;
};

/** When a tool really stops: its end date plus any grace. */
export const lastDay = (e: Pick<OrgEntitlement, "endsAt" | "graceDays">): Date | null =>
  e.endsAt && new Date(e.endsAt.getTime() + (e.graceDays ?? 0) * 86_400_000);

export type OrgMember = {
  userId: string;
  email: string | null;
  name?: string | null;
  role: OrgRole;
  createdAt: Date;
};

export type OrgDomain = {
  domain: string;
  verifiedAt: Date | null;
  /** What to publish in DNS to prove it. */
  token?: string;
  verifiedBy?: "dns" | "staff" | null;
  checkedAt?: Date | null;
};

export type OrgDetail = OrgSummary & {
  domains: OrgDomain[];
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
  /** Sign-in rules from every organisation the person is in. Absent for LifeSmart staff. */
  rules?: Rules;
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
  graceDays?: number | string | null;
};

export type ParsedEntitlement = {
  toolId: string;
  status: EntitlementStatus;
  seats: number | null;
  startsAt: Date | null;
  endsAt: Date | null;
  graceDays: number;
};

export const NO_VERIFIED_DOMAIN =
  "Prove you own one of your email domains first. Until then, people join by invitation.";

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
    throw new OrgRuleError("INVALID_DATE", t`Enter a valid ${label}.`);
  return date;
}

export function parseEntitlement(input: EntitlementInput): ParsedEntitlement {
  const toolId = String(input.toolId ?? "").trim();
  if (!isTenantToolId(toolId)) {
    throw new OrgRuleError("INVALID_TOOL", t("Choose a tool from the organisation catalogue."));
  }
  const status = String(input.status ?? "active").trim() || "active";
  if (!(ENTITLEMENT_STATUSES as readonly string[]).includes(status)) {
    throw new OrgRuleError("INVALID_STATUS", t("Tool status must be active, trial or paused."));
  }
  let seats: number | null = null;
  if (input.seats != null && input.seats !== "") {
    const parsed = typeof input.seats === "number" ? input.seats : Number(input.seats);
    if (!Number.isInteger(parsed) || parsed < 0 || parsed > 100000) {
      throw new OrgRuleError(
        "INVALID_SEATS",
        t("Seats must be a whole number, or left empty for no cap."),
      );
    }
    seats = parsed;
  }
  const startsAt = parseWhen(input.startsAt, t("start date"));
  const endsAt = parseWhen(input.endsAt, t("end date"));
  if (startsAt && endsAt && endsAt.getTime() <= startsAt.getTime()) {
    throw new OrgRuleError("INVALID_DATE", t("The end date must be after the start date."));
  }
  const graceDays = Number(input.graceDays || 0);
  if (!Number.isInteger(graceDays) || graceDays < 0 || graceDays > 90) {
    throw new OrgRuleError("INVALID_GRACE", t("Grace is a whole number of days, up to 90."));
  }
  return { toolId, status: status as EntitlementStatus, seats, startsAt, endsAt, graceDays };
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

/**
 * Marks an account as a customer's. Every new account starts as "employee", so anything that makes
 * one for an organisation has to call this. Check `STAFF_SQL` first for an account that exists.
 */
export async function makeExternal(orgs: OrgApi, userId: string): Promise<void> {
  if ((await orgs.getPrincipal(userId)) === "external") return;
  await orgs.setPrincipal(userId, "external");
  const internal = await orgs.get(LIFESMART_ORG_ID);
  if (internal?.members.some((member) => member.userId === userId)) {
    await orgs.removeMember(LIFESMART_ORG_ID, userId);
  }
}

/** Whether the "user" row `u` works for LifeSmart: a staff account that has been given something. */
export const STAFF_SQL = `(u.principal = 'employee' AND (coalesce(u.role, '') = 'admin'
  OR EXISTS (SELECT 1 FROM user_role r WHERE r.user_id = u.id)))`;

/**
 * Joins the organisation that owns this email's domain, if it lets people in that way. Returns true
 * when it did (the caller clears staff roles). Typing an address proves nothing, so until it is
 * confirmed the account belongs to no organisation. This runs again once it is.
 */
export async function provisionDomainOrganisation(
  orgs: OrgApi,
  userId: string,
  email: string,
  hasAccessLevel: boolean,
  confirmed: boolean,
): Promise<boolean> {
  const external = (await orgs.getPrincipal(userId)) === "external";
  if (external && (await orgs.resolve(userId)).memberships.length) return false;
  if (hasAccessLevel || matchesDomainDefault(email)) return false;
  const org = await customerDomainOrg(orgs, email);
  if (!org) return false;
  await makeExternal(orgs, userId);
  if (!confirmed) return true;
  try {
    await orgs.addMember(org.id, userId, "member", null);
  } catch (error) {
    // No seats left. The account still works, and an admin can add them once there is room.
    if (isOrgRuleError(error) && error.code === "SEAT_LIMIT") return true;
    throw error;
  }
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
    throw new OrgRuleError(
      "INVALID_KIND",
      t("Choose school, trust, business, charity or partner."),
    );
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
  /** Adds it unproven. Nobody joins through it until verifyDomain. */
  addDomain(organisationId: string, domain: string): Promise<void>;
  verifyDomain(organisationId: string, domain: string, by: "dns" | "staff"): Promise<void>;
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
