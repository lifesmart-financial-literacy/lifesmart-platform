import type { AdminApp, AdminRouteCtx } from "./context";
import { APP_GIT_SHA, APP_VERSION } from "../app-version";
import { checkHealth } from "../health";
import { jobStatus } from "../jobs";
import { rateLimitSummary } from "../rate-limit";
import { getRetention, parseRetentionPatch, setRetention } from "../retention";

/** Is the service healthy, did its jobs run, and is anyone hammering it? */
export function registerSystemRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body } = ctx;

  app.get("/api/admin/system", async (c) => {
    const g = await guard(c, false, "accounts.audit.view");
    if ("error" in g) return g.error;
    const sql = deps.sql(c.env);
    const health = await checkHealth(c.env, sql);
    const reachable = health.checks.some((k) => k.name === "database" && k.ok);
    const [jobs, limits, retention] = reachable
      ? await Promise.all([
          jobStatus(sql).catch(() => null),
          rateLimitSummary(sql).catch(() => null),
          getRetention(sql).catch(() => null),
        ])
      : [null, null, null];
    return c.json({
      version: { app: APP_VERSION, commit: APP_GIT_SHA || null },
      health,
      jobs,
      limits,
      retention,
    });
  });

  app.post("/api/admin/system/retention", async (c) => {
    const g = await guard(c, true, "accounts.audit.export");
    if ("error" in g) return g.error;
    const patch = parseRetentionPatch(await body(c));
    if (typeof patch === "string") return c.json({ error: "INVALID", message: patch }, 400);
    const retention = await setRetention(deps.sql(c.env), patch, g.user.id);
    await log(c, g.access, g.user, "data.retention_updated", "log_settings", { ...retention });
    return c.json({ retention });
  });
}
