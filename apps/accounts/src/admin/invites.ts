import { restoreInvite } from "../orgs/undo";
import type { AdminApp, AdminRouteCtx, GuardOk } from "./context";

import { daysOf, invalidNote, noteOf } from "../invites/note";
import { emailEnabled } from "../email";
import { isBatched } from "./internal";
import { isOrgRole, isOrgRuleError } from "../orgs";
import { inviteToOrg } from "../orgs/people";
import { resolveInviteTtlSeconds } from "../onboarding-flow";
import { hashInviteToken, isEmail, newInviteToken, normalizeEmail } from "../access";
import { encodeListCursor, pageQuery } from "./context";
import { parseEmployeeType, parseJobTitle } from "../staff";
import {
  actorAccessLevel,
  actorIsFullAdmin,
  actorIsOwner,
  guardRoleAssignment,
  parseAccessLevel,
  parseRoleIds,
  withAccessLevel,
} from "../rbac";

/** The access levels and roles an invitation asks for. */
export function inviteRoles(b: Record<string, unknown>): string[] {
  const level = parseAccessLevel(b.accessLevel ?? b.access_level);
  const roles = parseRoleIds(b.roleIds ?? b.roles) ?? [];
  return level ? withAccessLevel(roles, level) : roles;
}

/** Why this person may not invite someone with these roles. Asks the database once. */
export async function roleGuard({ access, effective }: GuardOk) {
  const actor = { ...effective, effective: effective.permissionsClaim ?? effective.permissions };
  const [adminCount, ownerCount] = await Promise.all([access.countAdmins(), access.countOwners()]);
  return (email: string, roleIds: string[]) =>
    guardRoleAssignment({
      email,
      nextRoleIds: roleIds,
      previousRoleIds: [],
      adminCount,
      ownerCount,
      actorIsAdmin: actorIsFullAdmin(actor),
      actorIsOwner: actorIsOwner(actor),
      actorLevel: actorAccessLevel(effective),
    })?.error ?? null;
}

const STATUSES = ["pending", "accepted", "expired", "revoked"] as const;

