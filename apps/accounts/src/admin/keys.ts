import type { AdminApp, AdminRouteCtx } from "./context";

import type { Env } from "../env";
import {
  APP_IDS,
  createApiKey,
  isAppId,
  neonKeyStore,
  revokeApiKey,
  rotateApiKey,
  toPublicKey,
} from "../keys";


export function registerKeyRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body, send, publicInvite, publicEmail } = ctx;
  type C = Parameters<AdminRouteCtx["guard"]>[0];
  const keysFor = (env: Env) => (deps.keys ? deps.keys(env) : neonKeyStore(env));

  // ---- API keys (Admin only: api_keys.manage). Plaintext returned once on create/rotate.
  app.get("/api/admin/keys/apps", async (c) => {
    const g = await guard(c, false, "api_keys.manage");
    if ("error" in g) return g.error;
    return c.json({ apps: APP_IDS });
  });

  app.get("/api/admin/keys", async (c) => {
    const g = await guard(c, false, "api_keys.manage");
    if ("error" in g) return g.error;
    const appFilter = c.req.query("app")?.trim();
    if (appFilter && !isAppId(appFilter)) return c.json({ error: "INVALID_APP" }, 400);
    const rows = await keysFor(c.env).list(appFilter || undefined);
    return c.json({ keys: rows.map((r) => toPublicKey(r)) });
  });

  app.get("/api/admin/keys/audit", async (c) => {
    const g = await guard(c, false, "api_keys.manage");
    if ("error" in g) return g.error;
    const appFilter = c.req.query("app")?.trim();
    if (appFilter && !isAppId(appFilter)) return c.json({ error: "INVALID_APP" }, 400);
    const entries = await keysFor(c.env).listAudit(appFilter || undefined, 100);
    return c.json({
      audit: entries.map((e) => ({
        id: e.id,
        keyId: e.keyId,
        app: e.app,
        action: e.action,
        actor: e.actor,
        detail: e.detail,
        createdAt: e.createdAt.toISOString(),
      })),
    });
  });

  app.post("/api/admin/keys", async (c) => {
    const g = await guard(c, true, "api_keys.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    const appId = String(b.app ?? "").trim();
    if (!isAppId(appId))
      return c.json({ error: "INVALID_APP", message: "Choose an app from the registry." }, 400);
    const label = String(b.label ?? "analytics")
      .trim()
      .slice(0, 80);
    const { record, plaintext } = await createApiKey(keysFor(c.env), {
      app: appId,
      label,
      createdBy: g.user.email,
    });
    await log(c, g.access, g.user, "api_key.created", appId, {
      keyId: record.id,
      prefix: record.keyPrefix,
    });
    return c.json({ key: toPublicKey(record), secret: plaintext }, 201);
  });

  app.post("/api/admin/keys/:id/rotate", async (c) => {
    const g = await guard(c, true, "api_keys.manage");
    if ("error" in g) return g.error;
    const store = keysFor(c.env);
    const existing = await store.getById(c.req.param("id"));
    if (!existing || existing.revokedAt) return c.json({ error: "NOT_FOUND" }, 404);
    const b = await body(c);
    const overlapHours = Number(b.overlapHours ?? 24);
    const { record, plaintext, retiring } = await rotateApiKey(store, {
      app: existing.app,
      label: existing.label,
      createdBy: g.user.email,
      overlapHours: Number.isFinite(overlapHours) ? overlapHours : 24,
      keyId: existing.id,
    });
    await log(c, g.access, g.user, "api_key.rotated", existing.app, {
      keyId: record.id,
      retiring: retiring.map((k) => k.id),
      prefix: record.keyPrefix,
    });
    return c.json({
      key: toPublicKey(record),
      secret: plaintext,
      retiring: retiring.map((k) => toPublicKey(k)),
    });
  });

  app.post("/api/admin/keys/:id/revoke", async (c) => {
    const g = await guard(c, true, "api_keys.manage");
    if ("error" in g) return g.error;
    const row = await revokeApiKey(keysFor(c.env), { id: c.req.param("id"), actor: g.user.email });
    if (!row)
      return c.json({ error: "NOT_FOUND", message: "Key already revoked or unknown." }, 404);
    await log(c, g.access, g.user, "api_key.revoked", row.app, {
      keyId: row.id,
      prefix: row.keyPrefix,
    });
    return c.json({ key: toPublicKey(row) });
  });
}
