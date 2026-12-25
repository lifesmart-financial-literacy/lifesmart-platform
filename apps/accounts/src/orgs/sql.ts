import { t } from "../i18n";
import {
  assertCustomerKind,
  employeeMembershipRole,
  emptyResolution,
  parseEntitlement,
  toolLabel,
  parseOptionalText,
  asDate,
  lastDay,
  NO_VERIFIED_DOMAIN,
  LIFESMART_ORG_ID,
  LIFESMART_ORG_SLUG,
  isOrgRole,
  isSignupPolicy,
  normalizeOrgDomain,
  slugifyOrgName,
  OrgRuleError,
  type OrgApi,
  type OrgDetail,
  type OrgEntitlement,
  type OrgKind,
  type OrgRole,
  type OrgSummary,
  type SignupPolicy,
  type SqlQuery,
  type Row,
} from "./core";
import {
  evaluateTenantAccess,
  isEntitlementActive,
  type EntitlementStatus,
} from "../../../../packages/permissions/src/index";
import { readSecurity, strictest } from "./security";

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

const BILLED = "A subscription pays for this tool. Change it under Billing.";

function mapEntitlement(row: Row): OrgEntitlement {
  return {
    toolId: row.tool_id as string,
    status: row.status as EntitlementStatus,
    seats: row.seats == null ? null : Number(row.seats),
    startsAt: asDate(row.starts_at),
    endsAt: asDate(row.ends_at),
    graceDays: Number(row.grace_days ?? 0),
    restricted: Boolean(row.restricted),
    billed: Boolean(row.billed),
  };
}