export function registerInviteRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body, send, publicInvite } = ctx;
  // ---- invites
  app.get("/api/admin/invites", async (c) => {
    const g = await guard(c, false, "accounts.invites.view");
    if ("error" in g) return g.error;
    const { limit, cursor } = pageQuery(c);
    const q = (c.req.query("q") ?? "").trim();
    const organisationId = c.req.query("organisation") || null;
    const status = STATUSES.find((s) => s === c.req.query("status")) ?? null;
    const [rows, counts] = await Promise.all([
      g.access.listInvites(limit + 1, cursor, q, { status, organisationId }),
      g.access.countInvites(q, organisationId),
    ]);
    const nextCursor =
      rows.length > limit
        ? encodeListCursor(rows[limit - 1]!.createdAt, rows[limit - 1]!.id)
        : null;
    return c.json({ invites: rows.slice(0, limit).map(publicInvite), nextCursor, counts });
  });

  app.post("/api/admin/invites", async (c) => {
    const b = await body(c);
    const orgId = String(b.organisationId ?? "");
    const g = await guard(c, true, orgId ? "accounts.orgs.members" : "accounts.invites.send");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env))
      return c.json(
        {
          error: "EMAIL_DISABLED",
          message:
            "Email is not set up here, so nothing was sent. Copy the link and send it yourself.",
        },
        503,
      );
    const email = normalizeEmail(String(b.email ?? ""));
    const name =
      String(b.name ?? "")
        .trim()
        .slice(0, 100) || null;
    const problem = invalidNote(b);
    if (problem) return c.json({ error: "INVALID", ...problem }, 400);
    const extra = { message: noteOf(b), validDays: daysOf(b) };
    if (orgId) {
      if (!isEmail(email))
        return c.json({ error: "INVALID_EMAIL", message: "Enter a valid email address." }, 400);
      const role = String(b.role ?? "member");
      if (!isOrgRole(role))
        return c.json({ error: "INVALID_ROLE", message: "Choose owner, admin or member." }, 400);
      const org = await g.access.orgs.get(orgId);
      if (!org)
        return c.json({ error: "NOT_FOUND", message: "We do not know that organisation." }, 404);
      const { message, validDays: days } = extra;
      const person = { email, name, role, message, days, bulk: isBatched(c.req.raw) };
      const mail = { env: c.env, access: g.access, auth: g.auth, fetch: deps.fetch };
      try {
        const ip = c.req.header("cf-connecting-ip") ?? null;
        const out = await inviteToOrg(mail, g.user, org, person, ip);
        if ("error" in out) return c.json({ error: out.error, message: out.message }, out.status);
        return c.json({ invite: publicInvite(out.invite) }, 201);
      } catch (error) {
        if (!isOrgRuleError(error)) throw error;
        return c.json({ error: error.code, message: error.message }, 409);
      }
    }
    const jobTitle = parseJobTitle(b.jobTitle ?? b.job_title);
    const employeeType = parseEmployeeType(b.employeeType ?? b.employee_type ?? b.type);
    if (jobTitle === undefined)
      return c.json({ error: "INVALID_TITLE", message: "Enter a shorter job title." }, 400);
    if (employeeType === undefined)
      return c.json(
        {
          error: "INVALID_TYPE",
          message: "Choose intern, full-time, part-time, fractional or contractor.",
        },
        400,
      );
    if (!isEmail(email))
      return c.json({ error: "INVALID_EMAIL", message: "Enter a valid email address." }, 400);
    const ctx = await g.auth.$context;
    if (await ctx.internalAdapter.findUserByEmail(email)) {
      return c.json(
        { error: "USER_EXISTS", message: "That email already has a LifeSmart account." },
        409,
      );
    }
    const token = newInviteToken();
    const requested = inviteRoles(b);
    const blockedInvite = (await roleGuard(g))(email, requested);
    if (blockedInvite) {
      return c.json({ error: "FORBIDDEN", message: blockedInvite }, 403);
    }
    if (requested.length) {
      const known = new Set((await g.access.listRoles()).map((r) => r.id));
      if (requested.some((id) => !known.has(id))) {
        return c.json(
          {
            error: "INVALID_ROLES",
            message: "One of those roles has gone. Refresh the page and choose again.",
          },
          400,
        );
      }
    }
    const ttl = await resolveInviteTtlSeconds(g.access, extra.validDays);
    const invite = await g.access.createInvite({
      email,
      name,
      invitedBy: g.user.id,
      tokenHash: await hashInviteToken(token),
      expiresAt: new Date(Date.now() + ttl * 1000),
      jobTitle,
      employeeType,
      roleIds: requested,
      ...extra,
    });
    await log(c, g.access, g.user, "invite.created", email, {
      inviteId: invite.id,
      jobTitle,
      employeeType,
      roleIds: requested,
    });
    try {
      await send(c, g.access, g.user, email, name, token, invite.id, null, extra);
    } catch {
      return c.json(
        {
          error: "EMAIL_FAILED",
          message: "The invitation is saved, but the email didn't send. Press Resend.",
          invite: publicInvite(invite),
        },
        502,
      );
    }
    return c.json({ invite: publicInvite(invite) }, 201);
  });

  app.post("/api/admin/invites/:id/resend", async (c) => {
    const g = await guard(c, true, "accounts.invites.send");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env)) return c.json({ error: "EMAIL_DISABLED" }, 503);
    const token = newInviteToken();
    const was = await g.access.getInvite(c.req.param("id"));
    const ttl = await resolveInviteTtlSeconds(g.access, was?.validDays);
    const invite = await g.access.refreshInvite(
      c.req.param("id"),
      await hashInviteToken(token),
      new Date(Date.now() + ttl * 1000),
    );
    if (!invite)
      return c.json(
        {
          error: "NOT_FOUND",
          message: "That invitation was already accepted or cancelled. Refresh the page.",
        },
        404,
      );
    const { organisationId } = invite;
    await log(c, g.access, g.user, "invite.resent", invite.email, {
      inviteId: invite.id,
      ...(organisationId ? { organisationId } : {}),
    });
    try {
      const org = organisationId ? await g.access.orgs.get(organisationId) : null;
      await send(c, g.access, g.user, invite.email, invite.name, token, invite.id, org, invite);
    } catch {
      return c.json({ error: "EMAIL_FAILED", message: "The email didn't send. Try again." }, 502);
    }
    return c.json({ invite: publicInvite(invite) });
  });

  app.post("/api/admin/invites/:id/revoke", async (c) => {
    const g = await guard(c, true, "accounts.invites.revoke");
    if ("error" in g) return g.error;
    const invite = await g.access.revokeInvite(c.req.param("id"));
    if (!invite)
      return c.json(
        {
          error: "NOT_FOUND",
          message: "That invitation was already accepted or cancelled. Refresh the page.",
        },
        404,
      );
    await log(c, g.access, g.user, "invite.revoked", invite.email, {
      inviteId: invite.id,
      ...(invite.organisationId ? { organisationId: invite.organisationId } : {}),
    });
    return c.json({
      invite: publicInvite(invite),
      undo: { path: `/api/admin/invites/${invite.id}/restore` },
    });
  });

  app.post("/api/admin/invites/:id/restore", async (c) => {
    const g = await guard(c, true, "accounts.invites.revoke");
    if ("error" in g) return g.error;
    const invite = await restoreInvite(deps.sql(c.env), c.req.param("id"));
    if (!invite) {
      const message = "It is too late to undo that. Invite them again.";
      return c.json({ error: "NOT_FOUND", message }, 404);
    }
    await log(c, g.access, g.user, "invite.restored", String(invite.email), {
      inviteId: invite.id,
      ...(invite.organisation_id ? { organisationId: invite.organisation_id } : {}),
    });
    return c.json({ ok: true });
  });
}
