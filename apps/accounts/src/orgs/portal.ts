import { waysOn } from "../sign-in-ways";
import { m, plural, t } from "../i18n";
import {
  type AccessStore,
  hashInviteToken,
  isEmail,
  newInviteToken,
  normalizeEmail,
} from "../access";
import { isFresh, STEP_UP_REQUIRED } from "../account/step-up";
import { csvFile } from "../admin/context";
import type { Auth } from "../auth";
import type { Sql } from "../db";
import { emailEnabled } from "../email";
import { checkWording } from "../email-wording";
import { readJson } from "../lib/http";
import { resolveInviteTtlSeconds } from "../onboarding-flow";
import { clientIp } from "../rate-limit";
import type { App, Ctx, Shared } from "../routes/context";
import { TENANT_TOOLS } from "../../../../packages/permissions/src/index";
import { imageType, isColour, LOGO_MAX_BYTES, removeLogo, saveLogo } from "./brand";
import type { OrgDetail, OrgRole } from "./core";
import {
  isOrgRole,
  isOrgRuleError,
  isSignupPolicy,
  normalizeOrgDomain,
  OrgRuleError,
  toolLabel,
} from "./core";
import { acceptPolicies } from "../governance/policies";
import { domainSnapshot, restoreDomain, restoreInvite } from "./undo";
import { hasRecord } from "./domains";
import { historyCsv, orgHistory } from "./history";
import { registerBillingApi } from "../billing/routes";
import { registerDirectoryApi } from "./portal-directory";
import type { Actor } from "./people";
import { inviteToOrg, sendOrgInvite } from "./people";
import type { RequestKind } from "./requests";
import { askLifeSmart, decideAccess, REQUEST_KINDS } from "./requests";
import { assertSeats } from "./seats";
import { inNetworks, isNetwork, type OrgSecurity, readSecurity, NO_RULES } from "./security";

export const CONTACT_KINDS = {
  main: m("Main contact"),
  billing: m("Billing"),
  privacy: m("Data protection"),
  safeguarding: m("Safeguarding lead"),
} as const;
export type ContactKind = keyof typeof CONTACT_KINDS;
export interface Contact {
  name: string | null;
  email: string | null;
  phone: string | null;
}
export type Contacts = Partial<Record<ContactKind, Contact>>;

export const TRUST_ACCESS = ["none", "view", "manage"] as const;
export type TrustAccess = (typeof TRUST_ACCESS)[number];

/** Emails an organisation may word for itself. */
export const ORG_WORDINGS = ["invite", "invite_reminder", "org_welcome"] as const;

/** Someone in an organisation's portal, and what they may do there. */
export interface Portal {
  org: OrgDetail;
  /** "manager": looks after one or more groups and sees only those. */
  role: "owner" | "admin" | "manager";
  /** Set when they are here because their trust looks after this organisation. */
  trust: { id: string; name: string; slug: string } | null;
  /** May change things. A trust can be limited to looking. */
  manage: boolean;
  /** May change who the owners are, and the security rules. */
  owner: boolean;
  /** Groups a manager looks after. */
  groups: string[];
  settings: {
    displayName: string | null;
    colour: string | null;
    replyTo: string | null;
    contacts: Contacts;
    security: OrgSecurity;
    trustAccess: TrustAccess;
  };
}

/** Finds the organisation by id or web name, if this person has any business in its portal. */
export async function openPortal(
  sql: Sql,
  access: AccessStore,
  userId: string,
  key: string,
): Promise<Portal | null> {
  const [row] = await sql.query(
    `SELECT o.id, o.display_name, o.brand_colour, o.reply_to, o.contacts, o.security, o.trust_access,
       m.role, p.id AS trust_id, p.name AS trust_name, p.slug AS trust_slug, pm.role AS trust_role,
       ARRAY(SELECT g.group_id FROM organisation_group_member g
             WHERE g.organisation_id = o.id AND g.user_id = $1 AND g.manager) AS groups
     FROM organisation o
     LEFT JOIN organisation_member m ON m.organisation_id = o.id AND m.user_id = $1
     LEFT JOIN organisation p ON p.id = o.parent_id AND p.status = 'active' AND p.kind <> 'internal'
     LEFT JOIN organisation_member pm ON pm.organisation_id = p.id AND pm.user_id = $1
       AND pm.role IN ('owner', 'admin') AND o.trust_access <> 'none'
     WHERE (o.id = $2 OR o.slug = $2) AND o.status = 'active' AND o.kind <> 'internal'`,
    [userId, key],
  );
  if (!row) return null;
  const own = row.role === "owner" || row.role === "admin" ? (row.role as "owner" | "admin") : null;
  const viaTrust = (row.trust_role as "owner" | "admin" | null) ?? null;
  const groups = row.groups as string[];
  const role = own ?? viaTrust ?? (row.role && groups.length ? "manager" : null);
  if (!role) return null;
  const org = await access.orgs.get(String(row.id));
  if (!org) return null;
  const manage = Boolean(own) || (Boolean(viaTrust) && row.trust_access === "manage");
  return {
    org,
    role,
    trust:
      !own && viaTrust
        ? { id: String(row.trust_id), name: String(row.trust_name), slug: String(row.trust_slug) }
        : null,
    manage,
    owner: manage && role === "owner",
    groups,
    settings: {
      displayName: (row.display_name as string | null) ?? null,
      colour: (row.brand_colour as string | null) ?? null,
      replyTo: (row.reply_to as string | null) ?? null,
      contacts: (row.contacts ?? {}) as Contacts,
      security: readSecurity(row.security),
      trustAccess: row.trust_access as TrustAccess,
    },
  };
}

