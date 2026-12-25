import {
  employeeMembershipRole,
  emptyResolution,
  parseEntitlement,
  parseOptionalText,
  summaryFrom,
  assertCustomerKind,
  toolLabel,
  LIFESMART_ORG_ID,
  LIFESMART_ORG_SLUG,
  isOrgRole,
  isSignupPolicy,
  normalizeOrgDomain,
  slugifyOrgName,
  OrgRuleError,
  type MemOrg,
  type MemSupport,
  type MembershipRow,
  type OrgApi,
  type OrgDetail,
  type StoreHooks,
} from "./core";
import {
  evaluateTenantAccess,
  isEntitlementActive,
} from "../../../../packages/permissions/src/index";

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
    orgs.find((org) => org.domains.some((d) => d.domain === domain && d.verifiedAt)) ?? null;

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
        throw new OrgRuleError(
          "INVALID_POLICY",
          "Choose who can join: people you invite, or anyone at your domain.",
        );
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
        domains: domains.map((domain) => ({ domain, verifiedAt: null })),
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
          throw new OrgRuleError(
            "INVALID_POLICY",
            "Choose who can join: people you invite, or anyone at your domain.",
          );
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
        org.domains.push({ domain: normalized, verifiedAt: null });
      }
    },
    async verifyDomain(organisationId, domain, by) {
      const owner = domainOwner(domain);
      const row = requireOrg(organisationId).domains.find((d) => d.domain === domain);
      if (!row || (owner && owner.id !== organisationId)) {
        throw new OrgRuleError("DOMAIN_TAKEN", `${domain} is already attached to an organisation.`);
      }
      Object.assign(row, { verifiedAt: row.verifiedAt ?? new Date(), verifiedBy: by });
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
          "That tool is only for LifeSmart staff. Choose another.",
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
          "Only someone who works at LifeSmart can do this.",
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
