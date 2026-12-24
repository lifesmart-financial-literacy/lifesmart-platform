// The apps a person can open, opening one, and asking for one that is locked.
import type { App, Shared } from "./context";
import type { Env } from "../env";
import {
  type OrgEntitlementSnapshot,
  audienceFromIdentity,
  buildLauncherApps,
  isStagingAccountsUrl,
} from "../apps";
import { RATE_LIMITS, clientIp, hitRateLimit } from "../rate-limit";
import { accessRequestMail, emailEnabled, inviteRequestMail, sendAndLogMail } from "../email";
import { hashInviteToken, isEmail } from "../access";
import { lastDay } from "../orgs/core";
import { log } from "../observability";
import { readJson, sameSiteRequest } from "../lib/http";
import { saveAccessRequest } from "../orgs/requests";
import { sessionUser } from "../admin";
import { slugId, tooMany } from "./respond";

export function launcherFor({
  deps,
  selfAccess,
}: Pick<Shared, "deps" | "selfAccess">): Shared["launcher"] {
  return async function launcherPayload(
    env: Env,
    user: { id: string; email: string; name?: string | null; role?: string | null },
  ) {
    const access = deps.access(env);
    const { effective } = await selfAccess(env, user);
    const clients = await access.listLauncherClients();
    let entitlements: OrgEntitlementSnapshot[] = [];
    const mine = new Set(effective.entitlements);
    let organisationName = effective.organisationName;
    if (effective.org?.id) {
      const org = await access.orgs.get(effective.org.id);
      if (org) {
        entitlements = org.entitlements.map((e) => ({
          ...e,
          endsAt: lastDay(e),
          // On for the organisation, but not shared with this person.
          notShared: Boolean(e.restricted) && !mine.has(e.toolId),
        }));
        organisationName = org.name;
      }
    }
    const apps = buildLauncherApps({
      clients,
      principal: effective.principal,
      entitlements,
      organisationName,
      roleNames: effective.roles.map((r) => r.name),
      permissions: effective.permissions,
      staging: isStagingAccountsUrl(env.ACCOUNTS_URL),
    });
    return {
      apps,
      audience: audienceFromIdentity({
        principal: effective.principal,
        roleNames: effective.roles.map((r) => r.name),
        permissions: effective.permissions,
      }),
      organisationName,
      effective,
    };
  };
}

