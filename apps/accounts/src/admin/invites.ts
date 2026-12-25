import { restoreInvite } from "../orgs/undo";
import type { AdminApp, AdminRouteCtx } from "./context";

import { emailEnabled } from "../email";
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

export function registerInviteRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body, send, publicInvite } = ctx;
  // ---- invites
  app.get("/api/admin/invites", async (c) => {
    const g = await guard(c, false, "accounts.invites.view");
    if ("error" in g) return g.error;
    const { limit, cursor } = pageQuery(c);
    const rows = await g.access.listInvites(limit + 1, cursor, (c.req.query("q") ?? "").trim());
    const nextCursor =
      rows.length > limit
        ? encodeListCursor(rows[limit - 1]!.createdAt, rows[limit - 1]!.id)
        : null;
    return c.json({ invites: rows.slice(0, limit).map(publicInvite), nextCursor });
  });

  app.post("/api/admin/invites", async (c) => {
    const g = await guard(c, true, "accounts.invites.send");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env))
      return c.json({ error: "EMAIL_DISABLED", message: "Email sending isn't configured." }, 503);
    const b = await body(c);
    const email = normalizeEmail(String(b.email ?? ""));
    const name =
      String(b.name ?? "")
        .trim()
        .slice(0, 100) || null;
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
    const accessLevel = parseAccessLevel(b.accessLevel ?? b.access_level);
    let requested = parseRoleIds(b.roleIds ?? b.roles) ?? [];
    if (accessLevel) requested = withAccessLevel(requested, accessLevel);
    const actorLevel = actorAccessLevel(g.effective);
    const actorOwner = actorIsOwner({
      ...g.effective,
      effective: g.effective.permissionsClaim ?? g.effective.permissions,
    });
    const actorAdmin = actorIsFullAdmin({
      ...g.effective,
      effective: g.effective.permissionsClaim ?? g.effective.permissions,
    });
    const blockedInvite = guardRoleAssignment({
      email: email,
      nextRoleIds: requested,
      previousRoleIds: [],
      adminCount: await g.access.countAdmins(),
      ownerCount: await g.access.countOwners(),
      actorIsAdmin: actorAdmin,
      actorIsOwner: actorOwner,
      actorLevel,
    });
    if (blockedInvite) {
      return c.json({ error: "FORBIDDEN", message: blockedInvite.error }, 403);
    }
    if (requested.length) {
      const known = new Set((await g.access.listRoles()).map((r) => r.id));
      if (requested.some((id) => !known.has(id))) {
        return c.json(
          { error: "INVALID_ROLES", message: "One of those roles doesn't exist." },
          400,
        );
      }
    }
    const ttl = await resolveInviteTtlSeconds(g.access);
    const invite = await g.access.createInvite({
      email,
      name,
      invitedBy: g.user.id,
      tokenHash: await hashInviteToken(token),
      expiresAt: new Date(Date.now() + ttl * 1000),
      jobTitle,
      employeeType,
      roleIds: requested,
    });
    await log(c, g.access, g.user, "invite.created", email, {
      inviteId: invite.id,
      jobTitle,
      employeeType,
      roleIds: requested,
    });
    try {
      await send(c, g.access, g.user, email, name, token, invite.id);
    } catch {
      return c.json(
        {
          error: "EMAIL_FAILED",
          message: "Invite saved, but the email didn't send. Try Resend.",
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
    const ttl = await resolveInviteTtlSeconds(g.access);
    const invite = await g.access.refreshInvite(
      c.req.param("id"),
      await hashInviteToken(token),
      new Date(Date.now() + ttl * 1000),
    );
    if (!invite)
      return c.json({ error: "NOT_FOUND", message: "That invite was accepted or revoked." }, 404);
    const { organisationId } = invite;
    await log(c, g.access, g.user, "invite.resent", invite.email, {
      inviteId: invite.id,
      ...(organisationId ? { organisationId } : {}),
    });
    try {
      const org = organisationId ? await g.access.orgs.get(organisationId) : null;
      await send(c, g.access, g.user, invite.email, invite.name, token, invite.id, org);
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
      return c.json({ error: "NOT_FOUND", message: "That invite was accepted or revoked." }, 404);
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
