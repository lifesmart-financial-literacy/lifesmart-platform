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
} from "../../../packages/permissions/src/index";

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

type Row = Record<string, unknown>;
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

type ParsedEntitlement = {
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

function asDate(value: unknown): Date | null {
  if (!value) return null;
  const date = value instanceof Date ? value : new Date(value as string);
  return Number.isNaN(date.getTime()) ? null : date;
}

function parseOptionalText(value: unknown, max: number): string | null {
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

function employeeMembershipRole(roleIds: readonly string[]): OrgRole {
  if (roleIds.includes("owner")) return "owner";
  if (roleIds.includes("admin")) return "admin";
  return "member";
}

function emptyResolution(principal: "employee" | "external"): OrgResolution {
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

type MembershipRow = {
  id: string;
  slug: string;
  name: string;
  kind: OrgKind;
  status: "active" | "suspended";
  role: OrgRole;
};

type StoreHooks = {
  pendingInvites(
    organisationId: string,
  ): { id: string; email: string; name: string | null; role: OrgRole; expiresAt: Date }[];
  userEmail(userId: string): string | null;
};

type MemOrg = {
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

type MemSupport = {
  id: string;
  organisationId: string;
  userId: string;
  reason: string | null;
  expiresAt: Date;
  closedAt: Date | null;
  createdAt: Date;
};

function toolLabel(toolId: string): string {
  return tenantTool(toolId)?.name ?? toolId;
}

function assertCustomerKind(kind: string): OrgKind {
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

function summaryFrom(org: MemOrg): OrgSummary {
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

export function memoryOrgStore(hooks: StoreHooks): OrgApi {
  const orgs: MemOrg[] = [];
  const principals = new Map<string, "employee" | "external">();
  const context = new Map<
    string,
    { activeOrganisationId: string | null; supportSessionId: string | null }
  >();
  const supports: MemSupport[] = [];
  const sessions = new Map<
    string,
    { activeOrganisationId: string | null; supportSessionId: string | null }
  >();

  const byId = (id: string) => orgs.find((org) => org.id === id) ?? null;
  const bySlug = (slug: string) => orgs.find((org) => org.slug === slug) ?? null;
  const domainOwner = (domain: string) =>
    orgs.find((org) => org.domains.some((d) => d.domain === domain)) ?? null;

  function detail(org: MemOrg): OrgDetail {
    return {
      ...summaryFrom(org),
      domains: org.domains.map((d) => ({ ...d })),
      entitlements: org.entitlements.map((e) => ({ ...e })),
      members: org.members.map((m) => ({
        userId: m.userId,
        email: hooks.userEmail(m.userId),
        role: m.role,
        createdAt: m.createdAt,
      })),
      children: orgs
        .filter((child) => child.parentId === org.id)
        .map((child) => ({
          id: child.id,
          name: child.name,
          slug: child.slug,
          kind: child.kind,
          status: child.status,
        })),
      invites: hooks.pendingInvites(org.id),
      pendingInvites: hooks.pendingInvites(org.id).length,
    };
  }

  function requireOrg(id: string): MemOrg {
    const org = byId(id);
    if (!org) throw new OrgRuleError("NOT_FOUND", "Organisation not found.");
    return org;
  }

  function memberships(userId: string): MembershipRow[] {
    const rows: MembershipRow[] = [];
    for (const org of orgs) {
      const member = org.members.find((m) => m.userId === userId);
      if (!member) continue;
      rows.push({
        id: org.id,
        slug: org.slug,
        name: org.name,
        kind: org.kind,
        status: org.status,
        role: member.role,
      });
    }
    rows.sort((a, b) => a.name.localeCompare(b.name));
    return rows;
  }

  function assertCapacity(org: MemOrg) {
    if (org.kind === "internal") return;
    const used = org.members.length + hooks.pendingInvites(org.id).length;
    const now = new Date();
    for (const entitlement of org.entitlements) {
      if (!isEntitlementActive(entitlement, now) || entitlement.seats == null) continue;
      if (used >= entitlement.seats) {
        throw new OrgRuleError("SEAT_LIMIT", `No seats left for ${toolLabel(entitlement.toolId)}.`);
      }
    }
  }

  function parentCycle(orgId: string, parentId: string | null): boolean {
    let current = parentId;
    const seen = new Set<string>();
    while (current) {
      if (current === orgId || seen.has(current)) return true;
      seen.add(current);
      current = byId(current)?.parentId ?? null;
    }
    return false;
  }

  async function ensureLifesmart(): Promise<MemOrg> {
    const existing = bySlug(LIFESMART_ORG_SLUG);
    if (existing) return existing;
    const org: MemOrg = {
      id: LIFESMART_ORG_ID,
      slug: LIFESMART_ORG_SLUG,
      name: "LifeSmart",
      kind: "internal",
      status: "active",
      parentId: null,
      signupPolicy: "invite",
      country: null,
      notes: null,
      createdAt: new Date(),
      updatedAt: new Date(),
      domains: [],
      members: [],
      entitlements: [],
    };
    orgs.push(org);
    return org;
  }

  function writeContext(
    userId: string,
    activeOrganisationId: string | null,
    supportSessionId: string | null,
    sessionId?: string | null,
  ) {
    context.set(userId, { activeOrganisationId, supportSessionId });
    if (sessionId) sessions.set(sessionId, { activeOrganisationId, supportSessionId });
  }

  const api: OrgApi = {
    async getPrincipal(userId) {
      return principals.get(userId) ?? "employee";
    },
    async setPrincipal(userId, principal) {
      principals.set(userId, principal);
    },
    async ensureEmployeeMembership(userId, roleIds) {
      const org = await ensureLifesmart();
      if (org.members.some((m) => m.userId === userId)) return;
      org.members.push({
        userId,
        role: employeeMembershipRole(roleIds),
        createdBy: null,
        createdAt: new Date(),
      });
    },
    async findSignupDomain(domain) {
      const org = domainOwner(domain);
      return org ? summaryFrom(org) : null;
    },
    async domainOwners() {
      const map = new Map<string, string>();
      for (const org of orgs) for (const domain of org.domains) map.set(domain.domain, org.name);
      return map;
    },
    async assertCapacity(organisationId) {
      assertCapacity(requireOrg(organisationId));
    },
    async list(q) {
      const needle = (q ?? "").trim().toLowerCase();
      return orgs
        .filter((org) => {
          if (!needle) return true;
          return (
            org.name.toLowerCase().includes(needle) ||
            org.slug.includes(needle) ||
            org.domains.some((d) => d.domain.includes(needle))
          );
        })
        .map(summaryFrom)
        .sort((a, b) => a.name.localeCompare(b.name));
    },
    async get(id) {
      const org = byId(id);
      return org ? detail(org) : null;
    },
    async create(input) {
      const name = input.name.trim();
      if (!name || name.length > 160)
        throw new OrgRuleError("INVALID_NAME", "Enter the organisation name.");
      const kind = assertCustomerKind(String(input.kind ?? "").trim());
      const signupPolicy = String(input.signupPolicy ?? "invite").trim() || "invite";
      if (!isSignupPolicy(signupPolicy)) {
        throw new OrgRuleError("INVALID_POLICY", "Sign-up is either invite or domain.");
      }
      const parentId = input.parentId?.trim() || null;
      if (parentId && !byId(parentId)) {
        throw new OrgRuleError("INVALID_PARENT", "Choose a parent organisation that exists.");
      }
      const domains = (input.domains ?? []).map((domain) => {
        const normalized = normalizeOrgDomain(domain);
        if (!normalized)
          throw new OrgRuleError("INVALID_DOMAIN", `“${domain}” is not an email domain.`);
        if (domainOwner(normalized)) {
          throw new OrgRuleError(
            "DOMAIN_TAKEN",
            `${normalized} is already attached to an organisation.`,
          );
        }
        return normalized;
      });
      const entitlements = (input.entitlements ?? []).map(parseEntitlement);
      let slug = input.slug?.trim() ? slugifyOrgName(input.slug) : slugifyOrgName(name);
      let n = 2;
      while (bySlug(slug)) slug = `${slugifyOrgName(name).slice(0, 40)}-${n++}`;
      const org: MemOrg = {
        id: `org_${crypto.randomUUID()}`,
        slug,
        name,
        kind,
        status: "active",
        parentId,
        signupPolicy,
        country: parseOptionalText(input.country, 80),
        notes: parseOptionalText(input.notes, 2000),
        createdAt: new Date(),
        updatedAt: new Date(),
        domains: domains.map((domain) => ({ domain, verifiedAt: new Date() })),
        members: [],
        entitlements,
      };
      orgs.push(org);
      return detail(org);
    },
    async update(id, patch) {
      const org = requireOrg(id);
      if (patch.name != null) {
        const name = patch.name.trim();
        if (!name || name.length > 160)
          throw new OrgRuleError("INVALID_NAME", "Enter the organisation name.");
        org.name = name;
      }
      if (patch.kind != null) {
        if (org.kind === "internal") {
          throw new OrgRuleError("INTERNAL", "The LifeSmart organisation stays internal.");
        }
        org.kind = assertCustomerKind(patch.kind);
      }
      if (patch.signupPolicy != null) {
        if (!isSignupPolicy(patch.signupPolicy)) {
          throw new OrgRuleError("INVALID_POLICY", "Sign-up is either invite or domain.");
        }
        org.signupPolicy = patch.signupPolicy;
      }
      if (patch.parentId !== undefined) {
        const parentId = patch.parentId?.trim() || null;
        if (parentId && !byId(parentId)) {
          throw new OrgRuleError("INVALID_PARENT", "Choose a parent organisation that exists.");
        }
        if (parentCycle(org.id, parentId)) {
          throw new OrgRuleError("INVALID_PARENT", "An organisation can't sit inside itself.");
        }
        org.parentId = parentId;
      }
      if (patch.country !== undefined) org.country = parseOptionalText(patch.country, 80);
      if (patch.notes !== undefined) org.notes = parseOptionalText(patch.notes, 2000);
      org.updatedAt = new Date();
      return detail(org);
    },
    async setStatus(id, status) {
      const org = requireOrg(id);
      if (org.kind === "internal") {
        throw new OrgRuleError("INTERNAL", "The LifeSmart organisation can't be suspended.");
      }
      org.status = status;
      org.updatedAt = new Date();
      return detail(org);
    },
    async addDomain(organisationId, domain) {
      const org = requireOrg(organisationId);
      const normalized = normalizeOrgDomain(domain);
      if (!normalized) throw new OrgRuleError("INVALID_DOMAIN", "Enter a valid email domain.");
      const owner = domainOwner(normalized);
      if (owner && owner.id !== org.id) {
        throw new OrgRuleError(
          "DOMAIN_TAKEN",
          `${normalized} is already attached to an organisation.`,
        );
      }
      if (!org.domains.some((d) => d.domain === normalized)) {
        org.domains.push({ domain: normalized, verifiedAt: new Date() });
      }
    },
    async removeDomain(organisationId, domain) {
      const org = requireOrg(organisationId);
      const before = org.domains.length;
      org.domains = org.domains.filter((d) => d.domain !== domain);
      return org.domains.length !== before;
    },
    async upsertEntitlement(organisationId, input) {
      const org = requireOrg(organisationId);
      if (org.kind === "internal") {
        throw new OrgRuleError(
          "INTERNAL",
          "LifeSmart staff tools are not organisation entitlements.",
        );
      }
      const parsed = parseEntitlement(input);
      const index = org.entitlements.findIndex((e) => e.toolId === parsed.toolId);
      if (index >= 0) org.entitlements[index] = parsed;
      else org.entitlements.push(parsed);
    },
    async removeEntitlement(organisationId, toolId) {
      const org = requireOrg(organisationId);
      const before = org.entitlements.length;
      org.entitlements = org.entitlements.filter((e) => e.toolId !== toolId);
      return org.entitlements.length !== before;
    },
    async listMembers(organisationId) {
      return detail(requireOrg(organisationId)).members;
    },
    async addMember(organisationId, userId, role, createdBy, opts) {
      const org = requireOrg(organisationId);
      if (!isOrgRole(role))
        throw new OrgRuleError("INVALID_ROLE", "Choose owner, admin or member.");
      if (org.members.some((m) => m.userId === userId)) return;
      if (!opts?.skipSeat) assertCapacity(org);
      org.members.push({ userId, role, createdBy, createdAt: new Date() });
    },
    async setMemberRole(organisationId, userId, role) {
      const org = requireOrg(organisationId);
      if (!isOrgRole(role))
        throw new OrgRuleError("INVALID_ROLE", "Choose owner, admin or member.");
      const member = org.members.find((m) => m.userId === userId);
      if (!member) throw new OrgRuleError("NOT_FOUND", "That person is not in this organisation.");
      member.role = role;
    },
    async removeMember(organisationId, userId) {
      const org = requireOrg(organisationId);
      const before = org.members.length;
      org.members = org.members.filter((m) => m.userId !== userId);
      const ctx = context.get(userId);
      if (ctx?.activeOrganisationId === organisationId) {
        writeContext(userId, null, ctx.supportSessionId);
      }
      return org.members.length !== before;
    },
    async openSupport(input) {
      const org = requireOrg(input.organisationId);
      if (org.kind === "internal") {
        throw new OrgRuleError("INTERNAL", "Open a customer organisation, not LifeSmart itself.");
      }
      if (org.status !== "active") {
        throw new OrgRuleError("SUSPENDED", "Reactivate the organisation before opening support.");
      }
      if ((await api.getPrincipal(input.userId)) !== "employee") {
        throw new OrgRuleError(
          "EXTERNAL_ACCOUNT",
          "Only a LifeSmart employee can open a support session.",
        );
      }
      const now = new Date();
      for (const session of supports) {
        if (session.userId === input.userId && !session.closedAt) session.closedAt = now;
      }
      const hours = Math.min(24, Math.max(1, input.hours ?? 8));
      const session: MemSupport = {
        id: crypto.randomUUID(),
        organisationId: org.id,
        userId: input.userId,
        reason: parseOptionalText(input.reason, 200),
        expiresAt: new Date(now.getTime() + hours * 60 * 60 * 1000),
        closedAt: null,
        createdAt: now,
      };
      supports.push(session);
      writeContext(input.userId, org.id, session.id, input.sessionId);
      return { id: session.id, expiresAt: session.expiresAt };
    },
    async closeSupport(userId, sessionId) {
      const now = new Date();
      let closed = false;
      for (const session of supports) {
        if (session.userId === userId && !session.closedAt) {
          session.closedAt = now;
          closed = true;
        }
      }
      writeContext(userId, null, null, sessionId);
      return closed;
    },
    async setActive(userId, organisationId, sessionId) {
      if ((await api.getPrincipal(userId)) !== "external") {
        throw new OrgRuleError(
          "EXTERNAL_ACCOUNT",
          "Organisation switching is for external accounts.",
        );
      }
      const org = requireOrg(organisationId);
      if (!org.members.some((m) => m.userId === userId)) {
        throw new OrgRuleError("NOT_A_MEMBER", "You are not a member of that organisation.");
      }
      writeContext(userId, org.id, null, sessionId);
    },
    async resolve(userId) {
      const principal = await api.getPrincipal(userId);
      if (principal === "employee") {
        const ctx = context.get(userId);
        const support = supports.find(
          (s) =>
            s.id === ctx?.supportSessionId &&
            s.userId === userId &&
            !s.closedAt &&
            s.expiresAt > new Date(),
        );
        if (!support) {
          if (ctx?.supportSessionId) writeContext(userId, null, null);
          return emptyResolution("employee");
        }
        const org = byId(support.organisationId);
        if (!org || org.status !== "active" || org.kind === "internal")
          return emptyResolution("employee");
        const access = evaluateTenantAccess({
          orgStatus: org.status,
          orgRole: "admin",
          entitlements: org.entitlements,
        });
        return {
          principal: "employee",
          permissions: [],
          entitlements: access.entitlements,
          organisationName: org.name,
          memberships: [],
          org: {
            id: org.id,
            slug: org.slug,
            name: org.name,
            kind: org.kind,
            role: null,
            support: true,
            entitlements: access.entitlements,
          },
        };
      }
      const rows = memberships(userId);
      const ctx = context.get(userId);
      let active = rows.find((row) => row.id === ctx?.activeOrganisationId) ?? null;
      if (!active && rows[0]) {
        active = rows.length === 1 ? rows[0] : rows[0];
        writeContext(userId, active.id, null);
      }
      if (!active) return emptyResolution("external");
      const org = byId(active.id)!;
      const access = evaluateTenantAccess({
        orgStatus: org.status,
        orgRole: active.role,
        entitlements: org.entitlements,
      });
      return {
        principal: "external",
        permissions: access.permissions,
        entitlements: access.entitlements,
        organisationName: org.name,
        memberships: rows.map((row) => ({
          id: row.id,
          slug: row.slug,
          name: row.name,
          role: row.role,
        })),
        org: {
          id: org.id,
          slug: org.slug,
          name: org.name,
          kind: org.kind,
          role: active.role,
          support: false,
          entitlements: access.entitlements,
        },
      };
    },
  };
  return api;
}

function mapSummary(row: Row, memberCount = 0, domainCount = 0): OrgSummary {
  return {
    id: row.id as string,
    slug: row.slug as string,
    name: row.name as string,
    kind: row.kind as OrgKind,
    status: row.status as "active" | "suspended",
    parentId: (row.parent_id as string) ?? null,
    signupPolicy: row.signup_policy as SignupPolicy,
    country: (row.country as string) ?? null,
    notes: (row.notes as string) ?? null,
    memberCount: Number(row.member_count ?? memberCount) || 0,
    domainCount: Number(row.domain_count ?? domainCount) || 0,
    createdAt: asDate(row.created_at) ?? new Date(),
  };
}

function mapEntitlement(row: Row): OrgEntitlement {
  return {
    toolId: row.tool_id as string,
    status: row.status as EntitlementStatus,
    seats: row.seats == null ? null : Number(row.seats),
    startsAt: asDate(row.starts_at),
    endsAt: asDate(row.ends_at),
  };
}

export function sqlOrgStore(query: SqlQuery): OrgApi {
  const one = async (sql: string, params: unknown[] = []) => {
    const result = await query(sql, params);
    return result[0] ?? null;
  };
  const many = (sql: string, params: unknown[] = []) => query(sql, params);

  async function orgRow(id: string) {
    return one(`SELECT * FROM organisation WHERE id = $1`, [id]);
  }

  async function detail(id: string): Promise<OrgDetail | null> {
    const row = await one(
      `SELECT o.*,
         (SELECT count(*)::int FROM organisation_member m WHERE m.organisation_id = o.id) AS member_count,
         (SELECT count(*)::int FROM organisation_domain d WHERE d.organisation_id = o.id) AS domain_count
       FROM organisation o WHERE o.id = $1`,
      [id],
    );
    if (!row) return null;
    const domains = await many(
      `SELECT domain, verified_at FROM organisation_domain WHERE organisation_id = $1 ORDER BY domain`,
      [id],
    );
    const entitlements = await many(
      `SELECT * FROM organisation_entitlement WHERE organisation_id = $1 ORDER BY tool_id`,
      [id],
    );
    const members = await many(
      `SELECT m.user_id, m.role, m.created_at, u.email
       FROM organisation_member m JOIN "user" u ON u.id = m.user_id
       WHERE m.organisation_id = $1 ORDER BY u.email`,
      [id],
    );
    const children = await many(
      `SELECT id, name, slug, kind, status FROM organisation WHERE parent_id = $1 ORDER BY name`,
      [id],
    );
    const pending = await many(
      `SELECT id, email, name, org_role, expires_at FROM invite
       WHERE organisation_id = $1 AND principal = 'external'
         AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()
       ORDER BY email`,
      [id],
    );
    return {
      ...mapSummary(row),
      domains: domains.map((d) => ({
        domain: d.domain as string,
        verifiedAt: asDate(d.verified_at),
      })),
      entitlements: entitlements.map(mapEntitlement),
      members: members.map((m) => ({
        userId: m.user_id as string,
        email: (m.email as string) ?? null,
        role: m.role as OrgRole,
        createdAt: asDate(m.created_at) ?? new Date(),
      })),
      children: children.map((c) => ({
        id: c.id as string,
        name: c.name as string,
        slug: c.slug as string,
        kind: c.kind as OrgKind,
        status: c.status as "active" | "suspended",
      })),
      invites: pending.map((invite) => ({
        id: invite.id as string,
        email: invite.email as string,
        name: (invite.name as string) ?? null,
        role: (isOrgRole(String(invite.org_role ?? "")) ? invite.org_role : "member") as OrgRole,
        expiresAt: asDate(invite.expires_at) ?? new Date(),
      })),
      pendingInvites: pending.length,
    };
  }

  async function parentCycle(orgId: string, parentId: string | null): Promise<boolean> {
    let current = parentId;
    const seen = new Set<string>();
    for (let i = 0; current && i < 20; i++) {
      if (current === orgId || seen.has(current)) return true;
      seen.add(current);
      const row = await one(`SELECT parent_id FROM organisation WHERE id = $1`, [current]);
      current = (row?.parent_id as string) ?? null;
    }
    return false;
  }

  async function writeContext(
    userId: string,
    activeOrganisationId: string | null,
    supportSessionId: string | null,
    sessionId?: string | null,
  ) {
    await query(
      `INSERT INTO user_org_context (user_id, active_organisation_id, support_session_id)
       VALUES ($1, $2, $3)
       ON CONFLICT (user_id) DO UPDATE SET
         active_organisation_id = EXCLUDED.active_organisation_id,
         support_session_id = EXCLUDED.support_session_id`,
      [userId, activeOrganisationId, supportSessionId],
    );
    if (sessionId) {
      await query(
        `UPDATE session SET active_organisation_id = $2, support_session_id = $3 WHERE id = $1`,
        [sessionId, activeOrganisationId, supportSessionId],
      );
    }
  }

  const api: OrgApi = {
    async getPrincipal(userId) {
      const row = await one(`SELECT principal FROM "user" WHERE id = $1`, [userId]);
      return row?.principal === "external" ? "external" : "employee";
    },
    async setPrincipal(userId, principal) {
      await query(`UPDATE "user" SET principal = $2, updated_at = now() WHERE id = $1`, [
        userId,
        principal,
      ]);
    },
    async ensureEmployeeMembership(userId, roleIds) {
      await query(
        `INSERT INTO organisation (id, slug, name, kind, status, signup_policy)
         VALUES ($1, $2, 'LifeSmart', 'internal', 'active', 'invite')
         ON CONFLICT (slug) DO NOTHING`,
        [LIFESMART_ORG_ID, LIFESMART_ORG_SLUG],
      );
      const org = await one(`SELECT id FROM organisation WHERE slug = $1`, [LIFESMART_ORG_SLUG]);
      if (!org) return;
      await query(
        `INSERT INTO organisation_member (organisation_id, user_id, role)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [org.id, userId, employeeMembershipRole(roleIds)],
      );
    },
    async findSignupDomain(domain) {
      const row = await one(
        `SELECT o.*, 0 AS member_count, 1 AS domain_count
         FROM organisation_domain d JOIN organisation o ON o.id = d.organisation_id
         WHERE d.domain = $1`,
        [domain],
      );
      return row ? mapSummary(row) : null;
    },
    async domainOwners() {
      const result = await many(
        `SELECT d.domain, o.name FROM organisation_domain d
         JOIN organisation o ON o.id = d.organisation_id`,
      );
      return new Map(result.map((row) => [row.domain as string, row.name as string]));
    },
    async assertCapacity(organisationId) {
      const org = await orgRow(organisationId);
      if (!org) throw new OrgRuleError("NOT_FOUND", "Organisation not found.");
      if (org.kind === "internal") return;
      const entitlements = (
        await many(`SELECT * FROM organisation_entitlement WHERE organisation_id = $1`, [
          organisationId,
        ])
      ).map(mapEntitlement);
      const members = await one(
        `SELECT count(*)::int AS n FROM organisation_member WHERE organisation_id = $1`,
        [organisationId],
      );
      const pending = await one(
        `SELECT count(*)::int AS n FROM invite
         WHERE organisation_id = $1 AND principal = 'external'
           AND accepted_at IS NULL AND revoked_at IS NULL AND expires_at > now()`,
        [organisationId],
      );
      const used = Number(members?.n ?? 0) + Number(pending?.n ?? 0);
      const now = new Date();
      for (const entitlement of entitlements) {
        if (!isEntitlementActive(entitlement, now) || entitlement.seats == null) continue;
        if (used >= entitlement.seats) {
          throw new OrgRuleError(
            "SEAT_LIMIT",
            `No seats left for ${toolLabel(entitlement.toolId)}.`,
          );
        }
      }
    },
    async list(q) {
      const needle = (q ?? "")
        .trim()
        .toLowerCase()
        .replace(/[%_\\]/g, "");
      const result = await many(
        `SELECT o.*,
           (SELECT count(*)::int FROM organisation_member m WHERE m.organisation_id = o.id) AS member_count,
           (SELECT count(*)::int FROM organisation_domain d WHERE d.organisation_id = o.id) AS domain_count
         FROM organisation o
         WHERE ($1 = '' OR lower(o.name) LIKE '%' || $1 || '%' OR o.slug LIKE '%' || $1 || '%'
           OR EXISTS (
             SELECT 1 FROM organisation_domain d
             WHERE d.organisation_id = o.id AND d.domain LIKE '%' || $1 || '%'
           ))
         ORDER BY o.name`,
        [needle],
      );
      return result.map((row) => mapSummary(row));
    },
    async get(id) {
      return detail(id);
    },
    async create(input) {
      const name = input.name.trim();
      if (!name || name.length > 160)
        throw new OrgRuleError("INVALID_NAME", "Enter the organisation name.");
      const kind = assertCustomerKind(String(input.kind ?? "").trim());
      const signupPolicy = String(input.signupPolicy ?? "invite").trim() || "invite";
      if (!isSignupPolicy(signupPolicy)) {
        throw new OrgRuleError("INVALID_POLICY", "Sign-up is either invite or domain.");
      }
      const parentId = input.parentId?.trim() || null;
      if (parentId && !(await orgRow(parentId))) {
        throw new OrgRuleError("INVALID_PARENT", "Choose a parent organisation that exists.");
      }
      const domains = (input.domains ?? []).map((domain) => {
        const normalized = normalizeOrgDomain(domain);
        if (!normalized)
          throw new OrgRuleError("INVALID_DOMAIN", `“${domain}” is not an email domain.`);
        return normalized;
      });
      const entitlements = (input.entitlements ?? []).map(parseEntitlement);
      const base = slugifyOrgName(input.slug?.trim() || name);
      let slug = base;
      let n = 2;
      while (await one(`SELECT 1 FROM organisation WHERE slug = $1`, [slug])) {
        slug = `${base.slice(0, 40)}-${n++}`;
      }
      const id = `org_${crypto.randomUUID()}`;
      await query(
        `INSERT INTO organisation
           (id, slug, name, kind, status, parent_id, signup_policy, country, notes)
         VALUES ($1, $2, $3, $4, 'active', $5, $6, $7, $8)`,
        [
          id,
          slug,
          name,
          kind,
          parentId,
          signupPolicy,
          parseOptionalText(input.country, 80),
          parseOptionalText(input.notes, 2000),
        ],
      );
      try {
        for (const domain of domains) {
          await query(
            `INSERT INTO organisation_domain (domain, organisation_id, verified_at) VALUES ($1, $2, now())`,
            [domain, id],
          );
        }
        for (const entitlement of entitlements) {
          await query(
            `INSERT INTO organisation_entitlement
               (organisation_id, tool_id, status, seats, starts_at, ends_at)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              id,
              entitlement.toolId,
              entitlement.status,
              entitlement.seats,
              entitlement.startsAt?.toISOString() ?? null,
              entitlement.endsAt?.toISOString() ?? null,
            ],
          );
        }
      } catch (error) {
        await query(`DELETE FROM organisation WHERE id = $1`, [id]);
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes("duplicate") || message.includes("unique")) {
          throw new OrgRuleError(
            "DOMAIN_TAKEN",
            "That domain is already attached to an organisation.",
          );
        }
        throw error;
      }
      return (await detail(id))!;
    },
    async update(id, patch) {
      const current = await orgRow(id);
      if (!current) throw new OrgRuleError("NOT_FOUND", "Organisation not found.");
      const name = patch.name != null ? patch.name.trim() : (current.name as string);
      if (!name || name.length > 160)
        throw new OrgRuleError("INVALID_NAME", "Enter the organisation name.");
      let kind = current.kind as string;
      if (patch.kind != null) {
        if (current.kind === "internal") {
          throw new OrgRuleError("INTERNAL", "The LifeSmart organisation stays internal.");
        }
        kind = assertCustomerKind(patch.kind);
      }
      let signupPolicy = current.signup_policy as string;
      if (patch.signupPolicy != null) {
        if (!isSignupPolicy(patch.signupPolicy)) {
          throw new OrgRuleError("INVALID_POLICY", "Sign-up is either invite or domain.");
        }
        signupPolicy = patch.signupPolicy;
      }
      let parentId: string | null = (current.parent_id as string | null) ?? null;
      if (patch.parentId !== undefined) {
        parentId = patch.parentId?.trim() || null;
        if (parentId && !(await orgRow(parentId))) {
          throw new OrgRuleError("INVALID_PARENT", "Choose a parent organisation that exists.");
        }
        if (await parentCycle(id, parentId)) {
          throw new OrgRuleError("INVALID_PARENT", "An organisation can't sit inside itself.");
        }
      }
      const country =
        patch.country !== undefined
          ? parseOptionalText(patch.country, 80)
          : (current.country as string | null);
      const notes =
        patch.notes !== undefined
          ? parseOptionalText(patch.notes, 2000)
          : (current.notes as string | null);
      await query(
        `UPDATE organisation SET name = $2, kind = $3, signup_policy = $4, parent_id = $5,
           country = $6, notes = $7, updated_at = now() WHERE id = $1`,
        [id, name, kind, signupPolicy, parentId, country, notes],
      );
      return (await detail(id))!;
    },
    async setStatus(id, status) {
      const current = await orgRow(id);
      if (!current) throw new OrgRuleError("NOT_FOUND", "Organisation not found.");
      if (current.kind === "internal") {
        throw new OrgRuleError("INTERNAL", "The LifeSmart organisation can't be suspended.");
      }
      await query(`UPDATE organisation SET status = $2, updated_at = now() WHERE id = $1`, [
        id,
        status,
      ]);
      return (await detail(id))!;
    },
    async addDomain(organisationId, domain) {
      if (!(await orgRow(organisationId)))
        throw new OrgRuleError("NOT_FOUND", "Organisation not found.");
      const normalized = normalizeOrgDomain(domain);
      if (!normalized) throw new OrgRuleError("INVALID_DOMAIN", "Enter a valid email domain.");
      try {
        await query(
          `INSERT INTO organisation_domain (domain, organisation_id, verified_at) VALUES ($1, $2, now())
           ON CONFLICT (domain) DO NOTHING`,
          [normalized, organisationId],
        );
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes("duplicate") || message.includes("unique")) {
          throw new OrgRuleError(
            "DOMAIN_TAKEN",
            `${normalized} is already attached to an organisation.`,
          );
        }
        throw error;
      }
      const owner = await one(`SELECT organisation_id FROM organisation_domain WHERE domain = $1`, [
        normalized,
      ]);
      if (owner && owner.organisation_id !== organisationId) {
        throw new OrgRuleError(
          "DOMAIN_TAKEN",
          `${normalized} is already attached to an organisation.`,
        );
      }
    },
    async removeDomain(organisationId, domain) {
      const result = await many(
        `DELETE FROM organisation_domain WHERE organisation_id = $1 AND domain = $2 RETURNING domain`,
        [organisationId, domain],
      );
      return result.length > 0;
    },
    async upsertEntitlement(organisationId, input) {
      const org = await orgRow(organisationId);
      if (!org) throw new OrgRuleError("NOT_FOUND", "Organisation not found.");
      if (org.kind === "internal") {
        throw new OrgRuleError(
          "INTERNAL",
          "LifeSmart staff tools are not organisation entitlements.",
        );
      }
      const parsed = parseEntitlement(input);
      await query(
        `INSERT INTO organisation_entitlement
           (organisation_id, tool_id, status, seats, starts_at, ends_at)
         VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (organisation_id, tool_id) DO UPDATE SET
           status = EXCLUDED.status, seats = EXCLUDED.seats,
           starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at, updated_at = now()`,
        [
          organisationId,
          parsed.toolId,
          parsed.status,
          parsed.seats,
          parsed.startsAt?.toISOString() ?? null,
          parsed.endsAt?.toISOString() ?? null,
        ],
      );
    },
    async removeEntitlement(organisationId, toolId) {
      const result = await many(
        `DELETE FROM organisation_entitlement WHERE organisation_id = $1 AND tool_id = $2 RETURNING tool_id`,
        [organisationId, toolId],
      );
      return result.length > 0;
    },
    async listMembers(organisationId) {
      const org = await detail(organisationId);
      if (!org) throw new OrgRuleError("NOT_FOUND", "Organisation not found.");
      return org.members;
    },
    async addMember(organisationId, userId, role, createdBy, opts) {
      if (!(await orgRow(organisationId)))
        throw new OrgRuleError("NOT_FOUND", "Organisation not found.");
      if (!isOrgRole(role))
        throw new OrgRuleError("INVALID_ROLE", "Choose owner, admin or member.");
      const existing = await one(
        `SELECT role FROM organisation_member WHERE organisation_id = $1 AND user_id = $2`,
        [organisationId, userId],
      );
      if (existing) return;
      if (!opts?.skipSeat) await api.assertCapacity(organisationId);
      await query(
        `INSERT INTO organisation_member (organisation_id, user_id, role, created_by)
         VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
        [organisationId, userId, role, createdBy],
      );
    },
    async setMemberRole(organisationId, userId, role) {
      if (!isOrgRole(role))
        throw new OrgRuleError("INVALID_ROLE", "Choose owner, admin or member.");
      const result = await many(
        `UPDATE organisation_member SET role = $3 WHERE organisation_id = $1 AND user_id = $2 RETURNING user_id`,
        [organisationId, userId, role],
      );
      if (!result.length)
        throw new OrgRuleError("NOT_FOUND", "That person is not in this organisation.");
    },
    async removeMember(organisationId, userId) {
      const result = await many(
        `DELETE FROM organisation_member WHERE organisation_id = $1 AND user_id = $2 RETURNING user_id`,
        [organisationId, userId],
      );
      await query(
        `UPDATE user_org_context SET active_organisation_id = NULL
         WHERE user_id = $1 AND active_organisation_id = $2`,
        [userId, organisationId],
      );
      return result.length > 0;
    },
    async openSupport(input) {
      const org = await orgRow(input.organisationId);
      if (!org) throw new OrgRuleError("NOT_FOUND", "Organisation not found.");
      if (org.kind === "internal") {
        throw new OrgRuleError("INTERNAL", "Open a customer organisation, not LifeSmart itself.");
      }
      if (org.status !== "active") {
        throw new OrgRuleError("SUSPENDED", "Reactivate the organisation before opening support.");
      }
      if ((await api.getPrincipal(input.userId)) !== "employee") {
        throw new OrgRuleError(
          "EXTERNAL_ACCOUNT",
          "Only a LifeSmart employee can open a support session.",
        );
      }
      await query(
        `UPDATE organisation_support_session SET closed_at = now()
         WHERE user_id = $1 AND closed_at IS NULL`,
        [input.userId],
      );
      const hours = Math.min(24, Math.max(1, input.hours ?? 8));
      const id = crypto.randomUUID();
      const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);
      await query(
        `INSERT INTO organisation_support_session
           (id, organisation_id, user_id, reason, expires_at)
         VALUES ($1, $2, $3, $4, $5)`,
        [
          id,
          input.organisationId,
          input.userId,
          parseOptionalText(input.reason, 200),
          expiresAt.toISOString(),
        ],
      );
      await writeContext(input.userId, input.organisationId, id, input.sessionId);
      return { id, expiresAt };
    },
    async closeSupport(userId, sessionId) {
      const result = await many(
        `UPDATE organisation_support_session SET closed_at = now()
         WHERE user_id = $1 AND closed_at IS NULL RETURNING id`,
        [userId],
      );
      await writeContext(userId, null, null, sessionId);
      return result.length > 0;
    },
    async setActive(userId, organisationId, sessionId) {
      if ((await api.getPrincipal(userId)) !== "external") {
        throw new OrgRuleError(
          "EXTERNAL_ACCOUNT",
          "Organisation switching is for external accounts.",
        );
      }
      const member = await one(
        `SELECT role FROM organisation_member WHERE organisation_id = $1 AND user_id = $2`,
        [organisationId, userId],
      );
      if (!member)
        throw new OrgRuleError("NOT_A_MEMBER", "You are not a member of that organisation.");
      await writeContext(userId, organisationId, null, sessionId);
    },
    async resolve(userId) {
      const principal = await api.getPrincipal(userId);
      const ctx = await one(`SELECT * FROM user_org_context WHERE user_id = $1`, [userId]);
      if (principal === "employee") {
        const support = ctx?.support_session_id
          ? await one(
              `SELECT s.id, s.organisation_id, o.slug, o.name, o.kind, o.status
               FROM organisation_support_session s
               JOIN organisation o ON o.id = s.organisation_id
               WHERE s.id = $1 AND s.user_id = $2 AND s.closed_at IS NULL AND s.expires_at > now()`,
              [ctx.support_session_id, userId],
            )
          : null;
        if (!support) {
          if (ctx?.support_session_id) await writeContext(userId, null, null);
          return emptyResolution("employee");
        }
        if (support.status !== "active" || support.kind === "internal")
          return emptyResolution("employee");
        const entitlements = (
          await many(`SELECT * FROM organisation_entitlement WHERE organisation_id = $1`, [
            support.organisation_id,
          ])
        ).map(mapEntitlement);
        const access = evaluateTenantAccess({
          orgStatus: "active",
          orgRole: "admin",
          entitlements,
        });
        return {
          principal: "employee",
          permissions: [],
          entitlements: access.entitlements,
          organisationName: support.name as string,
          memberships: [],
          org: {
            id: support.organisation_id as string,
            slug: support.slug as string,
            name: support.name as string,
            kind: support.kind as OrgKind,
            role: null,
            support: true,
            entitlements: access.entitlements,
          },
        };
      }
      const rows = await many(
        `SELECT o.id, o.slug, o.name, o.kind, o.status, m.role
         FROM organisation_member m JOIN organisation o ON o.id = m.organisation_id
         WHERE m.user_id = $1 ORDER BY o.name`,
        [userId],
      );
      const memberships = rows.map((row) => ({
        id: row.id as string,
        slug: row.slug as string,
        name: row.name as string,
        kind: row.kind as OrgKind,
        status: row.status as "active" | "suspended",
        role: row.role as OrgRole,
      }));
      let active = memberships.find((row) => row.id === ctx?.active_organisation_id) ?? null;
      if (!active && memberships[0]) {
        active = memberships[0];
        await writeContext(userId, active.id, null);
      }
      if (!active) return emptyResolution("external");
      const entitlements = (
        await many(`SELECT * FROM organisation_entitlement WHERE organisation_id = $1`, [active.id])
      ).map(mapEntitlement);
      const access = evaluateTenantAccess({
        orgStatus: active.status,
        orgRole: active.role,
        entitlements,
      });
      return {
        principal: "external",
        permissions: access.permissions,
        entitlements: access.entitlements,
        organisationName: active.name,
        memberships: memberships.map((row) => ({
          id: row.id,
          slug: row.slug,
          name: row.name,
          role: row.role,
        })),
        org: {
          id: active.id,
          slug: active.slug,
          name: active.name,
          kind: active.kind,
          role: active.role,
          support: false,
          entitlements: access.entitlements,
        },
      };
    },
  };
  return api;
}