export function registerLauncherApi(app: App, { deps, launcher: launcherPayload }: Shared) {
  // Launcher tiles for Home, plus any apps this person has already signed in to.
  app.get("/api/me/apps", async (c) => {
    c.header("cache-control", "no-store");
    const user = await sessionUser(deps.auth(c.env), c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const payload = await launcherPayload(c.env, user);
    return c.json({
      apps: payload.apps,
      audience: payload.audience,
      linked: await deps.access(c.env).linkedApps(user.id),
    });
  });

  app.post("/api/me/apps/:id/request-access", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const user = await sessionUser(deps.auth(c.env), c.req.raw.headers);
    if (!user) return c.json({ error: "UNAUTHENTICATED" }, 401);
    const appId = slugId(c.req.param("id") ?? "");
    const payload = await launcherPayload(c.env, user);
    const tile = payload.apps.find((a) => a.id === appId);
    if (!tile) return c.json({ error: "UNKNOWN_APP" }, 404);
    if (!tile.locked) return c.json({ error: "ALREADY_AVAILABLE" }, 400);
    const hit = await hitRateLimit(deps.sql(c.env), RATE_LIMITS.accessRequestUser, user.id);
    if (!hit.ok) return tooMany(c, hit.retryAfterSec);
    const access = deps.access(c.env);
    const orgId = payload.effective.org?.id;
    const asked = await readJson<{ reason: string }>(c);
    const reason = typeof asked.reason === "string" ? asked.reason.trim().slice(0, 500) : "";
    const isNew = await saveAccessRequest(deps.sql(c.env), {
      userId: user.id,
      organisationId: orgId ?? null,
      appId: tile.id,
      appName: tile.name,
      toolId: tile.toolId,
      reason: reason || null,
    });
    if (!isNew) {
      const said = `You have already asked for ${tile.name}. We will email you the answer.`;
      return c.json({ ok: true, notified: 0, ask: tile.ask, said });
    }
    const recipients = new Set<string>();
    if (orgId) {
      const members = await access.orgs.listMembers(orgId);
      for (const member of members) {
        if ((member.role === "owner" || member.role === "admin") && member.email) {
          recipients.add(member.email.toLowerCase());
        }
      }
    }
    const toOrg = recipients.size > 0;
    if (!toOrg) {
      for (const email of await access.listAdminEmails()) recipients.add(email.toLowerCase());
    }
    recipients.delete(user.email.toLowerCase());
    await access.audit({
      actorId: user.id,
      actorEmail: user.email,
      action: "app.access.requested",
      target: tile.id,
      detail: {
        appName: tile.name,
        organisationName: payload.organisationName,
        ...(orgId ? { organisationId: orgId } : {}),
        recipients: [...recipients],
      },
    });
    const accountsUrl = c.env.ACCOUNTS_URL || "https://accounts.lifesmartfinance.com";
    let notified = 0;
    for (const to of recipients) {
      const mail = accessRequestMail({
        to,
        requesterEmail: user.email,
        requesterName: user.name ?? null,
        appName: tile.name,
        orgName: payload.organisationName,
        accountsUrl,
        path: toOrg ? "/org" : "/admin/requests",
        reason,
      });
      try {
        if (emailEnabled(c.env)) {
          await sendAndLogMail(c.env, mail, deps.fetch, access, {
            userId: user.id,
            via: "access_request",
            appId: tile.id,
          });
        } else {
          await access.recordEmail({
            toEmail: to,
            fromEmail: c.env.EMAIL_FROM ?? null,
            subject: mail.subject,
            template: "access_request",
            status: "queued",
            meta: { via: "access_request", appId: tile.id, dryRun: true },
          });
        }
        notified += 1;
      } catch {
        // One admin failing must not block the others.
      }
    }
    return c.json({
      ok: true,
      notified,
      ask: tile.ask,
    });
  });

  app.post("/api/invite-request", async (c) => {
    c.header("cache-control", "no-store");
    if (!sameSiteRequest(c)) return c.json({ error: "FORBIDDEN_ORIGIN" }, 403);
    const body = await readJson<{ email?: unknown; token?: unknown }>(c);
    const email = typeof body.email === "string" ? body.email.trim() : "";
    if (!isEmail(email)) {
      return c.json({ error: "INVALID_EMAIL", message: "Enter a valid email address." }, 400);
    }
    const sql = deps.sql(c.env);
    for (const [limit, key] of [
      [RATE_LIMITS.inviteRequestIp, clientIp(c.req.raw.headers)],
      [RATE_LIMITS.inviteRequestEmail, email],
    ] as const) {
      const hit = await hitRateLimit(sql, limit, key);
      if (!hit.ok) return tooMany(c, hit.retryAfterSec);
    }
    const token = typeof body.token === "string" ? body.token.trim() : "";
    const access = deps.access(c.env);
    const recipients = new Set<string>();
    if (token && token.length <= 200) {
      const invite = await access.findInviteByTokenHash(await hashInviteToken(token));
      if (invite?.invitedBy) {
        const inviterEmail = await access.emailForUser(invite.invitedBy);
        if (inviterEmail) recipients.add(inviterEmail.toLowerCase());
      }
    }
    if (!recipients.size) {
      for (const adminEmail of await access.listAdminEmails())
        recipients.add(adminEmail.toLowerCase());
    }
    recipients.delete(email.toLowerCase());
    await access.audit({
      actorId: null,
      actorEmail: email,
      action: "invite.requested",
      target: email,
      detail: { tokenPresent: Boolean(token), recipients: [...recipients] },
    });
    const accountsUrl = c.env.ACCOUNTS_URL || "https://accounts.lifesmartfinance.com";
    // An attacker with many addresses still cannot flood every admin's inbox.
    if (!(await hitRateLimit(sql, RATE_LIMITS.inviteRequestMail, "all")).ok) {
      log("warn", "invite_request.mail_capped", {});
      return c.json({ ok: true, notified: 0 });
    }
    let notified = 0;
    for (const to of recipients) {
      const mail = inviteRequestMail({ to, requesterEmail: email, accountsUrl });
      try {
        if (emailEnabled(c.env)) {
          await sendAndLogMail(c.env, mail, deps.fetch, access, {
            via: "invite_request",
            requesterEmail: email,
          });
        } else {
          await access.recordEmail({
            toEmail: to,
            fromEmail: c.env.EMAIL_FROM ?? null,
            subject: mail.subject,
            template: "invite_request",
            status: "queued",
            meta: { via: "invite_request", requesterEmail: email, dryRun: true },
          });
        }
        notified += 1;
      } catch {
        // One recipient failing must not block the others.
      }
    }
    return c.json({ ok: true, notified });
  });

  app.get("/go/:id", async (c) => {
    const user = await sessionUser(deps.auth(c.env), c.req.raw.headers);
    if (!user) {
      return c.redirect(`/sign-in?redirect=${encodeURIComponent(c.req.path)}`);
    }
    const appId = slugId(c.req.param("id") ?? "");
    const payload = await launcherPayload(c.env, user);
    const tile = payload.apps.find((a) => a.id === appId);
    if (!tile || tile.locked) return c.redirect("/apps");
    return c.redirect(tile.url);
  });
}