/** Reads contacts from a form. Fields are named "billing.email" and so on. */
export function readContacts(
  b: Record<string, unknown>,
): { contacts: Contacts } | { field: string; message: string } {
  const contacts: Contacts = {};
  for (const kind of Object.keys(CONTACT_KINDS) as ContactKind[]) {
    const part = (name: string, max: number) =>
      String(b[`${kind}.${name}`] ?? "")
        .trim()
        .slice(0, max) || null;
    const contact = {
      name: part("name", 100),
      email: part("email", 254)?.toLowerCase() ?? null,
      phone: part("phone", 30),
    };
    if (contact.email && !isEmail(contact.email)) {
      return {
        field: `${kind}.email`,
        message: t("Enter an email address like name@school.org.uk."),
      };
    }
    if (contact.phone && !/^[+()\d\s-]{6,30}$/.test(contact.phone)) {
      return { field: `${kind}.phone`, message: t("Enter a phone number.") };
    }
    if (contact.name || contact.email || contact.phone) contacts[kind] = contact;
  }
  return { contacts };
}

type Text = string | null;
const text = (value: unknown, max: number): Text =>
  (typeof value === "string" ? value.trim().slice(0, max) : "") || null;

/** Checks a security form. `ip` is who is asking, so nobody locks themselves out. */
export function readSecurityForm(
  b: Record<string, unknown>,
  ip: string,
  /** What is saved now. Single sign-on has its own page, and a way this environment does not offer is not on the form. */
  before: OrgSecurity = NO_RULES,
  on: { microsoft: boolean; code: boolean } = { microsoft: true, code: true },
): { security: OrgSecurity } | { field: string; message: string } {
  const number = (field: string, min: number, max: number, unit: string) => {
    const raw = b[field];
    if (raw == null || raw === "") return { value: null };
    const value = Number(raw);
    return Number.isInteger(value) && value >= min && value <= max
      ? { value }
      : { field, message: t`Enter a whole number of ${unit} from ${min} to ${max}.` };
  };
  const maxHours = number("maxHours", 1, 720, t("hours"));
  if ("message" in maxHours) return maxHours as { field: string; message: string };
  const idleMinutes = number("idleMinutes", 15, 20160, t("minutes"));
  if ("message" in idleMinutes) return idleMinutes as { field: string; message: string };
  const passwordMin = number("passwordMin", 12, 64, t("characters"));
  if ("message" in passwordMin) return passwordMin as { field: string; message: string };
  const networks = String(b.networks ?? "")
    .split(/[\s,]+/)
    .filter(Boolean);
  const wrong = networks.find((n) => !isNetwork(n));
  if (wrong) {
    return { field: "networks", message: t`"${wrong}" is not an address or range we can use.` };
  }
  if (networks.length > 50) return { field: "networks", message: t("Use 50 lines or fewer.") };
  if (networks.length && !inNetworks(ip, networks)) {
    return {
      field: "networks",
      message: t`Your own address, ${ip}, is not in this list. Saving it would sign you out.`,
    };
  }
  const password = b.password !== false;
  const google = b.google !== false;
  const microsoft = typeof b.microsoft === "boolean" ? b.microsoft : google && before.microsoft;
  const code = typeof b.code === "boolean" ? b.code : password && before.code;
  if (!password && !google && !(microsoft && on.microsoft) && !(code && on.code)) {
    return {
      field: "google",
      message: t("Keep at least one of these on. Someone without a passkey could not sign in."),
    };
  }
  return {
    security: {
      requireMfa: b.requireMfa === true,
      maxHours: maxHours.value,
      idleMinutes: idleMinutes.value,
      passwordMin: passwordMin.value,
      networks,
      password,
      google,
      microsoft,
      code,
      sso: before.sso,
      schools: b.schools === true,
    },
  };
}

const api = (g: Guarded) => `/api/orgs/${g.portal.org.id}`;
const GROUP_KINDS = ["department", "team", "class", "year"];
/** One change is one click or one form, so this is far above what a person does by hand. */
const CHANGES_PER_MINUTE = 60;
const MAX_INVITES = 50;

export type Guarded = {
  portal: Portal;
  actor: Actor;
  auth: Auth;
  access: AccessStore;
  sql: Sql;
  ip: string;
  /** Records it in the organisation's own history. */
  audit: (action: string, target: string, detail?: Record<string, unknown>) => Promise<unknown>;
};

