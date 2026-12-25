import { waysOn } from "../sign-in-ways";
import { listInvoices, listPlans, listSubscriptions } from "../billing/store";
import { billingOn } from "../billing/stripe";
import type { Child } from "hono/jsx";
import { TENANT_TOOLS } from "../../../../packages/permissions/src/index";
import { type Wording, variables, WORDINGS } from "../email-wording";
import { loadBrand } from "../orgs/brand";
import { certificateEnds, connectionOf } from "../orgs/connections";
import { toolLabel } from "../orgs/core";
import { directoryOf } from "../orgs/directory";
import { orgHistory } from "../orgs/history";
import { openPortal, ORG_WORDINGS, type Portal } from "../orgs/portal";
import { listAccessRequests, listOrgRequests } from "../orgs/requests";
import { seatCounts } from "../orgs/seats";
import * as org from "../pages/org";
import { directoryPage, signOnPage } from "../pages/org-directory";
import { clientIp } from "../rate-limit";
import type { Viewer } from "../viewer";
import { organisationAgreement } from "../governance/policies";
import { agreeFirst, noteLook } from "./account";
import type { App, Ctx, Shared } from "./context";

export function registerOrgPages(app: App, shared: Shared) {
  const { deps, site, send } = shared;

  // "/org" is whichever organisation they are working in.
  app.get("/org", async (c) => {
    const viewer = await shared.viewer(c);
    if (!viewer) return c.redirect("/sign-in?redirect=%2Forg");
    return c.redirect(viewer.org ? `/org/${viewer.org.slug}` : "/");
  });

  type Render = (base: org.OrgBase, c: Ctx) => Promise<Child | null>;
  /** `managers`: people who only look after a group may see it too. */
  const page = (path: string, render: Render, managers = false) =>
    app.get(`/org/:slug${path}`, async (c) => {
      const viewer = await shared.viewer(c);
      const url = new URL(c.req.url);
      if (!viewer) {
        return c.redirect(`/sign-in?redirect=${encodeURIComponent(url.pathname + url.search)}`);
      }
      const sql = deps.sql(c.env);
      const portal = await openPortal(sql, deps.access(c.env), viewer.id, c.req.param("slug")!);
      if (!portal || c.req.param("slug") !== portal.org.slug) return c.notFound();
      // Two-step sign-in is overdue. Home says so and links to setting it up.
      if (viewer.mfa.state === "blocked") return c.redirect("/");
      if (portal.role === "manager" && !managers) {
        return c.redirect(`/org/${portal.org.slug}/groups`);
      }
      const agree = await agreeFirst(deps, c, viewer);
      if (agree) return agree;
      await noteLook(deps, c, viewer);
      const [brand, [count], [bills]] = await Promise.all([
        loadBrand(sql, portal.org.id),
        sql.query(
          `SELECT count(*)::int AS waiting FROM access_request
           WHERE organisation_id = $1 AND status = 'waiting'`,
          [portal.org.id],
        ),
        sql.query(
          `SELECT EXISTS (SELECT 1 FROM billing_customer WHERE organisation_id = $1) AS any`,
          [portal.org.id],
        ),
      ]);
      const out = await render(
        {
          site: site(c),
          viewer: viewer as Viewer,
          url,
          portal,
          logo: brand?.logo ?? null,
          waiting: Number(count?.waiting ?? 0),
          billing: portal.manage && (billingOn(c.env) || Boolean(bills?.any)),
        },
        c,
      );
      return out ? send(c, out as { toString(): string }) : c.notFound();
    });

  const groupsOf = async (c: Ctx, portal: Portal): Promise<org.Group[]> => {
    const rows = await deps.sql(c.env).query(
      `SELECT g.id, g.name, g.kind, g.parent_id,
         (SELECT count(*) FROM organisation_group_member m WHERE m.group_id = g.id)::int AS people
       FROM organisation_group g WHERE g.organisation_id = $1 ORDER BY lower(g.name)`,
      [portal.org.id],
    );
    return rows.map((r) => ({
      id: String(r.id),
      name: String(r.name),
      kind: String(r.kind),
      parentId: (r.parent_id as string | null) ?? null,
      people: Number(r.people),
    }));
  };
  const toolsOf = async (c: Ctx, portal: Portal): Promise<org.ToolUse[]> => {
    const used = new Map(
      (await seatCounts(deps.sql(c.env), [portal.org.id])).map((s) => [s.toolId, s.used]),
    );
    return portal.org.entitlements.map((e) => ({
      id: e.toolId,
      name: toolLabel(e.toolId),
      status: e.status,
      seats: e.seats,
      used: used.get(e.toolId) ?? 0,
      endsAt: e.endsAt ? new Date(e.endsAt).toISOString() : null,
      graceDays: e.graceDays ?? 0,
      restricted: Boolean(e.restricted),
      billed: Boolean(e.billed),
    }));
  };

  page("", async (base, c) => {
    const [tools, history, groups, agreement, invoices] = await Promise.all([
      toolsOf(c, base.portal),
      orgHistory(deps.sql(c.env), base.portal, new URLSearchParams(), 6),
      groupsOf(c, base.portal),
      organisationAgreement(c.env, deps.sql(c.env), base.portal.org.id),
      base.billing ? listInvoices(deps.sql(c.env), base.portal.org.id) : [],
    ]);
    return org.overviewPage({
      ...base,
      tools,
      history: history.rows,
      groups: groups.length,
      agreement,
      late: invoices.filter((i) => i.late).length,
    });
  });

  page("/people", async (base, c) => {
    const rows = await deps.sql(c.env).query(
      `SELECT m.user_id, array_agg(g.name ORDER BY g.name) AS names
       FROM organisation_group_member m JOIN organisation_group g ON g.id = m.group_id
       WHERE m.organisation_id = $1 GROUP BY m.user_id`,
      [base.portal.org.id],
    );
    return org.peoplePage({
      ...base,
      groupsOf: new Map(rows.map((r) => [String(r.user_id), r.names as string[]])),
    });
  });

  page(
    "/groups",
    async (base, c) => org.groupsPage({ ...base, groups: await groupsOf(c, base.portal) }),
    true,
  );
  page(
    "/groups/:group",
    async (base, c) => {
      const { portal } = base;
      const id = c.req.param("group")!;
      if (portal.role === "manager" && !portal.groups.includes(id)) return null;
      const sql = deps.sql(c.env);
      const [groups, people, tools] = await Promise.all([
        groupsOf(c, portal),
        sql.query(
          `SELECT m.user_id, m.manager, u.name, u.email FROM organisation_group_member m
           JOIN "user" u ON u.id = m.user_id WHERE m.group_id = $1
           ORDER BY m.manager DESC, lower(coalesce(nullif(u.name, ''), u.email))`,
          [id],
        ),
        sql.query(
          `SELECT DISTINCT a.tool_id FROM organisation_tool_access a
           JOIN organisation_group g ON a.group_id IN (g.id, g.parent_id) WHERE g.id = $1`,
          [id],
        ),
      ]);
      const group = groups.find((g) => g.id === id);
      if (!group) return null;
      return org.groupPage({
        ...base,
        group,
        groups,
        people: people.map((r) => ({
          userId: String(r.user_id),
          name: (r.name as string | null) || null,
          email: String(r.email),
          manager: Boolean(r.manager),
        })),
        tools: tools.map((r) => toolLabel(String(r.tool_id))),
      });
    },
    true,
  );

  page("/tools", async (base, c) => {
    const [tools, asks] = await Promise.all([
      toolsOf(c, base.portal),
      listOrgRequests(deps.sql(c.env), [base.portal.org.id]),
    ]);
    const have = new Set(tools.map((t) => t.id));
    const more = TENANT_TOOLS.filter((t) => !have.has(t.id)).map((t) => ({
      id: t.id,
      name: t.name,
    }));
    return org.toolsPage({ ...base, tools, more, asks });
  });
  page("/tools/:tool", async (base, c) => {
    const { portal } = base;
    const sql = deps.sql(c.env);
    const tool = (await toolsOf(c, portal)).find((t) => t.id === c.req.param("tool"));
    if (!tool) return null;
    const [groups, shared, users] = await Promise.all([
      groupsOf(c, portal),
      sql.query(
        `SELECT group_id, user_id FROM organisation_tool_access
         WHERE organisation_id = $1 AND tool_id = $2`,
        [portal.org.id, tool.id],
      ),
      sql.query(
        `SELECT user_id FROM organisation_tool_user WHERE organisation_id = $1 AND tool_id = $2`,
        [portal.org.id, tool.id],
      ),
    ]);
    const ids = (key: string) => shared.flatMap((r) => (r[key] ? [String(r[key])] : []));
    return org.toolPage({
      ...base,
      tool,
      groups,
      shared: { groups: ids("group_id"), people: ids("user_id") },
      users: users.map((r) => String(r.user_id)),
    });
  });

  page("/requests", async (base, c) => {
    const sql = deps.sql(c.env);
    const id = [base.portal.org.id];
    const [access, asks] = await Promise.all([
      listAccessRequests(sql, id),
      listOrgRequests(sql, id),
    ]);
    return org.requestsPage({ ...base, access, asks });
  });

  page("/billing", async (base, c) => {
    if (!base.billing) return null;
    const sql = deps.sql(c.env);
    const id = base.portal.org.id;
    const [subscriptions, invoices, plans] = await Promise.all([
      listSubscriptions(sql, id),
      listInvoices(sql, id),
      listPlans(sql),
    ]);
    return org.billingPage({
      ...base,
      on: billingOn(c.env),
      subscriptions,
      invoices,
      plans: plans.filter((p) => p.selfServe && !p.archived),
      justPaid: c.req.query("paid") === "1",
    });
  });

  page("/domains", async (base) => org.domainsPage(base));

  page("/security", async (base, c) => {
    const [row] = await deps.sql(c.env).query(
      `SELECT count(*)::int AS without FROM organisation_member m JOIN "user" u ON u.id = m.user_id
       WHERE m.organisation_id = $1 AND NOT coalesce(u.two_factor_enabled, false)
         AND NOT EXISTS (SELECT 1 FROM passkey p WHERE p.user_id = u.id)`,
      [base.portal.org.id],
    );
    return org.securityPage({
      ...base,
      ip: clientIp(c.req.raw.headers),
      without: Number(row?.without ?? 0),
      on: waysOn(c.env),
    });
  });

  page("/sign-on", async (base, c) => {
    const connection = await connectionOf(deps.sql(c.env), base.portal.org.id);
    return signOnPage({
      ...base,
      connection,
      kind: c.req.query("kind") === "saml" ? "saml" : "oidc",
      certificateEnds: await certificateEnds(connection?.config.metadata),
      origin: c.env.ACCOUNTS_URL,
      tried: c.req.query("tried") === "1",
    });
  });

  page("/directory", async (base, c) => {
    const [directory, groups] = await Promise.all([
      directoryOf(deps.sql(c.env), base.portal.org.id),
      groupsOf(c, base.portal),
    ]);
    return directoryPage({ ...base, directory, groups, choice: c.req.query("from") ?? null });
  });

  page("/branding", async (base, c) => {
    const rows = await deps.sql(c.env).query(
      `SELECT DISTINCT ON (wording, organisation_id) wording, organisation_id, content
       FROM email_wording WHERE (organisation_id = $1 OR organisation_id IS NULL)
       ORDER BY wording, organisation_id, created_at DESC`,
      [base.portal.org.id],
    );
    const content = (id: string, own: boolean) =>
      rows.find((r) => r.wording === id && Boolean(r.organisation_id) === own)?.content as
        Wording | null | undefined;
    return org.brandingPage({
      ...base,
      signIn: new URL(`/o/${base.portal.org.slug}`, c.env.ACCOUNTS_URL).toString(),
      wordings: ORG_WORDINGS.map((id) => {
        const { title, when, sample, subject, heading, body, button } = WORDINGS[id];
        const original: Wording = { subject, heading, body, button };
        const own = content(id, true);
        return {
          id,
          title,
          when,
          sample,
          original,
          variables: variables(id),
          words: own ?? content(id, false) ?? original,
          edited: Boolean(own),
          history: [],
        };
      }),
    });
  });

  page("/settings", async (base, c) => {
    const [row] = await deps.sql(c.env).query(
      `SELECT p.name AS parent, u.name, u.email FROM organisation o
       LEFT JOIN organisation p ON p.id = o.parent_id
       LEFT JOIN "user" u ON u.id = o.account_manager_id WHERE o.id = $1`,
      [base.portal.org.id],
    );
    return org.settingsPage({
      ...base,
      agreement: await organisationAgreement(c.env, deps.sql(c.env), base.portal.org.id),
      parent: (row?.parent as string | null) ?? null,
      manager: row?.email
        ? { name: (row.name as string | null) || null, email: String(row.email) }
        : null,
    });
  });

  const schoolsOf = async (c: Ctx, portal: Portal) =>
    portal.org.kind === "trust"
      ? await deps.sql(c.env).query(
          `SELECT o.id, o.slug, o.name, o.status, o.trust_access,
             (SELECT count(*) FROM organisation_member m WHERE m.organisation_id = o.id)::int AS people
           FROM organisation o WHERE o.parent_id = $1 ORDER BY lower(o.name)`,
          [portal.org.id],
        )
      : [];

  page("/schools", async (base, c) => {
    if (base.portal.org.kind !== "trust" || base.portal.trust) return null;
    const rows = await schoolsOf(c, base.portal);
    const seen = rows.filter((r) => r.trust_access !== "none");
    const seats = await seatCounts(
      deps.sql(c.env),
      seen.map((r) => String(r.id)),
    );
    return org.schoolsPage({
      ...base,
      schools: rows.map((r) => ({
        id: String(r.id),
        slug: String(r.slug),
        name: String(r.name),
        status: String(r.status),
        access: String(r.trust_access),
        people: r.trust_access === "none" ? 0 : Number(r.people),
        tools: seats
          .filter((s) => s.organisationId === r.id && s.status !== "paused")
          .map((s) => ({ name: toolLabel(s.toolId), used: s.used, seats: s.seats })),
      })),
    });
  });

  page("/history", async (base, c) => {
    const { portal, url } = base;
    const [{ rows, next }, schools] = await Promise.all([
      orgHistory(deps.sql(c.env), portal, url.searchParams),
      schoolsOf(c, portal),
    ]);
    const seen = schools.filter((r) => r.trust_access !== "none");
    return org.historyPage({
      ...base,
      rows,
      next,
      schools: seen.length
        ? [portal.org, ...seen].map((r) => ({ id: String(r.id), name: String(r.name) }))
        : [],
    });
  });
}