/** For working out access: the end date with grace added. */
const withGrace = (e: OrgEntitlement) => ({ ...e, endsAt: lastDay(e) });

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
      `SELECT domain, verified_at, verified_by, checked_at, token FROM organisation_domain
       WHERE organisation_id = $1 ORDER BY domain`,
      [id],
    );
    const entitlements = await many(
      `SELECT * FROM organisation_entitlement WHERE organisation_id = $1 ORDER BY tool_id`,
      [id],
    );
    const members = await many(
      `SELECT m.user_id, m.role, m.created_at, u.email, u.name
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
        verifiedBy: (d.verified_by as "dns" | "staff" | null) ?? null,
        checkedAt: asDate(d.checked_at),
        token: d.token as string,
      })),
      entitlements: entitlements.map(mapEntitlement),
      members: members.map((m) => ({
        userId: m.user_id as string,
        email: (m.email as string) ?? null,
        name: (m.name as string) || null,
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
         WHERE d.domain = $1 AND d.verified_at IS NOT NULL`,
        [domain],
      );
      return row ? mapSummary(row) : null;
    },
    async domainOwners() {
      const result = await many(
        `SELECT d.domain, o.name FROM organisation_domain d
         JOIN organisation o ON o.id = d.organisation_id WHERE d.verified_at IS NOT NULL`,
      );
      return new Map(result.map((row) => [row.domain as string, row.name as string]));
    },
    async assertCapacity(organisationId) {
      const org = await orgRow(organisationId);
      if (!org) throw new OrgRuleError("NOT_FOUND", t("Organisation not found."));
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
        if (!isEntitlementActive(withGrace(entitlement), now) || entitlement.seats == null)
          continue;
        // A shared-out tool takes a seat when it is given to someone, not when they join.
        if (entitlement.restricted) continue;
        if (used >= entitlement.seats) {
          throw new OrgRuleError(
            "SEAT_LIMIT",
            t`No seats left for ${toolLabel(entitlement.toolId)}.`,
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
        throw new OrgRuleError("INVALID_NAME", t("Enter the organisation name."));
      const kind = assertCustomerKind(String(input.kind ?? "").trim());
      const signupPolicy = String(input.signupPolicy ?? "invite").trim() || "invite";
      if (!isSignupPolicy(signupPolicy)) {
        throw new OrgRuleError(
          "INVALID_POLICY",
          t("Choose who can join: people you invite, or anyone at your domain."),
        );
      }
      const parentId = input.parentId?.trim() || null;
      if (parentId && !(await orgRow(parentId))) {
        throw new OrgRuleError("INVALID_PARENT", t("Choose a parent organisation that exists."));
      }
      const domains = (input.domains ?? []).map((domain) => {
        const normalized = normalizeOrgDomain(domain);
        if (!normalized)
          throw new OrgRuleError("INVALID_DOMAIN", t`“${domain}” is not an email domain.`);
        return normalized;
      });
      const taken = await one(
        `SELECT domain FROM organisation_domain WHERE domain = ANY($1) AND verified_at IS NOT NULL`,
        [domains],
      );
      if (taken) {
        throw new OrgRuleError(
          "DOMAIN_TAKEN",
          t`${String(taken.domain)} is already attached to an organisation.`,
        );
      }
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
          await query(`INSERT INTO organisation_domain (domain, organisation_id) VALUES ($1, $2)`, [
            domain,
            id,
          ]);
        }
        for (const entitlement of entitlements) {
          await query(
            `INSERT INTO organisation_entitlement
               (organisation_id, tool_id, status, seats, starts_at, ends_at, grace_days)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [
              id,
              entitlement.toolId,
              entitlement.status,
              entitlement.seats,
              entitlement.startsAt?.toISOString() ?? null,
              entitlement.endsAt?.toISOString() ?? null,
              entitlement.graceDays,
            ],
          );
        }
      } catch (error) {
        await query(`DELETE FROM organisation WHERE id = $1`, [id]);
        const message = error instanceof Error ? error.message : String(error);
        if (message.includes("duplicate") || message.includes("unique")) {
          throw new OrgRuleError(
            "DOMAIN_TAKEN",
            t("That domain is already attached to an organisation."),
          );
        }
        throw error;
      }
      return (await detail(id))!;
    },
    async update(id, patch) {
      const current = await orgRow(id);
      if (!current) throw new OrgRuleError("NOT_FOUND", t("Organisation not found."));
      const name = patch.name != null ? patch.name.trim() : (current.name as string);
      if (!name || name.length > 160)
        throw new OrgRuleError("INVALID_NAME", t("Enter the organisation name."));
      let kind = current.kind as string;
      if (patch.kind != null) {
        if (current.kind === "internal") {
          throw new OrgRuleError("INTERNAL", t("The LifeSmart organisation stays internal."));
        }
        kind = assertCustomerKind(patch.kind);
      }
      let signupPolicy = current.signup_policy as string;
      if (patch.signupPolicy != null) {
        if (!isSignupPolicy(patch.signupPolicy)) {
          throw new OrgRuleError(
            "INVALID_POLICY",
            t("Choose who can join: people you invite, or anyone at your domain."),
          );
        }
        if (patch.signupPolicy === "domain" && signupPolicy !== "domain") {
          const proven = await one(
            `SELECT 1 FROM organisation_domain WHERE organisation_id = $1 AND verified_at IS NOT NULL`,
            [id],
          );
          if (!proven) throw new OrgRuleError("NO_VERIFIED_DOMAIN", NO_VERIFIED_DOMAIN);
        }
        signupPolicy = patch.signupPolicy;
      }
      let parentId: string | null = (current.parent_id as string | null) ?? null;
      if (patch.parentId !== undefined) {
        parentId = patch.parentId?.trim() || null;
        if (parentId && !(await orgRow(parentId))) {
          throw new OrgRuleError("INVALID_PARENT", t("Choose a parent organisation that exists."));
        }
        if (await parentCycle(id, parentId)) {
          throw new OrgRuleError("INVALID_PARENT", t("An organisation can't sit inside itself."));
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
      if (!current) throw new OrgRuleError("NOT_FOUND", t("Organisation not found."));
      if (current.kind === "internal") {
        throw new OrgRuleError("INTERNAL", t("The LifeSmart organisation can't be suspended."));
      }
      await query(`UPDATE organisation SET status = $2, updated_at = now() WHERE id = $1`, [
        id,
        status,
      ]);
      return (await detail(id))!;
    },
    async addDomain(organisationId, domain) {
      if (!(await orgRow(organisationId)))
        throw new OrgRuleError("NOT_FOUND", t("Organisation not found."));
      const normalized = normalizeOrgDomain(domain);
      if (!normalized) throw new OrgRuleError("INVALID_DOMAIN", t("Enter a valid email domain."));
      const owner = await one(
        `SELECT organisation_id FROM organisation_domain
         WHERE domain = $1 AND verified_at IS NOT NULL`,
        [normalized],
      );
      if (owner && owner.organisation_id !== organisationId) {
        throw new OrgRuleError(
          "DOMAIN_TAKEN",
          t`${normalized} is already attached to an organisation.`,
        );
      }
      await query(
        `INSERT INTO organisation_domain (domain, organisation_id) VALUES ($1, $2)
         ON CONFLICT DO NOTHING`,
        [normalized, organisationId],
      );
    },
    async verifyDomain(organisationId, domain, by) {
      // The unique index settles two organisations finishing at the same moment.
      const done = await many(
        `UPDATE organisation_domain d SET verified_at = coalesce(verified_at, now()),
           verified_by = $3, checked_at = now(), missed = 0
         WHERE organisation_id = $1 AND domain = $2 AND NOT EXISTS (
           SELECT 1 FROM organisation_domain o
           WHERE o.domain = d.domain AND o.organisation_id <> $1 AND o.verified_at IS NOT NULL)
         RETURNING domain`,
        [organisationId, domain, by],
      );
      if (!done.length) {
        throw new OrgRuleError(
          "DOMAIN_TAKEN",
          t`${domain} is already attached to an organisation.`,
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
      if (!org) throw new OrgRuleError("NOT_FOUND", t("Organisation not found."));
      if (org.kind === "internal") {
        throw new OrgRuleError(
          "INTERNAL",
          t("That tool is only for LifeSmart staff. Choose another."),
        );
      }
      const parsed = parseEntitlement(input);
      const saved = await many(
        `INSERT INTO organisation_entitlement
           (organisation_id, tool_id, status, seats, starts_at, ends_at, grace_days)
         VALUES ($1, $2, $3, $4, $5, $6, $7)
         ON CONFLICT (organisation_id, tool_id) DO UPDATE SET
           status = EXCLUDED.status, seats = EXCLUDED.seats,
           starts_at = EXCLUDED.starts_at, ends_at = EXCLUDED.ends_at,
           grace_days = EXCLUDED.grace_days, updated_at = now()
         WHERE NOT organisation_entitlement.billed RETURNING tool_id`,
        [
          organisationId,
          parsed.toolId,
          parsed.status,
          parsed.seats,
          parsed.startsAt?.toISOString() ?? null,
          parsed.endsAt?.toISOString() ?? null,
          parsed.graceDays,
        ],
      );
      if (!saved.length) throw new OrgRuleError("BILLED", BILLED);
    },
    async removeEntitlement(organisationId, toolId) {
      const result = await many(
        `DELETE FROM organisation_entitlement
         WHERE organisation_id = $1 AND tool_id = $2 AND NOT billed RETURNING tool_id`,
        [organisationId, toolId],
      );
      if (result.length) return true;
      const [kept] = await many(
        `SELECT 1 FROM organisation_entitlement WHERE organisation_id = $1 AND tool_id = $2`,
        [organisationId, toolId],
      );
      if (kept) throw new OrgRuleError("BILLED", BILLED);
      return false;
    },
    async listMembers(organisationId) {
      const org = await detail(organisationId);
      if (!org) throw new OrgRuleError("NOT_FOUND", t("Organisation not found."));
      return org.members;
    },
    async addMember(organisationId, userId, role, createdBy, opts) {
      if (!(await orgRow(organisationId)))
        throw new OrgRuleError("NOT_FOUND", t("Organisation not found."));
      if (!isOrgRole(role))
        throw new OrgRuleError("INVALID_ROLE", t("Choose owner, admin or member."));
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
        throw new OrgRuleError("INVALID_ROLE", t("Choose owner, admin or member."));
      const result = await many(
        `UPDATE organisation_member SET role = $3 WHERE organisation_id = $1 AND user_id = $2 RETURNING user_id`,
        [organisationId, userId, role],
      );
      if (!result.length)
        throw new OrgRuleError("NOT_FOUND", t("That person is not in this organisation."));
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
      if (!org) throw new OrgRuleError("NOT_FOUND", t("Organisation not found."));
      if (org.kind === "internal") {
        throw new OrgRuleError(
          "INTERNAL",
          t("Open a customer organisation, not LifeSmart itself."),
        );
      }
      if (org.status !== "active") {
        throw new OrgRuleError(
          "SUSPENDED",
          t("Reactivate the organisation before opening support."),
        );
      }
      if ((await api.getPrincipal(input.userId)) !== "employee") {
        throw new OrgRuleError(
          "EXTERNAL_ACCOUNT",
          t("Only someone who works at LifeSmart can do this."),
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
          t("Organisation switching is for external accounts."),
        );
      }
      const member = await one(
        `SELECT role FROM organisation_member WHERE organisation_id = $1 AND user_id = $2`,
        [organisationId, userId],
      );
      if (!member)
        throw new OrgRuleError("NOT_A_MEMBER", t("You are not a member of that organisation."));
      await writeContext(userId, organisationId, null, sessionId);
    },
    async resolve(userId) {
      const ctx = await one(
        `SELECT u.principal, c.* FROM "user" u
         LEFT JOIN user_org_context c ON c.user_id = u.id WHERE u.id = $1`,
        [userId],
      );
      const principal = ctx?.principal === "external" ? "external" : "employee";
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
          entitlements: entitlements.map(withGrace),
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
        `SELECT o.id, o.slug, o.name, o.kind, o.status, m.role, o.security,
           p.name AS parent_name, p.security AS parent_security
         FROM organisation_member m JOIN organisation o ON o.id = m.organisation_id
         LEFT JOIN organisation p ON p.id = o.parent_id AND p.status = 'active'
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
      const rules = strictest(
        rows
          .filter((row) => row.status === "active")
          .flatMap((row) => {
            const own = { name: String(row.name), security: readSecurity(row.security) };
            // If their provider breaks, an owner still has to be able to get in and fix it.
            if (row.role === "owner") own.security.sso = false;
            const trust = {
              name: String(row.parent_name),
              security: readSecurity(row.parent_security),
            };
            return trust.security.schools ? [own, trust] : [own];
          }),
      );
      if (!active) return { ...emptyResolution("external"), rules };
      const [shared, tools] = await Promise.all([
        many(
          `SELECT tool_id FROM organisation_tool_user WHERE organisation_id = $1 AND user_id = $2`,
          [active.id, userId],
        ),
        many(`SELECT * FROM organisation_entitlement WHERE organisation_id = $1`, [active.id]),
      ]);
      const allowed = new Set(shared.map((row) => row.tool_id));
      const entitlements = tools
        .map(mapEntitlement)
        .filter((e) => !e.restricted || allowed.has(e.toolId))
        .map(withGrace);
      const access = evaluateTenantAccess({
        orgStatus: active.status,
        orgRole: active.role,
        entitlements,
      });
      return {
        principal: "external",
        rules,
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
