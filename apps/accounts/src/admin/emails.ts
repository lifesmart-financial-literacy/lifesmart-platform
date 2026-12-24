import type { AdminApp, AdminRouteCtx } from "./context";

import type { AccessStore } from "../access";
import { emailEnabled, fetchResendEmail, shouldUpdateEmailStatus, statusFromResendEvent } from "../email";
import type { Env } from "../env";


export function registerEmailRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body, send, publicInvite, publicEmail } = ctx;
  type C = Parameters<AdminRouteCtx["guard"]>[0];
  // ---- email log
  app.get("/api/admin/emails", async (c) => {
    const g = await guard(c, false, "accounts.email_log.view");
    if ("error" in g) return g.error;
    return c.json({ emails: (await g.access.listEmails(200)).map(publicEmail) });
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
    const rows = await g.access.listEmails(200);
    let updated = 0;
    for (const row of rows) {
      if (!row.resendId) continue;
      const next = await refreshOne(c.env, g.access, row.id);
      if (next && next.status !== row.status) updated += 1;
    }
    return c.json({ ok: true, updated, emails: (await g.access.listEmails(200)).map(publicEmail) });
  });

  app.post("/api/admin/emails/:id/refresh", async (c) => {
    const g = await guard(c, true, "accounts.email_log.refresh");
    if ("error" in g) return g.error;
    if (!emailEnabled(c.env)) return c.json({ error: "EMAIL_DISABLED" }, 503);
    const row = await refreshOne(c.env, g.access, c.req.param("id"));
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    return c.json({ email: publicEmail(row) });
  });

}
