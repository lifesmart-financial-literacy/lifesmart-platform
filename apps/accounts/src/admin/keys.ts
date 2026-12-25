import type { AdminApp, AdminRouteCtx, AppEnv } from "./context";

import type { Context } from "hono";
import type { Env } from "../env";
import { isNetwork } from "../orgs/security";
import {
  APP_IDS,
  createApiKey,
  isAppId,
  type KeyLimits,
  neonKeyStore,
  revokeApiKey,
  rotateApiKey,
  toPublicKey,
} from "../keys";

export function registerKeyRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body } = ctx;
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

  app.get("/api/admin/keys/:id", async (c) => {
    const g = await guard(c, false, "api_keys.manage");
    if ("error" in g) return g.error;
    const store = keysFor(c.env);
    const key = await store.getById(c.req.param("id"));
    if (!key) return c.json({ error: "NOT_FOUND" }, 404);
    return c.json({ key: toPublicKey(key), uses: await store.listUse(key.id) });
  });

  function limits(c: Context<AppEnv>, b: Record<string, unknown>): KeyLimits | Response {
    const bad = (field: string, message: string) =>
      c.json({ error: "INVALID", field, message }, 400);
    const allowedNetworks = [
      ...new Set(
        String(b.networks ?? "")
          .split(/[\s,]+/)
          .filter(Boolean),
      ),
    ];
    const wrong = allowedNetworks.find((n) => !isNetwork(n));
    if (wrong) return bad("networks", `"${wrong}" is not an address or range we can use.`);
    if (allowedNetworks.length > 50) return bad("networks", "Use 50 lines or fewer.");
    const max = String(b.maxPerMinute ?? "").trim();
    if (max && (!/^\d+$/.test(max) || Number(max) < 1 || Number(max) > 10_000)) {
      return bad("maxPerMinute", "Use a whole number from 1 to 10,000.");
    }
    const day = String(b.expiresAt ?? "").trim();
    const at = day ? Date.parse(`${day}T23:59:59Z`) : null;
    if (at !== null && !(at > Date.now())) return bad("expiresAt", "Choose a day in the future.");
    return {
      allowedNetworks,
      maxPerMinute: max ? Number(max) : null,
      expiresAt: at === null ? null : new Date(at),
    };
  }

  app.post("/api/admin/keys/:id/limits", async (c) => {
    const g = await guard(c, true, "api_keys.manage");
    if ("error" in g) return g.error;
    const next = limits(c, await body(c));
    if (next instanceof Response) return next;
    const store = keysFor(c.env);
    const was = await store.getById(c.req.param("id"));
    // Its end date is set by the replacement. Moving it would keep the old key alive.
    if (was?.replacedBy) next.expiresAt = was.expiresAt;
    const key = await store.setLimits(c.req.param("id"), next);
    if (!key) return c.json({ error: "NOT_FOUND" }, 404);
    await log(c, g.access, g.user, "api_key.limits", key.app, {
      keyId: key.id,
      networks: next.allowedNetworks,
      maxPerMinute: next.maxPerMinute,
      expiresAt: next.expiresAt?.toISOString() ?? null,
    });
    return c.json({ key: toPublicKey(key) });
  });

  app.post("/api/admin/keys", async (c) => {
    const g = await guard(c, true, "api_keys.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    const appId = String(b.app ?? "").trim();
    if (!isAppId(appId))
      return c.json({ error: "INVALID_APP", message: "Choose an app from the list." }, 400);
    const label = String(b.label ?? "analytics")
      .trim()
      .slice(0, 80);
    const set = limits(c, b);
    if (set instanceof Response) return set;
    const { record, plaintext } = await createApiKey(keysFor(c.env), {
      app: appId,
      label,
      ...set,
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
      return c.json(
        { error: "NOT_FOUND", message: "That key is already off. Refresh the page." },
        404,
      );
    await log(c, g.access, g.user, "api_key.revoked", row.app, {
      keyId: row.id,
      prefix: row.keyPrefix,
    });
    return c.json({ key: toPublicKey(row) });
  });
}
