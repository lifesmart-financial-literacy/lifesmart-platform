import { orgHistory } from "../orgs/history";
import { inviteToOrg } from "../orgs/people";
import { readContacts, TRUST_ACCESS } from "../orgs/portal";
import {
  answerOrgRequest,
  decideAccess,
  listAccessRequests,
  listOrgRequests,
} from "../orgs/requests";
import { StripeError } from "../billing/stripe";
import { seatCounts } from "../orgs/seats";
import { readSecurity } from "../orgs/security";
import { type OrgRole, toolLabel } from "../orgs/core";
import { csvCell } from "../log-query";
import { csvFile } from "./context";
import { cleanTag } from "./records";
import { domainSnapshot, restoreDomain } from "../orgs/undo";
import type { AdminApp, AdminRouteCtx } from "./context";

import type { AccessStore } from "../access";
import { isEmail, normalizeEmail } from "../access";
import type { Auth } from "../auth";
import type { SessionUser } from "./context";
import { isOrgRuleError, isOrgRole } from "../orgs";
import type { CreateOrgInput, EntitlementInput, OrgDetail } from "../orgs";
import { TENANT_TOOLS } from "../../../../packages/permissions/src/index";

export function registerOrgRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body, publicInvite } = ctx;
  type C = Parameters<AdminRouteCtx["guard"]>[0];
  function publicOrg(org: OrgDetail) {
    return {
      ...org,
      createdAt: org.createdAt.toISOString(),
      domains: org.domains.map((domain) => ({
        domain: domain.domain,
        verifiedAt: domain.verifiedAt?.toISOString() ?? null,
        verifiedBy: domain.verifiedBy ?? null,
        token: domain.token ?? null,
      })),
      entitlements: org.entitlements.map((entitlement) => ({
        ...entitlement,
        startsAt: entitlement.startsAt?.toISOString() ?? null,
        endsAt: entitlement.endsAt?.toISOString() ?? null,
      })),
      members: org.members.map((member) => ({
        ...member,
        createdAt: member.createdAt.toISOString(),
      })),
      invites: org.invites.map((invite) => ({
        ...invite,
        expiresAt: invite.expiresAt.toISOString(),
      })),
    };
  }

  function orgError(c: C, error: unknown) {
    if (!isOrgRuleError(error)) throw error;
    const status =
      error.code === "NOT_FOUND" ? 404 : ["SEAT_LIMIT", "BILLED"].includes(error.code) ? 409 : 400;
    return c.json({ error: error.code, message: error.message }, status);
  }

  const ip = (c: C) => c.req.header("cf-connecting-ip") ?? null;
  const mailDeps = (c: C, g: { access: AccessStore; auth: Auth }) => ({
    env: c.env,
    sql: deps.sql(c.env),
    access: g.access,
    auth: g.auth,
    fetch: deps.fetch,
  });
  async function invite(
    c: C,
    g: { access: AccessStore; auth: Auth; user: SessionUser },
    org: { id: string; name: string },
    person: { email: string; name: string | null; role: OrgRole },
  ) {
    const out = await inviteToOrg(mailDeps(c, g), g.user, org, person, ip(c));
    if ("error" in out) {
      return { error: c.json({ error: out.error, message: out.message }, out.status) };
    }
    return { invite: publicInvite(out.invite), emailed: out.emailed };
  }

  app.get("/api/admin/orgs/tools", async (c) => {
    const g = await guard(c, false, "accounts.orgs.view");
    if ("error" in g) return g.error;
    return c.json({
      tools: TENANT_TOOLS.map((tool) => ({ id: tool.id, name: tool.name })),
    });
  });

  app.get("/api/admin/orgs", async (c) => {
    const g = await guard(c, false, "accounts.orgs.view");
    if ("error" in g) return g.error;
    let orgs = await g.access.orgs.list(c.req.query("q") ?? "");
    const tag = cleanTag(c.req.query("tag"));
    if (tag) {
      const tagged = await deps
        .sql(c.env)
        .query(`SELECT entity_id FROM entity_tag WHERE entity = 'org' AND tag = $1`, [tag]);
      const ids = new Set(tagged.map((r) => r.entity_id));
      orgs = orgs.filter((org) => ids.has(org.id));
    }
    return c.json({
      organisations: orgs.map((org) => ({ ...org, createdAt: org.createdAt.toISOString() })),
    });
  });

  app.post("/api/admin/orgs/export", async (c) => {
    const g = await guard(c, true, "accounts.users.export");
    if ("error" in g) return g.error;
    const orgs = await g.access.orgs.list(c.req.query("q") ?? "");
    const names = new Map(orgs.map((o) => [o.id, o.name]));
    const kind = c.req.query("kind");
    const status = c.req.query("status");
    const rows = orgs.filter((o) => (!kind || o.kind === kind) && (!status || o.status === status));
    await log(c, g.access, g.user, "org.exported", "organisations", { count: rows.length });
    const lines = [
      ["Name", "Kind", "Status", "Part of", "Country", "People", "Domains", "Added"],
      ...rows.map((o) => [
        o.name,
        o.kind,
        o.status,
        (o.parentId && names.get(o.parentId)) || "",
        o.country ?? "",
        String(o.memberCount),
        String(o.domainCount),
        o.createdAt.toISOString().slice(0, 10),
      ]),
    ];
    return csvFile(
      c,
      "lifesmart-organisations.csv",
      lines.map((l) => l.map(csvCell).join(",")).join("\r\n"),
    );
  });

  app.post("/api/admin/orgs", async (c) => {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    const domains = Array.isArray(b.domains)
      ? b.domains.map((domain) => String(domain))
      : String(b.domains ?? "")
          .split(/[,\s]+/)
          .map((domain) => domain.trim())
          .filter(Boolean);
    const entitlements = Array.isArray(b.entitlements)
      ? (b.entitlements as EntitlementInput[])
      : String(b.toolList ?? b.tools ?? "")
          .split(/[,\s]+/)
          .map((toolId) => toolId.trim())
          .filter(Boolean)
          .map((toolId) => ({
            toolId,
            status: typeof b.toolStatus === "string" ? b.toolStatus : "active",
            seats: (b.seats as number | string | null) ?? null,
          }));
    const input: CreateOrgInput = {
      name: String(b.name ?? ""),
      kind: String(b.kind ?? ""),
      slug: typeof b.slug === "string" ? b.slug : null,
      parentId: typeof b.parentId === "string" ? b.parentId : null,
      signupPolicy: typeof b.signupPolicy === "string" ? b.signupPolicy : "invite",
      country: typeof b.country === "string" ? b.country : null,
      notes: typeof b.notes === "string" ? b.notes : null,
      domains,
      entitlements,
    };
    let org: OrgDetail;
    try {
      org = await g.access.orgs.create(input);
    } catch (error) {
      return orgError(c, error);
    }
    await log(c, g.access, g.user, "org.created", org.slug, {
      organisationId: org.id,
      kind: org.kind,
      domains: org.domains.map((domain) => domain.domain),
      tools: org.entitlements.map((entitlement) => entitlement.toolId),
    });
    const first = b.firstUser ?? { email: b.firstEmail, name: b.firstName };
    const firstUser =
      first && typeof first === "object" ? (first as Record<string, unknown>) : null;
    const next = `/admin/orgs/${org.id}`;
    if (firstUser && typeof firstUser.email === "string" && firstUser.email.trim()) {
      const email = normalizeEmail(firstUser.email);
      const role = String(firstUser.role ?? "owner");
      if (!isOrgRole(role)) {
        return c.json({ organisation: publicOrg(org), error: "INVALID_ROLE" }, 400);
      }
      try {
        const invited = await invite(c, g, org, {
          email,
          name:
            String(firstUser.name ?? "")
              .trim()
              .slice(0, 100) || null,
          role,
        });
        if ("error" in invited && invited.error) return invited.error;
        const saved = (await g.access.orgs.get(org.id)) ?? org;
        return c.json({ organisation: publicOrg(saved), ...invited, next }, 201);
      } catch (error) {
        return orgError(c, error);
      }
    }
    return c.json({ organisation: publicOrg(org), next }, 201);
  });

  app.get("/api/admin/orgs/:id", async (c) => {
    const g = await guard(c, false, "accounts.orgs.view");
    if ("error" in g) return g.error;
    const org = await g.access.orgs.get(c.req.param("id"));
    if (!org) return c.json({ error: "NOT_FOUND" }, 404);
    const sql = deps.sql(c.env);
    const [history, seats, [extra]] = await Promise.all([
      orgHistory(sql, { org }, new URLSearchParams({ school: org.id }), 100),
      seatCounts(sql, [org.id]),
      sql.query(
        `SELECT o.contacts, o.security, o.trust_access, u.email AS manager FROM organisation o
         LEFT JOIN "user" u ON u.id = o.account_manager_id WHERE o.id = $1`,
        [org.id],
      ),
    ]);
    return c.json({
      organisation: publicOrg(org),
      audit: history.rows.map((row) => ({ ...row, actorEmail: row.who, target: row.about })),
      seats,
      contacts: extra?.contacts ?? {},
      security: readSecurity(extra?.security),
      trustAccess: extra?.trust_access ?? "view",
      accountManager: extra?.manager ?? null,
    });
  });

  app.post("/api/admin/orgs/:id/contacts", async (c) => {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    const org = await g.access.orgs.get(c.req.param("id"));
    if (!org) return c.json({ error: "NOT_FOUND" }, 404);
    const b = await body(c);
    const read = readContacts(b);
    if ("field" in read) return c.json({ error: "INVALID", ...read }, 400);
    const trustAccess = TRUST_ACCESS.find((t) => t === b.trustAccess) ?? null;
    const manager = String(b.accountManager ?? "").trim();
    let managerId: string | null = null;
    if (manager) {
      const ctx = await g.auth.$context;
      const found = (await ctx.internalAdapter.findUserByEmail(normalizeEmail(manager)))?.user;
      if (!found || (await g.access.orgs.getPrincipal(found.id)) !== "employee") {
        const message = "Enter the email address of someone at LifeSmart.";
        return c.json({ error: "INVALID", field: "accountManager", message }, 400);
      }
      managerId = found.id;
    }
    await deps.sql(c.env).query(
      `UPDATE organisation SET contacts = $2::jsonb, account_manager_id = $3,
         trust_access = coalesce($4, trust_access) WHERE id = $1`,
      [org.id, JSON.stringify(read.contacts), managerId, trustAccess],
    );
    await log(c, g.access, g.user, "org.contacts.saved", org.name, { organisationId: org.id });
    return c.json({ ok: true });
  });

  /** For when DNS is out of reach. Someone at LifeSmart checked another way and says how. */
  app.post("/api/admin/orgs/:id/domains/:domain/verify", async (c) => {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    const reason = String((await body(c)).reason ?? "")
      .trim()
      .slice(0, 300);
    if (!reason) {
      const message = "Say how you know the domain is theirs.";
      return c.json({ error: "INVALID", field: "reason", message }, 400);
    }
    const domain = decodeURIComponent(c.req.param("domain"));
    try {
      await g.access.orgs.verifyDomain(c.req.param("id"), domain, "staff");
    } catch (error) {
      return orgError(c, error);
    }
    await log(c, g.access, g.user, "org.domain.verified", domain, {
      organisationId: c.req.param("id"),
      method: "staff",
      reason,
    });
    return c.json({ ok: true });
  });

  // ---- What people and organisations are asking for
  app.get("/api/admin/requests", async (c) => {
    const g = await guard(c, false, "accounts.orgs.view");
    if ("error" in g) return g.error;
    const sql = deps.sql(c.env);
    const [asks, access, ending] = await Promise.all([
      listOrgRequests(sql, null),
      listAccessRequests(sql, null),
      sql.query(
        `SELECT e.organisation_id, o.name, e.tool_id, e.status, e.ends_at, e.grace_days
         FROM organisation_entitlement e JOIN organisation o ON o.id = e.organisation_id
         WHERE o.status = 'active' AND e.status <> 'paused'
           AND e.ends_at BETWEEN now() - interval '30 days' AND now() + interval '60 days'
         ORDER BY e.ends_at LIMIT 200`,
      ),
    ]);
    return c.json({
      asks,
      access,
      ending: ending.map((r) => ({
        organisationId: r.organisation_id,
        organisationName: r.name,
        toolName: toolLabel(String(r.tool_id)),
        status: r.status,
        endsAt: new Date(r.ends_at as string).toISOString(),
        graceDays: Number(r.grace_days),
      })),
    });
  });
  app.post("/api/admin/requests/org/:id", async (c) => {
    const g = await guard(c, true, "accounts.orgs.entitlements");
    if ("error" in g) return g.error;
    const b = await body(c);
    const reply = String(b.reply ?? "").trim();
    try {
      await answerOrgRequest(
        mailDeps(c, g),
        g.user,
        c.req.param("id"),
        {
          approve: b.approve === true,
          reply: reply.slice(0, 500) || null,
          endsAt: typeof b.endsAt === "string" ? b.endsAt : null,
        },
        ip(c),
      );
      return c.json({ ok: true });
    } catch (error) {
      if (error instanceof StripeError) {
        return c.json({ error: "PAYMENTS_DOWN", message: `Stripe said no: ${error.message}` }, 502);
      }
      return orgError(c, error);
    }
  });
  app.post("/api/admin/requests/access/:id", async (c) => {
    const g = await guard(c, true, "accounts.orgs.members");
    if ("error" in g) return g.error;
    const b = await body(c);
    const reply = String(b.reply ?? "").trim();
    try {
      await decideAccess(
        mailDeps(c, g),
        g.user,
        c.req.param("id"),
        { approve: b.approve === true, reply: reply.slice(0, 500) || null },
        ip(c),
      );
      return c.json({ ok: true });
    } catch (error) {
      return orgError(c, error);
    }
  });

  async function updateOrg(c: C) {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    try {
      const org = await g.access.orgs.update(c.req.param("id") ?? "", {
        ...(typeof b.name === "string" ? { name: b.name } : {}),
        ...(typeof b.kind === "string" ? { kind: b.kind } : {}),
        ...(typeof b.signupPolicy === "string" ? { signupPolicy: b.signupPolicy } : {}),
        ...(b.parentId === null || typeof b.parentId === "string" ? { parentId: b.parentId } : {}),
        ...(b.country === null || typeof b.country === "string" ? { country: b.country } : {}),
        ...(b.notes === null || typeof b.notes === "string" ? { notes: b.notes } : {}),
      });
      await log(c, g.access, g.user, "org.updated", org.slug, { organisationId: org.id });
      return c.json({ organisation: publicOrg(org) });
    } catch (error) {
      return orgError(c, error);
    }
  }
  app.patch("/api/admin/orgs/:id", updateOrg);
  app.post("/api/admin/orgs/:id", updateOrg);

  app.post("/api/admin/orgs/:id/suspend", async (c) => {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    try {
      const org = await g.access.orgs.setStatus(c.req.param("id"), "suspended");
      await log(c, g.access, g.user, "org.suspended", org.slug, { organisationId: org.id });
      return c.json({ organisation: publicOrg(org) });
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/:id/activate", async (c) => {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    try {
      const org = await g.access.orgs.setStatus(c.req.param("id"), "active");
      await log(c, g.access, g.user, "org.activated", org.slug, { organisationId: org.id });
      return c.json({ organisation: publicOrg(org) });
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/:id/domains", async (c) => {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    try {
      await g.access.orgs.addDomain(c.req.param("id"), String(b.domain ?? ""));
      await log(c, g.access, g.user, "org.domain.added", String(b.domain ?? ""), {
        organisationId: c.req.param("id"),
      });
      return c.json({ organisation: publicOrg((await g.access.orgs.get(c.req.param("id")))!) });
    } catch (error) {
      return orgError(c, error);
    }
  });

  async function removeOrgDomain(c: C) {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    const domain = decodeURIComponent(c.req.param("domain") ?? "");
    const id = c.req.param("id") ?? "";
    const was = await domainSnapshot(deps.sql(c.env), id, domain);
    const removed = await g.access.orgs.removeDomain(id, domain);
    if (!removed) return c.json({ error: "NOT_FOUND" }, 404);
    await log(c, g.access, g.user, "org.domain.removed", domain, { organisationId: id, ...was });
    return c.json({
      ok: true,
      undo: { path: `/api/admin/orgs/${id}/domains/restore`, body: { domain } },
    });
  }
  app.post("/api/admin/orgs/:id/domains/restore", async (c) => {
    const g = await guard(c, true, "accounts.orgs.manage");
    if ("error" in g) return g.error;
    const organisationId = c.req.param("id");
    const domain = String((await body(c)).domain ?? "");
    try {
      await restoreDomain(deps.sql(c.env), organisationId, domain);
      await log(c, g.access, g.user, "org.domain.restored", domain, { organisationId });
      return c.json({ ok: true });
    } catch (error) {
      return orgError(c, error);
    }
  });
  app.post("/api/admin/orgs/:id/domains/:domain/remove", removeOrgDomain);
  app.delete("/api/admin/orgs/:id/domains/:domain", removeOrgDomain);

  async function saveEntitlement(c: C) {
    const g = await guard(c, true, "accounts.orgs.entitlements");
    if ("error" in g) return g.error;
    const b = await body(c);
    try {
      await g.access.orgs.upsertEntitlement(c.req.param("id") ?? "", {
        toolId: String(b.toolId ?? c.req.param("toolId") ?? ""),
        status: typeof b.status === "string" ? b.status : "active",
        seats: (b.seats as number | string | null) ?? null,
        startsAt: typeof b.startsAt === "string" ? b.startsAt : null,
        endsAt: typeof b.endsAt === "string" ? b.endsAt : null,
        graceDays: (b.graceDays as number | string | null) ?? null,
      });
      await log(c, g.access, g.user, "org.entitlement.saved", String(b.toolId ?? ""), {
        organisationId: c.req.param("id"),
        status: b.status ?? "active",
      });
      const saved = await g.access.orgs.get(c.req.param("id") ?? "");
      if (!saved) return c.json({ error: "NOT_FOUND" }, 404);
      return c.json({ organisation: publicOrg(saved) });
    } catch (error) {
      return orgError(c, error);
    }
  }
  app.post("/api/admin/orgs/:id/entitlements", saveEntitlement);
  app.patch("/api/admin/orgs/:id/entitlements", saveEntitlement);
  app.patch("/api/admin/orgs/:id/entitlements/:toolId", saveEntitlement);

  async function deleteEntitlement(c: C) {
    const g = await guard(c, true, "accounts.orgs.entitlements");
    if ("error" in g) return g.error;
    const b = await body(c);
    const toolId = c.req.param("toolId") || String(b.toolId ?? "");
    try {
      const removed = await g.access.orgs.removeEntitlement(c.req.param("id") ?? "", toolId);
      if (!removed) return c.json({ error: "NOT_FOUND" }, 404);
    } catch (error) {
      return orgError(c, error);
    }
    await log(c, g.access, g.user, "org.entitlement.removed", toolId, {
      organisationId: c.req.param("id"),
    });
    return c.json({ ok: true });
  }
  app.post("/api/admin/orgs/:id/entitlements/remove", deleteEntitlement);
  app.delete("/api/admin/orgs/:id/entitlements/:toolId", deleteEntitlement);

  app.get("/api/admin/orgs/:id/members", async (c) => {
    const g = await guard(c, false, "accounts.orgs.view");
    if ("error" in g) return g.error;
    try {
      const members = await g.access.orgs.listMembers(c.req.param("id"));
      return c.json({
        members: members.map((member) => ({
          ...member,
          createdAt: member.createdAt.toISOString(),
        })),
      });
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/:id/members", async (c) => {
    const g = await guard(c, true, "accounts.orgs.members");
    if ("error" in g) return g.error;
    const b = await body(c);
    const email = normalizeEmail(String(b.email ?? ""));
    const role = String(b.role ?? "member");
    if (!isOrgRole(role)) {
      return c.json({ error: "INVALID_ROLE", message: "Choose owner, admin or member." }, 400);
    }
    const ctx = await g.auth.$context;
    const account = (await ctx.internalAdapter.findUserByEmail(email))?.user;
    if (!account) {
      return c.json(
        {
          error: "NOT_FOUND",
          message: "No account with that email yet. Send an invitation instead.",
        },
        404,
      );
    }
    if ((await g.access.orgs.getPrincipal(account.id)) === "employee") {
      return c.json(
        {
          error: "EMPLOYEE_ACCOUNT",
          message:
            "This person already has a LifeSmart staff account. Open a support session instead of adding them.",
        },
        409,
      );
    }
    try {
      await g.access.orgs.addMember(c.req.param("id") ?? "", account.id, role, g.user.id);
      await log(c, g.access, g.user, "org.member.added", email, {
        organisationId: c.req.param("id"),
        userId: account.id,
        role,
      });
      return c.json({ ok: true });
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/:id/members/:userId", async (c) => {
    const g = await guard(c, true, "accounts.orgs.members");
    if ("error" in g) return g.error;
    const b = await body(c);
    const userId = c.req.param("userId");
    try {
      if (b.remove === true) {
        const removed = await g.access.orgs.removeMember(c.req.param("id"), userId);
        if (!removed) return c.json({ error: "NOT_FOUND" }, 404);
        await log(c, g.access, g.user, "org.member.removed", userId, {
          organisationId: c.req.param("id"),
        });
        return c.json({ ok: true });
      }
      const role = String(b.role ?? "");
      if (!isOrgRole(role)) {
        return c.json({ error: "INVALID_ROLE", message: "Choose owner, admin or member." }, 400);
      }
      const was = (await g.access.orgs.get(c.req.param("id")))?.members.find(
        (m) => m.userId === userId,
      )?.role;
      await g.access.orgs.setMemberRole(c.req.param("id"), userId, role);
      await log(c, g.access, g.user, "org.member.role", userId, {
        organisationId: c.req.param("id"),
        from: was,
        role,
      });
      return c.json({
        ok: true,
        undo: was
          ? {
              path: `/api/admin/orgs/${c.req.param("id")}/members/${userId}`,
              body: { role: was },
            }
          : undefined,
      });
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/:id/invites", async (c) => {
    const g = await guard(c, true, "accounts.orgs.members");
    if ("error" in g) return g.error;
    const b = await body(c);
    const email = normalizeEmail(String(b.email ?? ""));
    if (!isEmail(email)) {
      return c.json({ error: "INVALID_EMAIL", message: "Enter a valid email address." }, 400);
    }
    const role = String(b.role ?? "member");
    if (!isOrgRole(role)) {
      return c.json({ error: "INVALID_ROLE", message: "Choose owner, admin or member." }, 400);
    }
    const org = await g.access.orgs.get(c.req.param("id"));
    if (!org) return c.json({ error: "NOT_FOUND" }, 404);
    try {
      const invited = await invite(c, g, org, {
        email,
        name:
          String(b.name ?? "")
            .trim()
            .slice(0, 100) || null,
        role,
      });
      if ("error" in invited && invited.error) return invited.error;
      return c.json(invited, 201);
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/:id/support", async (c) => {
    const g = await guard(c, true, "accounts.orgs.support");
    if ("error" in g) return g.error;
    const b = await body(c);
    const session = await g.auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    try {
      const opened = await g.access.orgs.openSupport({
        organisationId: c.req.param("id"),
        userId: g.user.id,
        reason: typeof b.reason === "string" ? b.reason : null,
        sessionId: session?.session.id ?? null,
        hours: typeof b.hours === "number" ? b.hours : 8,
      });
      await log(c, g.access, g.user, "org.support.opened", c.req.param("id"), {
        organisationId: c.req.param("id"),
        supportId: opened.id,
        reason: b.reason ?? null,
      });
      return c.json({ support: { id: opened.id, expiresAt: opened.expiresAt.toISOString() } });
    } catch (error) {
      return orgError(c, error);
    }
  });

  app.post("/api/admin/orgs/support/close", async (c) => {
    const g = await guard(c, true, "accounts.orgs.support");
    if ("error" in g) return g.error;
    const session = await g.auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    const { org } = await g.access.orgs.resolve(g.user.id);
    await g.access.orgs.closeSupport(g.user.id, session?.session.id ?? null);
    await log(
      c,
      g.access,
      g.user,
      "org.support.closed",
      g.user.email,
      org ? { organisationId: org.id } : {},
    );
    return c.json({ ok: true });
  });
}
