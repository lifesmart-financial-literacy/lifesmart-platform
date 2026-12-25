import type { AdminApp, AdminRouteCtx } from "./context";
import { APP_GIT_SHA, APP_VERSION } from "../app-version";
import { checkHealth } from "../health";
import { jobStatus } from "../jobs";
import { rateLimitSummary } from "../rate-limit";
import { backupState } from "../governance/backups";
import { olderSecrets, sealedWithOlder } from "../secrets";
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
    const [jobs, limits, retention, backups] = reachable
      ? await Promise.all([
          jobStatus(sql).catch(() => null),
          rateLimitSummary(sql).catch(() => null),
          getRetention(sql).catch(() => null),
          backupState(sql).catch(() => null),
        ])
      : [null, null, null, null];
    if (reachable && olderSecrets(c.env).length) {
      const waiting = await sealedWithOlder(c.env, sql);
      const detail = waiting
        ? `The secret is being replaced. ${waiting} stored values still need the old one`
        : "The secret is being replaced. Nothing stored needs the old one any more";
      health.checks.push({ name: "secrets", ok: true, detail });
    }
    return c.json({
      version: { app: APP_VERSION, commit: APP_GIT_SHA || null },
      health,
      jobs,
      limits,
      retention,
      backups,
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
