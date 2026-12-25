import type { AdminApp, AdminRouteCtx } from "./context";

import type { AccessStore } from "../access";
import { hashInviteToken, inviteStatus, inviteUrl, newInviteToken } from "../access";
import { emailCsv, filterSummary, inviteIdFromMeta, parseEmailFilter } from "../log-query";
import {
  emailEnabled,
  fetchResendEmail,
  shouldUpdateEmailStatus,
  statusFromResendEvent,
} from "../email";
import type { Env } from "../env";
import { resolveInviteTtlSeconds } from "../onboarding-flow";
import { csvFile } from "./context";

export function registerEmailRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, send, publicInvite, publicEmail } = ctx;

  app.get("/api/admin/emails", async (c) => {
    const g = await guard(c, false, "accounts.email_log.view");
    if ("error" in g) return g.error;
    const filter = parseEmailFilter(new URL(c.req.url));
    const page = await g.access.listEmailsPage(filter);
    return c.json({
      emails: page.rows.map(publicEmail),
      nextCursor: page.nextCursor,
      hasMore: Boolean(page.nextCursor),
    });
  });

  app.post("/api/admin/emails/export", async (c) => {
    const g = await guard(c, true, "accounts.email_log.export");
    if ("error" in g) return g.error;
    const filter = parseEmailFilter(new URL(c.req.url), { export: true });
    const page = await g.access.listEmailsPage(filter);
    await log(c, g.access, g.user, "email_log.exported", "email_log", {
      count: page.rows.length,
      filter: filterSummary(filter),
    });
    return csvFile(c, "email-log.csv", emailCsv(page.rows));
  });

  async function refreshOne(env: Env, access: AccessStore, id: string) {
    const row = await access.getEmail(id);
    if (!row?.resendId) return row;
    const live = await fetchResendEmail(env, row.resendId, deps.fetch);
    if (!live?.lastEvent) return row;
    const next = statusFromResendEvent(live.lastEvent);
    if (!shouldUpdateEmailStatus(row.status, next) && !live.messageId) return row;
    if (!shouldUpdateEmailStatus(row.status, next) && live.messageId) {
      return (
        (await access.updateEmailStatus(row.resendId, row.status, { messageId: live.messageId })) ??
        row
      );
    }
    return (
      (await access.updateEmailStatus(row.resendId, next, { messageId: live.messageId })) ?? row
    );
  }

  app.post("/api/admin/emails/refresh", async (c) => {
    const g = await guard(c, true, "accounts.email_log.refresh");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env)) return c.json({ error: "EMAIL_DISABLED" }, 503);
    const filter = parseEmailFilter(new URL(c.req.url));
    const page = await g.access.listEmailsPage(filter);
    let updated = 0;
    for (const row of page.rows) {
      if (!row.resendId) continue;
      const next = await refreshOne(c.env, g.access, row.id);
      if (next && next.status !== row.status) updated += 1;
    }
    const fresh = await g.access.listEmailsPage(filter);
    return c.json({
      ok: true,
      updated,
      emails: fresh.rows.map(publicEmail),
      nextCursor: fresh.nextCursor,
      hasMore: Boolean(fresh.nextCursor),
    });
  });

  app.post("/api/admin/emails/:id/refresh", async (c) => {
    const g = await guard(c, true, "accounts.email_log.refresh");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env)) return c.json({ error: "EMAIL_DISABLED" }, 503);
    const row = await refreshOne(c.env, g.access, c.req.param("id"));
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    return c.json({ email: publicEmail(row) });
  });

  app.post("/api/admin/emails/:id/resend", async (c) => {
    const g = await guard(c, true, "accounts.invites.send");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env)) return c.json({ error: "EMAIL_DISABLED" }, 503);
    const row = await g.access.getEmail(c.req.param("id"));
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    const inviteId = inviteIdFromMeta(row.meta);
    const pending = inviteId
      ? await g.access.getInvite(inviteId)
      : await g.access.findPendingInviteByEmail(row.toEmail);
    if (!pending || (inviteStatus(pending) !== "pending" && inviteStatus(pending) !== "expired")) {
      return c.json(
        {
          error: "NOTHING_TO_RESEND",
          message: "No invitation is waiting for this email. Send a new one.",
        },
        400,
      );
    }
    const token = newInviteToken();
    const ttl = await resolveInviteTtlSeconds(g.access);
    const invite = await g.access.refreshInvite(
      pending.id,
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
    await log(c, g.access, g.user, "invite.resent", invite.email, {
      inviteId: invite.id,
      emailId: row.id,
    });
    try {
      await send(c, g.access, g.user, invite.email, invite.name, token, invite.id);
    } catch {
      return c.json({ error: "EMAIL_FAILED", message: "The email didn't send. Try again." }, 502);
    }
    return c.json({ ok: true, invite: publicInvite(invite) });
  });

  app.post("/api/admin/emails/:id/invite-link", async (c) => {
    const g = await guard(c, true, "accounts.invites.send");
    if ("error" in g) return g.error;
    const row = await g.access.getEmail(c.req.param("id"));
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    const inviteId = inviteIdFromMeta(row.meta);
    const pending = inviteId
      ? await g.access.getInvite(inviteId)
      : await g.access.findPendingInviteByEmail(row.toEmail);
    if (!pending || (inviteStatus(pending) !== "pending" && inviteStatus(pending) !== "expired")) {
      return c.json(
        { error: "NO_INVITE", message: "No invitation is waiting for this email. Send a new one." },
        400,
      );
    }
    const token = newInviteToken();
    const ttl = await resolveInviteTtlSeconds(g.access);
    const invite = await g.access.refreshInvite(
      pending.id,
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
    await log(c, g.access, g.user, "invite.link_copied", invite.email, {
      inviteId: invite.id,
      emailId: row.id,
    });
    return c.json({ url: inviteUrl(c.env, token), invite: publicInvite(invite) });
  });
}
