import type { Context } from "hono";
import {
  deliverWebhooks,
  isWebhookEvent,
  listDeliveries,
  listWebhooks,
  newWebhookSecret,
  sealSecret,
} from "../developer/webhooks";
import { redirectProblem } from "./clients";
import type { AdminApp, AdminRouteCtx, AppEnv } from "./context";

type C = Context<AppEnv>;
const NEED = "accounts.clients.manage";

export function registerWebhookRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body } = ctx;
  const bad = (c: C, field: string, message: string) =>
    c.json({ error: "INVALID", field, message }, 400);
  const sender = (c: C) => ({
    sql: deps.sql(c.env),
    env: c.env,
    access: deps.access(c.env),
    fetch: deps.fetch,
  });

  app.get("/api/admin/webhooks", async (c) => {
    const g = await guard(c, false, NEED);
    if ("error" in g) return g.error;
    return c.json({ webhooks: await listWebhooks(deps.sql(c.env)) });
  });
  app.get("/api/admin/webhooks/:id", async (c) => {
    const g = await guard(c, false, NEED);
    if ("error" in g) return g.error;
    const sql = deps.sql(c.env);
    const [webhook] = await listWebhooks(sql, c.req.param("id"));
    if (!webhook) return c.json({ error: "NOT_FOUND" }, 404);
    return c.json({ webhook, deliveries: await listDeliveries(sql, webhook.id) });
  });

  function read(c: C, b: Record<string, unknown>) {
    const name = String(b.name ?? "")
      .trim()
      .slice(0, 80);
    if (!name) return { error: bad(c, "name", "Give it a name.") };
    const url = String(b.url ?? "").trim();
    const problem = url ? redirectProblem(url) : "Add the address to send to.";
    if (problem) return { error: bad(c, "url", problem) };
    const events = [...new Set((Array.isArray(b.events) ? b.events : [b.events]).map(String))];
    if (!events.length || !events.every(isWebhookEvent)) {
      return { error: bad(c, "events", "Choose at least one event.") };
    }
    return { name, url, events };
  }

  app.post("/api/admin/webhooks", async (c) => {
    const g = await guard(c, true, NEED);
    if ("error" in g) return g.error;
    const f = read(c, await body(c));
    if ("error" in f) return f.error;
    const id = `whk_${crypto.randomUUID().replaceAll("-", "").slice(0, 20)}`;
    const secret = newWebhookSecret();
    await deps.sql(c.env).query(
      `INSERT INTO webhook_endpoint (id, name, url, secret, events, created_by)
       VALUES ($1, $2, $3, $4, $5::text[], $6)`,
      [id, f.name, f.url, await sealSecret(c.env.BETTER_AUTH_SECRET, secret), f.events, g.user.id],
    );
    await log(c, g.access, g.user, "webhook.created", f.name, { id, url: f.url, events: f.events });
    return c.json({ ok: true, id, secret, open: `/admin/webhooks/${id}` }, 201);
  });

  /** Every route below changes one existing webhook. */
  const change = (
    path: string,
    run: (
      c: C,
      webhook: Awaited<ReturnType<typeof listWebhooks>>[number],
      b: Record<string, unknown>,
    ) => Promise<{ action: string; detail?: Record<string, unknown>; answer?: object } | Response>,
  ) =>
    app.post(`/api/admin/webhooks/:id${path}`, async (c) => {
      const g = await guard(c, true, NEED);
      if ("error" in g) return g.error;
      const [webhook] = await listWebhooks(deps.sql(c.env), c.req.param("id"));
      if (!webhook) return c.json({ error: "NOT_FOUND" }, 404);
      const done = await run(c, webhook, await body(c));
      if (done instanceof Response) return done;
      await log(c, g.access, g.user, done.action, webhook.name, {
        id: webhook.id,
        ...done.detail,
      });
      return c.json({ ok: true, ...done.answer });
    });

  change("", async (c, w, b) => {
    const f = read(c, b);
    if ("error" in f) return f.error!;
    await deps.sql(c.env).query(
      `UPDATE webhook_endpoint SET name = $2, url = $3, events = $4::text[], updated_at = now()
       WHERE id = $1`,
      [w.id, f.name, f.url, f.events],
    );
    return { action: "webhook.updated", detail: { url: f.url, events: f.events } };
  });
  for (const enabled of [true, false]) {
    change(enabled ? "/enable" : "/disable", async (c, w) => {
      await deps
        .sql(c.env)
        .query(`UPDATE webhook_endpoint SET enabled = $2, updated_at = now() WHERE id = $1`, [
          w.id,
          enabled,
        ]);
      return { action: enabled ? "webhook.enabled" : "webhook.disabled" };
    });
  }
  change("/secret", async (c, w) => {
    const secret = newWebhookSecret();
    await deps
      .sql(c.env)
      .query(`UPDATE webhook_endpoint SET secret = $2, updated_at = now() WHERE id = $1`, [
        w.id,
        await sealSecret(c.env.BETTER_AUTH_SECRET, secret),
      ]);
    return { action: "webhook.secret_replaced", answer: { secret } };
  });
  change("/remove", async (c, w) => {
    await deps.sql(c.env).query(`DELETE FROM webhook_endpoint WHERE id = $1`, [w.id]);
    return { action: "webhook.removed", answer: { next: "/admin/webhooks" } };
  });
  change("/test", async (c, w) => {
    if (!w.enabled) return bad(c, "enabled", "Turn it on first.");
    const sql = deps.sql(c.env);
    const [event] = await sql.query(
      `INSERT INTO webhook_event (type, data) VALUES ('test', '{"test": true}') RETURNING id`,
    );
    const [sent] = await sql.query(
      `INSERT INTO webhook_delivery (endpoint_id, event_id) VALUES ($1, $2) RETURNING id`,
      [w.id, event!.id],
    );
    await deliverWebhooks(sender(c));
    return { action: "webhook.tested", answer: await outcome(c, String(sent!.id)) };
  });
  change("/deliveries/:delivery/replay", async (c, w) => {
    const [row] = await deps.sql(c.env).query(
      `UPDATE webhook_delivery SET status = 'waiting', attempts = 0, next_at = now(), error = NULL
         WHERE id = $1 AND endpoint_id = $2 RETURNING id`,
      [c.req.param("delivery"), w.id],
    );
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    await deliverWebhooks(sender(c));
    return { action: "webhook.replayed", answer: await outcome(c, String(row.id)) };
  });

  async function outcome(c: C, id: string) {
    const [row] = await deps
      .sql(c.env)
      .query(`SELECT status, error FROM webhook_delivery WHERE id = $1`, [id]);
    return row?.status === "delivered"
      ? { said: "Delivered." }
      : { said: `Not delivered: ${String(row?.error ?? "still waiting")}. We will try again.` };
  }
}