type Need = "manage" | "owner" | "groups";
type Handler = (c: Ctx, g: Guarded, b: Record<string, unknown>) => Promise<Response>;
/** Adds one change to the portal's API. `fresh`: only straight after proving who they are. */
export type Change = (path: string, need: Need, handler: Handler, fresh?: boolean) => unknown;

export function registerOrgApi(app: App, { deps, selfAccess }: Shared) {
  async function guard(c: Ctx, need: Need, fresh = false): Promise<Guarded | Response> {
    c.header("cache-control", "no-store");
    if (c.req.header("origin") !== new URL(c.env.ACCOUNTS_URL).origin) {
      return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    }
    const auth = deps.auth(c.env);
    const found = await auth.api.getSession({
      headers: c.req.raw.headers,
      query: { disableCookieCache: true },
    });
    if (!found) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const { user, session } = found;
    const access = deps.access(c.env);
    const sql = deps.sql(c.env);
    const [portal, { mfa }] = await Promise.all([
      openPortal(sql, access, user.id, c.req.param("id") ?? ""),
      selfAccess(c.env, user),
    ]);
    if (!portal)
      return c.json({ error: "NOT_FOUND", message: t("That page does not exist.") }, 404);
    if (mfa.state === "blocked") {
      const message = t(
        "Your organisation needs two-step sign-in. Set it up under Security first.",
      );
      return c.json({ error: "MFA_REQUIRED", message }, 403);
    }
    const allowed =
      need === "groups"
        ? portal.manage || portal.role === "manager"
        : need === "owner"
          ? portal.owner
          : portal.manage;
    if (!allowed) {
      const message = portal.trust
        ? t("Your trust can look at this organisation but not change it.")
        : t("Only an owner can do that.");
      return c.json({ error: "FORBIDDEN", message }, 403);
    }
    if (fresh && !(await isFresh(sql, session))) return c.json(STEP_UP_REQUIRED, 403);
    if ((await access.countRecentActions(user.id, 60)) >= CHANGES_PER_MINUTE) {
      const message = t("Too many changes at once. Wait a minute.");
      return c.json({ error: "RATE_LIMITED", message }, 429);
    }
    const ip = clientIp(c.req.raw.headers);
    return {
      portal,
      actor: { id: user.id, email: user.email, name: user.name },
      auth,
      access,
      sql,
      ip,
      audit: (action, target, detail) =>
        access.audit({
          actorId: user.id,
          actorEmail: user.email,
          action,
          target,
          detail: {
            organisationId: portal.org.id,
            ...(portal.trust ? { trust: portal.trust.name } : {}),
            ...detail,
          },
          ip: c.req.header("cf-connecting-ip") ?? null,
        }),
    };
  }

  const bad = (c: Ctx, field: string, message: string) =>
    c.json({ error: "INVALID", field, message }, 400);
  const refused = (c: Ctx, error: unknown) => {
    if (!isOrgRuleError(error)) throw error;
    const status = error.code === "NOT_FOUND" ? 404 : error.code === "SEAT_LIMIT" ? 409 : 400;
    return c.json({ error: error.code, message: error.message }, status);
  };

  /** Every change goes through here: who, may they, is it recent, then what the rules say. */
  const change: Change = (path, need, handler, fresh = false) =>
    app.post(`/api/orgs/:id/${path}`, async (c) => {
      const g = await guard(c, need, fresh);
      if (g instanceof Response) return g;
      const raw = (c.req.header("content-type") ?? "").startsWith("image/");
      try {
        return await handler(c, g, raw ? {} : await readJson(c));
      } catch (error) {
        return refused(c, error);
      }
    });
  const mailDeps = (c: Ctx, g: Guarded) => ({
    env: c.env,
    sql: g.sql,
    access: g.access,
    auth: g.auth,
    fetch: deps.fetch,
  });
  const memberOf = (g: Guarded, userId: string) => {
    const member = g.portal.org.members.find((m) => m.userId === userId);
    if (!member) throw new OrgRuleError("NOT_FOUND", t("They are not in this organisation."));
    return member;
  };
  const ownerOnly = (g: Guarded) => {
    if (!g.portal.owner) {
      throw new OrgRuleError("OWNER_ONLY", t("Only an owner can add, change or remove owners."));
    }
  };

  // ---- People
  change("invites", "manage", async (c, g, b) => {
    const role = String(b.role ?? "member");
    if (!isOrgRole(role)) return bad(c, "role", t("Choose owner, admin or member."));
    if (role === "owner") ownerOnly(g);
    const list = String(b.emails ?? "")
      .split(/[\s,;]+/)
      .filter(Boolean)
      .map(normalizeEmail);
    const emails = [...new Set(list)];
    if (!emails.length) return bad(c, "emails", t("Enter at least one email address."));
    if (emails.length > MAX_INVITES) {
      return bad(c, "emails", t`Invite up to ${MAX_INVITES} people at a time.`);
    }
    const wrong = emails.find((email) => !isEmail(email));
    if (wrong) return bad(c, "emails", t`"${wrong}" is not an email address.`);
    let sent = 0;
    const problems: string[] = [];
    for (const email of emails) {
      const person = { email, name: emails.length === 1 ? text(b.name, 100) : null, role };
      let out: Awaited<ReturnType<typeof inviteToOrg>> | null = null;
      try {
        out = await inviteToOrg(mailDeps(c, g), g.actor, g.portal.org, person, g.ip);
      } catch (error) {
        // Out of seats: the rest would fail the same way.
        if (!isOrgRuleError(error)) throw error;
        problems.push(error.message);
        break;
      }
      if ("error" in out) problems.push(out.message);
      else sent += 1;
    }
    if (!sent) return c.json({ error: "NOT_INVITED", message: problems.join(" ") }, 409);
    const said = t`${plural(sent, "invitation")} sent.`;
    return c.json({ ok: true, sent, problems, said: [said, ...problems].join(" ") }, 201);
  });

  const ownInvite = (g: Guarded, id: string) => {
    const invite = g.portal.org.invites.find((i) => i.id === id);
    if (!invite)
      throw new OrgRuleError(
        "NOT_FOUND",
        t("That invitation is no longer waiting. Refresh the page."),
      );
    if (invite.role === "owner") ownerOnly(g);
    return invite;
  };
  change("invites/:invite/resend", "manage", async (c, g) => {
    const invite = ownInvite(g, c.req.param("invite")!);
    if (!emailEnabled(c.env)) {
      return c.json({ error: "EMAIL_DISABLED", message: t("Email is not set up here.") }, 503);
    }
    const token = newInviteToken();
    const ttl = await resolveInviteTtlSeconds(g.access);
    const until = new Date(Date.now() + ttl * 1000);
    await g.access.refreshInvite(invite.id, await hashInviteToken(token), until);
    await g.audit("invite.resent", invite.email, { inviteId: invite.id });
    await sendOrgInvite(mailDeps(c, g), g.actor, g.portal.org, invite, token, ttl);
    return c.json({ ok: true });
  });
  change("invites/:invite/cancel", "manage", async (c, g) => {
    const invite = ownInvite(g, c.req.param("invite")!);
    await g.access.revokeInvite(invite.id);
    await g.audit("invite.revoked", invite.email, { inviteId: invite.id });
    return c.json({ ok: true, undo: { path: `${api(g)}/invites/${invite.id}/restore` } });
  });
  change("invites/:invite/restore", "manage", async (c, g) => {
    const invite = await g.access.getInvite(c.req.param("invite")!);
    if (!invite || invite.organisationId !== g.portal.org.id) {
      throw new OrgRuleError("NOT_FOUND", t("That invitation has gone. Refresh the page."));
    }
    if (invite.orgRole === "owner") ownerOnly(g);
    if (!(await restoreInvite(g.sql, invite.id))) {
      throw new OrgRuleError("NOT_FOUND", t("It is too late to undo that. Invite them again."));
    }
    await g.audit("invite.restored", invite.email, { inviteId: invite.id });
    return c.json({ ok: true });
  });

  change("members/:user", "manage", async (c, g, b) => {
    const { org } = g.portal;
    const member = memberOf(g, c.req.param("user")!);
    const role = String(b.role ?? "") as OrgRole;
    if (!isOrgRole(role)) return bad(c, "role", t("Choose owner, admin or member."));
    if (role === "owner" || member.role === "owner") ownerOnly(g);
    lastOwner(org, member, role);
    if (role !== "member" && member.role === "member") {
      // Admins can open every tool, which can take seats on ones shared with only some people.
      const added = org.entitlements
        .filter((e) => e.restricted)
        .map((e) => ({ toolId: e.toolId, users: [member.userId] }));
      await assertSeats(g.sql, org, added);
    }
    await g.access.orgs.setMemberRole(org.id, member.userId, role);
    await g.audit("org.member.role", member.email ?? member.userId, {
      userId: member.userId,
      from: member.role,
      role,
    });
    return c.json({
      ok: true,
      undo: { path: `${api(g)}/members/${member.userId}`, body: { role: member.role } },
    });
  });
  change("members/:user/remove", "manage", async (c, g) => {
    const { org } = g.portal;
    const member = memberOf(g, c.req.param("user")!);
    if (member.role === "owner") ownerOnly(g);
    lastOwner(org, member, null);
    await g.access.orgs.removeMember(org.id, member.userId);
    await g.audit("org.member.removed", member.email ?? member.userId, { userId: member.userId });
    return c.json({ ok: true, ...(member.userId === g.actor.id ? { next: "/" } : {}) });
  });

  // ---- Groups
  const readGroup = async (c: Ctx, g: Guarded, b: Record<string, unknown>, id?: string) => {
    const name = text(b.name, 80);
    if (!name) return bad(c, "name", t("Enter a name."));
    const kind = String(b.kind ?? "");
    if (!GROUP_KINDS.includes(kind)) return bad(c, "kind", t("Choose what kind of group it is."));
    const parentId = text(b.parentId, 100);
    const rows = await g.sql.query(
      `SELECT id, parent_id, lower(name) AS name FROM organisation_group WHERE organisation_id = $1`,
      [g.portal.org.id],
    );
    if (rows.some((r) => r.name === name.toLowerCase() && r.id !== id)) {
      return bad(c, "name", t("There is already a group with that name."));
    }
    if (parentId) {
      const parent = rows.find((r) => r.id === parentId);
      if (!parent || parentId === id) return bad(c, "parentId", t("Choose another group."));
      if (parent.parent_id || rows.some((r) => id && r.parent_id === id)) {
        return bad(c, "parentId", t("Groups can only go one level deep."));
      }
    }
    return { name, kind, parentId };
  };
  const groupFor = async (g: Guarded, id: string) => {
    const [group] = await g.sql.query(
      `SELECT id, name FROM organisation_group WHERE id = $1 AND organisation_id = $2`,
      [id, g.portal.org.id],
    );
    if (!group || (!g.portal.manage && !g.portal.groups.includes(id))) {
      throw new OrgRuleError("NOT_FOUND", t("That group does not exist."));
    }
    return { id, name: String(group.name) };
  };
  change("groups", "manage", async (c, g, b) => {
    const group = await readGroup(c, g, b);
    if (group instanceof Response) return group;
    const id = crypto.randomUUID();
    await g.sql.query(
      `INSERT INTO organisation_group (id, organisation_id, parent_id, kind, name)
       VALUES ($1, $2, $3, $4, $5)`,
      [id, g.portal.org.id, group.parentId, group.kind, group.name],
    );
    await g.audit("org.group.created", group.name, { groupId: id, kind: group.kind });
    return c.json({ ok: true, next: `/org/${g.portal.org.slug}/groups/${id}` }, 201);
  });
  change("groups/:group", "manage", async (c, g, b) => {
    const { id } = await groupFor(g, c.req.param("group")!);
    const group = await readGroup(c, g, b, id);
    if (group instanceof Response) return group;
    if (group.parentId) {
      const [covered, people] = await Promise.all([
        g.sql.query(
          `SELECT tool_id FROM organisation_tool_access WHERE group_id = $1 AND organisation_id = $2`,
          [group.parentId, g.portal.org.id],
        ),
        g.sql.query(`SELECT user_id FROM organisation_group_member WHERE group_id = $1`, [id]),
      ]);
      const users = people.map((r) => String(r.user_id));
      await assertSeats(
        g.sql,
        g.portal.org,
        covered.map((r) => ({ toolId: String(r.tool_id), users })),
      );
    }
    await g.sql.query(
      `UPDATE organisation_group SET name = $2, kind = $3, parent_id = $4 WHERE id = $1`,
      [id, group.name, group.kind, group.parentId],
    );
    await g.audit("org.group.updated", group.name, { groupId: id });
    return c.json({ ok: true });
  });
  change("groups/:group/remove", "manage", async (c, g) => {
    const group = await groupFor(g, c.req.param("group")!);
    await g.sql.query(`DELETE FROM organisation_group WHERE id = $1`, [group.id]);
    await g.audit("org.group.removed", group.name, { groupId: group.id });
    return c.json({ ok: true, next: `/org/${g.portal.org.slug}/groups` });
  });
  change("groups/:group/people", "groups", async (c, g, b) => {
    const group = await groupFor(g, c.req.param("group")!);
    const users = (Array.isArray(b.userIds) ? b.userIds : []).map(String).slice(0, 500);
    if (!users.length) return bad(c, "userIds", t("Choose at least one person."));
    for (const id of users) memberOf(g, id);
    const tools = await g.sql.query(
      `SELECT DISTINCT a.tool_id FROM organisation_tool_access a
       JOIN organisation_group g ON a.group_id IN (g.id, g.parent_id) WHERE g.id = $1`,
      [group.id],
    );
    await assertSeats(
      g.sql,
      g.portal.org,
      tools.map((r) => ({ toolId: String(r.tool_id), users })),
    );
    await g.sql.query(
      `INSERT INTO organisation_group_member (group_id, organisation_id, user_id)
       SELECT $1, $2, unnest($3::text[]) ON CONFLICT DO NOTHING`,
      [group.id, g.portal.org.id, users],
    );
    await g.audit("org.group.people_added", group.name, { groupId: group.id, count: users.length });
    return c.json({ ok: true });
  });
  change("groups/:group/people/:user", "groups", async (c, g, b) => {
    const group = await groupFor(g, c.req.param("group")!);
    const member = memberOf(g, c.req.param("user")!);
    const who = member.email ?? member.userId;
    if (b.remove === true) {
      if (!g.portal.manage && member.userId === g.actor.id) {
        throw new OrgRuleError("INVALID", t("Ask an admin to take you out of a group you manage."));
      }
      await g.sql.query(
        `DELETE FROM organisation_group_member WHERE group_id = $1 AND user_id = $2`,
        [group.id, member.userId],
      );
      await g.audit("org.group.person_removed", who, { group: group.name });
      return c.json({
        ok: true,
        undo: { path: `${api(g)}/groups/${group.id}/people`, body: { userIds: [member.userId] } },
      });
    }
    if (!g.portal.manage) {
      throw new OrgRuleError("INVALID", t("Only an admin can choose who manages a group."));
    }
    await g.sql.query(
      `UPDATE organisation_group_member SET manager = $3 WHERE group_id = $1 AND user_id = $2`,
      [group.id, member.userId, b.manager === true],
    );
    await g.audit("org.group.manager", who, { group: group.name, manager: b.manager === true });
    return c.json({
      ok: true,
      undo: {
        path: `${api(g)}/groups/${group.id}/people/${member.userId}`,
        body: { manager: b.manager !== true },
      },
    });
  });

  // ---- Tools
  change("tools/:tool/access", "manage", async (c, g, b) => {
    const { org } = g.portal;
    const toolId = c.req.param("tool")!;
    const tool = org.entitlements.find((e) => e.toolId === toolId);
    if (!tool) throw new OrgRuleError("NOT_FOUND", t("That tool is not on for your organisation."));
    const restricted = b.who === "some";
    const ids = (v: unknown) => (Array.isArray(v) ? [...new Set(v.map(String))] : []);
    const groupIds = restricted ? ids(b.groupIds) : [];
    const userIds = restricted ? ids(b.userIds) : [];
    for (const id of userIds) memberOf(g, id);
    const inGroups = await g.sql.query(
      `SELECT g.id, m.user_id FROM organisation_group g
       LEFT JOIN organisation_group k ON k.id = g.id OR k.parent_id = g.id
       LEFT JOIN organisation_group_member m ON m.group_id = k.id
       WHERE g.organisation_id = $1 AND g.id = ANY($2)`,
      [org.id, groupIds],
    );
    if (groupIds.some((id) => !inGroups.some((r) => r.id === id))) {
      throw new OrgRuleError("NOT_FOUND", t("One of those groups no longer exists."));
    }
    const users = restricted
      ? [...userIds, ...inGroups.flatMap((r) => (r.user_id ? [String(r.user_id)] : []))]
      : org.members.map((m) => m.userId);
    await assertSeats(g.sql, org, [{ toolId, users }]);
    await g.sql.transaction([
      {
        text: `UPDATE organisation_entitlement SET restricted = $3, updated_at = now()
               WHERE organisation_id = $1 AND tool_id = $2`,
        params: [org.id, toolId, restricted],
      },
      {
        text: `DELETE FROM organisation_tool_access WHERE organisation_id = $1 AND tool_id = $2`,
        params: [org.id, toolId],
      },
      {
        text: `INSERT INTO organisation_tool_access (id, organisation_id, tool_id, group_id, user_id)
               SELECT gen_random_uuid()::text, $1, $2, g, NULL FROM unnest($3::text[]) g
               UNION ALL
               SELECT gen_random_uuid()::text, $1, $2, NULL, u FROM unnest($4::text[]) u`,
        params: [org.id, toolId, groupIds, userIds],
      },
    ]);
    await g.audit("org.tool.shared", toolLabel(toolId), {
      who: restricted ? "some" : "everyone",
      groups: groupIds.length,
      people: userIds.length,
    });
    return c.json({ ok: true });
  });
  change("requests", "manage", async (c, g, b) => {
    const kind = String(b.kind ?? "") as RequestKind;
    const toolId = String(b.toolId ?? "");
    if (!REQUEST_KINDS.includes(kind) || !TENANT_TOOLS.some((t) => t.id === toolId)) {
      return c.json({ error: "INVALID", message: t("Choose a tool.") }, 400);
    }
    const seats = b.seats == null || b.seats === "" ? null : Number(b.seats);
    if (kind === "seats" && seats == null) return bad(c, "seats", t("How many seats do you need?"));
    if (seats != null && (!Number.isInteger(seats) || seats < 1 || seats > 100_000)) {
      return bad(c, "seats", t("Enter a whole number."));
    }
    const ask = { kind, toolId, seats, note: text(b.note, 1000) };
    await askLifeSmart(mailDeps(c, g), g.actor, g.portal.org, ask, g.ip);
    return c.json({ ok: true });
  });
  change("access-requests/:request", "manage", async (c, g, b) => {
    const answer = {
      approve: b.approve === true,
      reply: text(b.reply, 500),
      organisationId: g.portal.org.id,
    };
    await decideAccess(mailDeps(c, g), g.actor, c.req.param("request")!, answer, g.ip);
    return c.json({ ok: true });
  });

  // ---- Domains
  change("domains", "manage", async (c, g, b) => {
    const domain = normalizeOrgDomain(String(b.domain ?? ""));
    if (!domain) return bad(c, "domain", t("Enter a domain like oakfield.sch.uk."));
    if (PUBLIC_DOMAINS.has(domain)) {
      return bad(c, "domain", t("Anyone can have an address there, so it cannot be yours."));
    }
    if (g.portal.org.domains.length >= 20) return bad(c, "domain", t("Remove one first."));
    await g.access.orgs.addDomain(g.portal.org.id, domain);
    await g.audit("org.domain.added", domain);
    return c.json({ ok: true });
  });
  const ownDomain = (g: Guarded, name: unknown) => {
    const domain = g.portal.org.domains.find((d) => d.domain === name);
    if (!domain) throw new OrgRuleError("NOT_FOUND", t("That domain is not in your list."));
    return domain;
  };
  change("domains/check", "manage", async (c, g, b) => {
    const { domain, token, verifiedAt } = ownDomain(g, b.domain);
    if (verifiedAt) return c.json({ ok: true });
    const found = await hasRecord(domain, token ?? "", deps.fetch);
    if (!found) {
      await g.sql.query(
        `UPDATE organisation_domain SET checked_at = now() WHERE organisation_id = $1 AND domain = $2`,
        [g.portal.org.id, domain],
      );
      const message =
        found === null
          ? t("We could not look it up just now. Try again in a minute.")
          : t(
              "The record is not there yet. DNS changes can take a few hours, and we keep checking for 30 days.",
            );
      return c.json({ error: "NOT_FOUND_YET", message }, 409);
    }
    await g.access.orgs.verifyDomain(g.portal.org.id, domain, "dns");
    await g.audit("org.domain.verified", domain, { method: "dns" });
    return c.json({ ok: true });
  });
  change(
    "domains/remove",
    "manage",
    async (c, g, b) => {
      const { domain, verifiedAt } = ownDomain(g, b.domain);
      const { org } = g.portal;
      const was = await domainSnapshot(g.sql, org.id, domain);
      await g.access.orgs.removeDomain(org.id, domain);
      await g.audit("org.domain.removed", domain, was);
      const undo = { path: `${api(g)}/domains/restore`, body: { domain } };
      const left = org.domains.some((d) => d.verifiedAt && d.domain !== domain);
      if (verifiedAt && !left && org.signupPolicy === "domain") {
        await g.access.orgs.update(org.id, { signupPolicy: "invite" });
        return c.json({ ok: true, said: t("Removed. People now join by invitation."), undo });
      }
      return c.json({ ok: true, undo });
    },
    true,
  );
  change("domains/restore", "manage", async (c, g, b) => {
    const domain = String(b.domain ?? "");
    await restoreDomain(g.sql, g.portal.org.id, domain);
    await g.audit("org.domain.restored", domain);
    return c.json({ ok: true });
  });
  change("joining", "manage", async (c, g, b) => {
    const signupPolicy = String(b.signupPolicy ?? "");
    if (!isSignupPolicy(signupPolicy)) return bad(c, "signupPolicy", t("Choose who can join."));
    await g.access.orgs.update(g.portal.org.id, { signupPolicy });
    await g.audit("org.updated", "Who can join", { signupPolicy });
    return c.json({ ok: true });
  });

  // ---- Settings
  change("contacts", "manage", async (c, g, b) => {
    const read = readContacts(b);
    if ("field" in read) return bad(c, read.field, read.message);
    await g.sql.query(`UPDATE organisation SET contacts = $2::jsonb WHERE id = $1`, [
      g.portal.org.id,
      JSON.stringify(read.contacts),
    ]);
    await g.audit("org.contacts.saved", g.portal.org.name);
    return c.json({ ok: true });
  });
  change("agreement", "owner", async (c, g) => {
    if (g.portal.trust) {
      throw new OrgRuleError("INVALID", t("Only the organisation itself can agree to this."));
    }
    const done = await acceptPolicies(g.sql, g.actor, ["dpa"], "portal", g.portal.org.id);
    if (done.length) await g.audit("org.agreement.accepted", g.portal.org.name, { ids: done });
    return c.json({ ok: true });
  });
  change("trust-access", "owner", async (c, g, b) => {
    const value = String(b.trustAccess ?? "") as TrustAccess;
    if (g.portal.trust) {
      throw new OrgRuleError("INVALID", t("Only the organisation itself can change this."));
    }
    if (!TRUST_ACCESS.includes(value)) return bad(c, "trustAccess", t("Choose one."));
    await g.sql.query(`UPDATE organisation SET trust_access = $2 WHERE id = $1`, [
      g.portal.org.id,
      value,
    ]);
    await g.audit("org.trust_access", g.portal.org.name, { trustAccess: value });
    return c.json({ ok: true });
  });
  change(
    "security",
    "owner",
    async (c, g, b) => {
      const read = readSecurityForm(b, g.ip, g.portal.settings.security, waysOn(c.env));
      if ("field" in read) return bad(c, read.field, read.message);
      const before = g.portal.settings.security;
      const changed = (Object.keys(read.security) as (keyof OrgSecurity)[]).filter(
        (key) => JSON.stringify(before[key]) !== JSON.stringify(read.security[key]),
      );
      await g.sql.query(`UPDATE organisation SET security = $2::jsonb WHERE id = $1`, [
        g.portal.org.id,
        JSON.stringify(read.security),
      ]);
      await g.audit("org.security.saved", g.portal.org.name, {
        from: Object.fromEntries(changed.map((key) => [key, before[key]])),
        to: Object.fromEntries(changed.map((key) => [key, read.security[key]])),
      });
      return c.json({ ok: true });
    },
    true,
  );

  // ---- Brand
  change("brand", "manage", async (c, g, b) => {
    const colour = text(b.colour, 7)?.toLowerCase() ?? null;
    if (colour && !isColour(colour)) return bad(c, "colour", t("Enter a colour like #14616e."));
    const replyTo = text(b.replyTo, 254)?.toLowerCase() ?? null;
    if (replyTo && !isEmail(replyTo)) {
      return bad(c, "replyTo", t("Enter an email address like name@school.org.uk."));
    }
    await g.sql.query(
      `UPDATE organisation SET display_name = $2, brand_colour = $3, reply_to = $4 WHERE id = $1`,
      [g.portal.org.id, text(b.displayName, 60), colour, replyTo],
    );
    await g.audit("org.brand.saved", g.portal.org.name, { colour, replyTo });
    return c.json({ ok: true });
  });
  change("logo", "manage", async (c, g) => {
    if (Number(c.req.header("content-length") ?? 0) > LOGO_MAX_BYTES) {
      return c.json({ error: "TOO_LARGE", message: t("Use a logo smaller than 200 KB.") }, 413);
    }
    const bytes = new Uint8Array(await c.req.arrayBuffer());
    if (bytes.length > LOGO_MAX_BYTES) {
      return c.json({ error: "TOO_LARGE", message: t("Use a logo smaller than 200 KB.") }, 413);
    }
    const type = imageType(bytes);
    if (!type)
      return c.json({ error: "INVALID", message: t("Use a PNG, JPEG or WebP file.") }, 400);
    await saveLogo(g.sql, g.portal.org.id, bytes, type);
    await g.audit("org.brand.saved", g.portal.org.name, { logo: "changed" });
    return c.json({ ok: true });
  });
  change("logo/remove", "manage", async (c, g) => {
    await removeLogo(g.sql, g.portal.org.id);
    await g.audit("org.brand.saved", g.portal.org.name, { logo: "removed" });
    return c.json({ ok: true });
  });
  change("emails/:wording", "manage", async (c, g, b) => {
    const id = ORG_WORDINGS.find((w) => w === c.req.param("wording"));
    if (!id) return c.json({ error: "NOT_FOUND" }, 404);
    const words =
      b.reset === true
        ? null
        : {
            subject: String(b.subject ?? "").trim(),
            heading: String(b.heading ?? "").trim(),
            body: String(b.body ?? "").trim(),
            button: String(b.button ?? "").trim(),
          };
    const wrong = words && checkWording(id, words);
    if (wrong) return bad(c, wrong.field, wrong.message);
    await g.sql.query(
      `INSERT INTO email_wording (id, wording, organisation_id, content, created_by)
       VALUES ($1, $2, $3, $4::jsonb, $5)`,
      [
        crypto.randomUUID(),
        id,
        g.portal.org.id,
        words ? JSON.stringify(words) : null,
        g.actor.email,
      ],
    );
    await g.audit(words ? "org.email.saved" : "org.email.reset", id, { words });
    return c.json({ ok: true });
  });

  registerBillingApi(change, mailDeps);
  registerDirectoryApi(change, { bad, jobs: mailDeps });

  // ---- History
  app.post("/api/orgs/:id/history/export", async (c) => {
    const g = await guard(c, "groups", true);
    if (g instanceof Response) return g;
    if (g.portal.role === "manager") return c.json({ error: "FORBIDDEN" }, 403);
    const { rows } = await orgHistory(g.sql, g.portal, new URL(c.req.url).searchParams, 5000);
    await g.audit("org.history.exported", g.portal.org.name, { count: rows.length });
    return csvFile(c, `${g.portal.org.slug}-history.csv`, historyCsv(rows));
  });
}

function lastOwner(org: OrgDetail, member: { role: string }, next: OrgRole | null) {
  if (member.role !== "owner" || next === "owner") return;
  if (org.members.filter((m) => m.role === "owner").length > 1) return;
  throw new OrgRuleError("LAST_OWNER", t("Make someone else an owner first. There has to be one."));
}

/** Addresses anyone can get. Nobody can publish DNS there either, so this only saves time. */
const PUBLIC_DOMAINS = new Set([
  ...["gmail.com", "googlemail.com", "outlook.com", "hotmail.com", "hotmail.co.uk", "live.com"],
  ...["icloud.com", "me.com", "yahoo.com", "yahoo.co.uk", "aol.com", "proton.me", "btinternet.com"],
]);
