import type { AdminApp, AdminRouteCtx } from "./context";
import { createLink, linkUrl, listLinks, revokeLink } from "../invites/links";
import { parseEmployeeType, parseJobTitle } from "../staff";
import { invalidNote, noteOf, daysOf } from "../invites/note";
import { isOrgRole } from "../orgs";
import { parseAccessLevel } from "../rbac";
import { qrSvg } from "../qr";

/** Templates that fill in the invitation form, and links for inviting a room full of people. */
export function registerInviteToolRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body } = ctx;

  app.get("/api/admin/invites/templates", async (c) => {
    const g = await guard(c, false, ["accounts.invites.send", "accounts.orgs.members"]);
    if ("error" in g) return g.error;
    const rows = await deps.sql(c.env).query(
      `SELECT t.*, o.name AS organisation FROM invite_template t
         LEFT JOIN organisation o ON o.id = t.organisation_id ORDER BY lower(t.name)`,
    );
    return c.json({
      templates: rows.map((r) => ({
        id: r.id,
        name: r.name,
        organisationId: r.organisation_id,
        organisation: r.organisation,
        role: r.org_role,
        accessLevel: r.access_level,
        jobTitle: r.job_title,
        employeeType: r.employee_type,
        message: r.message,
        days: r.valid_days,
      })),
    });
  });

  // A template gives nobody anything: whoever sends the invitation still needs the right to.
  app.post("/api/admin/invites/templates", async (c) => {
    const g = await guard(c, true, ["accounts.invites.send", "accounts.orgs.members"]);
    if ("error" in g) return g.error;
    const b = await body(c);
    const bad = (field: string, message: string) =>
      c.json({ error: "INVALID", field, message }, 400);
    const name = String(b.name ?? "").trim();
    if (!name || name.length > 60) return bad("name", "Give it a name of 60 characters or fewer.");
    const orgId = String(b.organisationId ?? "") || null;
    if (orgId && !(await g.access.orgs.get(orgId)))
      return bad("organisationId", "We do not know that organisation.");
    const jobTitle = parseJobTitle(b.jobTitle);
    if (jobTitle === undefined) return bad("jobTitle", "Enter a shorter job title.");
    const employeeType = parseEmployeeType(b.employeeType);
    if (employeeType === undefined) return bad("employeeType", "Choose one of the types.");
    const problem = invalidNote(b);
    if (problem) return bad(problem.field, problem.message);
    const role = String(b.role ?? "member");
    if (orgId && !isOrgRole(role)) return bad("role", "Choose owner, admin or member.");
    const [saved] = await deps.sql(c.env).query(
      `INSERT INTO invite_template (id, name, organisation_id, org_role, access_level, job_title,
         employee_type, message, valid_days)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)
       ON CONFLICT (lower(name)) DO UPDATE SET name = EXCLUDED.name,
         organisation_id = EXCLUDED.organisation_id, org_role = EXCLUDED.org_role,
         access_level = EXCLUDED.access_level, job_title = EXCLUDED.job_title,
         employee_type = EXCLUDED.employee_type, message = EXCLUDED.message,
         valid_days = EXCLUDED.valid_days
       RETURNING id`,
      [
        crypto.randomUUID(),
        name,
        orgId,
        orgId ? role : null,
        orgId ? null : parseAccessLevel(b.accessLevel),
        orgId ? null : jobTitle,
        orgId ? null : employeeType,
        noteOf(b),
        daysOf(b),
      ],
    );
    await log(c, g.access, g.user, "invite.template.saved", name, { templateId: saved!.id });
    return c.json({ id: saved!.id }, 201);
  });

  app.post("/api/admin/invites/templates/:id/remove", async (c) => {
    const g = await guard(c, true, ["accounts.invites.send", "accounts.orgs.members"]);
    if ("error" in g) return g.error;
    const [gone] = await deps
      .sql(c.env)
      .query(`DELETE FROM invite_template WHERE id = $1 RETURNING id, name`, [c.req.param("id")]);
    if (!gone) return c.json({ error: "NOT_FOUND", message: "That template has gone." }, 404);
    await log(c, g.access, g.user, "invite.template.removed", String(gone.name), {
      templateId: gone.id,
    });
    return c.json({ ok: true });
  });

  app.get("/api/admin/invites/links", async (c) => {
    const g = await guard(c, false, "accounts.orgs.members");
    if ("error" in g) return g.error;
    return c.json({ links: await listLinks(deps.sql(c.env)) });
  });

  app.post("/api/admin/invites/links", async (c) => {
    const g = await guard(c, true, "accounts.orgs.members");
    if ("error" in g) return g.error;
    const b = await body(c);
    const bad = (field: string, message: string) =>
      c.json({ error: "INVALID", field, message }, 400);
    const label = String(b.label ?? "").trim();
    if (!label || label.length > 80)
      return bad("label", "Give it a name of 80 characters or fewer.");
    const org = await g.access.orgs.get(String(b.organisationId ?? ""));
    if (!org) return bad("organisationId", "Choose an organisation.");
    const maxUses = Number(b.maxUses);
    if (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > 500)
      return bad("maxUses", "Choose between 1 and 500 people.");
    const days = Number(b.days);
    if (!Number.isInteger(days) || days < 1 || days > 30)
      return bad("days", "Choose between 1 and 30 days.");
    const { id, token } = await createLink(deps.sql(c.env), {
      label,
      organisationId: org.id,
      maxUses,
      days,
      by: g.user.id,
    });
    await log(c, g.access, g.user, "invite.link.created", label, {
      linkId: id,
      organisationId: org.id,
      maxUses,
      days,
    });
    const url = linkUrl(c.env, token);
    return c.json({ id, url, qr: qrSvg(url, `QR code to join ${org.name}`) }, 201);
  });

  app.post("/api/admin/invites/links/:id/revoke", async (c) => {
    const g = await guard(c, true, "accounts.orgs.members");
    if ("error" in g) return g.error;
    const id = c.req.param("id");
    const link = await revokeLink(deps.sql(c.env), id);
    if (!link) return c.json({ error: "NOT_FOUND", message: "That link is already off." }, 404);
    await log(c, g.access, g.user, "invite.link.revoked", link.label, {
      linkId: id,
      organisationId: link.organisationId,
    });
    return c.json({ ok: true });
  });
}
