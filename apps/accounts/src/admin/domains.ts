import type { AdminApp, AdminRouteCtx } from "./context";

import { normalizeDomain } from "../access";


export function registerDomainRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body, send, publicInvite, publicEmail } = ctx;
  type C = Parameters<AdminRouteCtx["guard"]>[0];
  // ---- allowed domains
  app.get("/api/admin/domains", async (c) => {
    const g = await guard(c, false, "accounts.domains.manage");
    if ("error" in g) return g.error;
    const domains = await g.access.listDomains();
    const owners = await g.access.orgs.domainOwners();
    return c.json({
      domains: domains.map((domain) => ({
        ...domain,
        organisation: owners.get(domain.domain) ?? null,
      })),
    });
  });
  app.post("/api/admin/domains", async (c) => {
    const g = await guard(c, true, "accounts.domains.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    const domain = normalizeDomain(String(b.domain ?? ""));
    if (!domain)
      return c.json(
        { error: "INVALID_DOMAIN", message: "Enter a domain like school.org.uk." },
        400,
      );
    const note =
      String(b.note ?? "")
        .trim()
        .slice(0, 200) || null;
    await g.access.addDomain(domain, note, g.user.id);
    await log(c, g.access, g.user, "domain.added", domain, note ? { note } : undefined);
    return c.json({ ok: true, domain }, 201);
  });
  app.post("/api/admin/domains/:domain/remove", async (c) => {
    const g = await guard(c, true, "accounts.domains.manage");
    if ("error" in g) return g.error;
    const domain = normalizeDomain(c.req.param("domain")) ?? "";
    if (!(await g.access.removeDomain(domain))) return c.json({ error: "NOT_FOUND" }, 404);
    await log(c, g.access, g.user, "domain.removed", domain);
    return c.json({ ok: true });
  });
}
