import type { DataRequests } from "../governance/deletion";
import type { Plan } from "../billing/plans";
import type { Subscription } from "../billing/store";
import { adminBillingPage, type OrgBilling } from "../pages/admin/billing";
import { background } from "../observability";
import { recordFirstParty } from "../first-party-analytics";
import { currentRequestId, reportError } from "../observability";
import { callSelf } from "../admin/internal";
import { adminIsOpen, markAdminSeen } from "../admin/presence";
import { renderMail } from "../email";
import { applyWording, isWordingId, WORDINGS } from "../email-wording";
import { TENANT_TOOLS } from "../../../../packages/permissions/src/index";
import type { AdminBase, Records, SavedView } from "../pages/admin/frame";
import { AdminPage } from "../pages/admin/frame";
import * as people from "../pages/admin/people";
import * as orgs from "../pages/admin/orgs";
import * as records from "../pages/admin/records";
import * as platform from "../pages/admin/platform";
import * as developer from "../pages/admin/developer";
import type { Delivery, Webhook } from "../developer/webhooks";
import type { KeyUse } from "../keys";
import { openApi } from "../openapi";
import { apiReferencePage } from "../pages/admin/api-reference";
import { mcpEndpointPage, mcpPage } from "../pages/admin/mcp";
import { mcpTokenPage } from "../pages/admin/mcp-token";
import { findEndpoint } from "../mcp/registry";
import { requestDays, requestPage, tokenAnalytics } from "../mcp/requests";
import { developerViewer, recordDenied } from "../mcp/routes";
import { getToken, listTokens } from "../mcp/tokens";
import * as governance from "../pages/admin/governance";
import type { AuditSafety } from "../governance/audit-chain";
import * as settings from "../pages/admin/settings";
import type { Insights } from "../admin/insights";
import type { Flag, Maintenance } from "../platform";
import { Button, Card, EmptyState } from "../ui/kit";
import type { App, Ctx, Html, Shared } from "./context";

const TOOLS = TENANT_TOOLS.map((t) => ({ id: t.id, name: t.name }));

type OrgAnswer = { organisation: orgs.OrgFull } & Pick<
  Parameters<typeof orgs.orgPage>[0],
  "audit" | "seats" | "contacts" | "security" | "trustAccess" | "accountManager"
>;

/** Stops drawing a page because one of its reads said no. */
class Refused extends Error {
  constructor(readonly status: number) {
    super(`Admin read refused (${status})`);
  }
}

interface Read {
  /** The endpoint's answer. A refusal ends the page. */
  get: <T>(path: string) => Promise<T>;
  /** The same, or null: for the parts of a page not everyone may see. */
  maybe: <T>(path: string, permission?: string) => Promise<T | null>;
}

const query = (url: URL, keys: string[]) => {
  const out = new URLSearchParams();
  for (const key of keys) {
    const value = url.searchParams.get(key);
    if (value) out.set(key, value);
  }
  return out.size ? `?${out}` : "";
};

export function registerAdminPages(app: App, shared: Shared) {
  const { deps, send, errorPage } = shared;

  type Page = (base: AdminBase, read: Read, c: Ctx) => Promise<Html | Response | null>;
  function page(path: string, draw: Page) {
    app.get(path, async (c) => {
      const url = new URL(c.req.url);
      const here = `${c.req.path}${url.search}`;
      const viewer = await shared.viewer(c, true);
      if (!viewer) return c.redirect(`/sign-in?redirect=${encodeURIComponent(here)}`);
      if (viewer.mfa.state === "blocked") return c.redirect("/security?mfa=required");
      if (!viewer.isStaff) {
        background(
          "analytics",
          recordFirstParty(deps.analytics(c.env), "permission_denied", { resource: "admin" }),
        );
        return errorPage(c, "", 403, {
          copy: {
            title: "Staff only",
            body: "The admin area is only for LifeSmart staff.",
            action: { label: "Your account", href: "/" },
          },
        });
      }
      const base: AdminBase = { site: shared.site(c), viewer, url };
      const sql = deps.sql(c.env);
      if (!(await adminIsOpen(sql, viewer.session))) {
        return send(
          c,
          <AdminPage {...base} narrow title="Confirm it is you">
            <Card>
              <EmptyState
                icon="shield"
                title="You have been away for a while"
                text="The admin console can change other people's accounts, so we check it is still you."
              >
                <Button variant="primary" size="lg" attrs={{ "data-step-up": true }}>
                  Continue
                </Button>
              </EmptyState>
            </Card>
          </AdminPage>,
        );
      }
      await markAdminSeen(sql, viewer.session.id);

      // One identity check serves every read on the page, so the first goes ahead of the rest.
      const memo = {};
      let first: Promise<unknown> | null = null;
      const ask = async <T,>(path: string) => {
        if (first) await first;
        const answer = callSelf<T>(app, c, path, { memo });
        first ??= answer.catch(() => null);
        return answer;
      };
      const read: Read = {
        get: async <T,>(path: string) => {
          const res = await ask<T>(path);
          if (!res.ok) throw new Refused(res.status);
          return res.data;
        },
        maybe: async <T,>(path: string, permission?: string) => {
          if (permission && !viewer.can(permission)) return null;
          const res = await ask<T>(path);
          return res.ok ? res.data : null;
        },
      };
      try {
        const drawn = await draw(base, read, c);
        if (!drawn) throw new Refused(404);
        return drawn instanceof Response ? drawn : send(c, drawn);
      } catch (error) {
        const status = error instanceof Refused ? error.status : 500;
        if (status >= 500) reportError(c.env, error, { route: path }, deps.fetch);
        const copy =
          status === 404
            ? ["We could not find that", "It may have been removed, or the link is wrong."]
            : status === 403
              ? ["You cannot open this page", "Ask an owner or admin if you need it for your work."]
              : [
                  "This page did not load",
                  `Try again. If it keeps happening, quote ${currentRequestId() ?? "the time"}.`,
                ];
        return send(
          c,
          <AdminPage {...base} title={copy[0]!}>
            <EmptyState icon={status === 404 ? "search" : "alert"} title={copy[0]!} text={copy[1]}>
              <Button variant="primary" href={status >= 500 ? here : "/admin"}>
                {status >= 500 ? "Try again" : "Admin home"}
              </Button>
            </EmptyState>
          </AdminPage>,
          status,
        );
      }
    });
  }

  const views = async (read: Read) =>
    (await read.maybe<{ views: SavedView[] }>("/api/admin/views"))?.views ?? [];
  const levels = async (read: Read) =>
    (await read.maybe<{ accessLevels: people.Level[] }>("/api/admin/me"))?.accessLevels ?? [];
  const roles = async (read: Read) =>
    (await read.maybe<{ roles: people.Role[] }>("/api/admin/roles"))?.roles ?? [];
  const orgList = async (read: Read, search = "") =>
    (
      await read.maybe<{ organisations: orgs.OrgRow[] }>(
        `/api/admin/orgs${search}`,
        "accounts.orgs.view",
      )
    )?.organisations ?? [];

  page("/admin", async (base, read) => {
    const [home, summary, support, system] = await Promise.all([
      read.get<Pick<records.HomeData, "pendingInvites" | "bouncedEmails" | "usersWithoutRoles">>(
        "/api/admin/home",
      ),
      read.get<{ usersTotal?: number; audit?: records.HomeData["audit"] }>("/api/admin/summary"),
      read.maybe<{ requests: unknown[] }>("/api/admin/support", "accounts.support.manage"),
      read.maybe<settings.SystemInfo>("/api/admin/system", "accounts.audit.view"),
    ]);
    return records.adminHomePage({
      ...base,
      ...home,
      usersTotal: summary.usersTotal ?? null,
      audit: summary.audit ?? [],
      supportOpen: support?.requests.length ?? null,
      late: (system?.jobs ?? []).filter((j) => j.late || j.lastError).map((j) => j.title),
    });
  });

  // ---- People
  page("/admin/users", async (base, read) => {
    const { url } = base;
    const search = query(url, [
      ...["q", "offset", "status", "role", "organisation"],
      ...["employeeType", "unconfirmed", "tag", "sort"],
    ]);
    const [list, allRoles, organisations, saved] = await Promise.all([
      read.get<{ users: people.AdminUser[]; total: number }>(`/api/admin/users${search}`),
      roles(read),
      orgList(read),
      views(read),
    ]);
    return people.usersPage({
      ...base,
      ...list,
      roles: allRoles,
      orgs: organisations.map((o) => ({ id: o.id, name: o.name })),
      views: saved,
    });
  });

  page("/admin/users/:id", async (base, read, c) => {
    const api = `/api/admin/users/${encodeURIComponent(c.req.param("id")!)}`;
    const asked = c.req.query("tab");
    const tab = people.USER_TABS.find((t) => t === asked) ?? "overview";
    const [found, support, sessions, allLevels, allRoles, catalogue, notes] = await Promise.all([
      read.get<{ user: people.AdminUser; activity: people.AuditEntry[] }>(api),
      read.get<people.SupportInfo>(`${api}/support`),
      read.get<{ sessions: Parameters<typeof people.userPage>[0]["sessions"] }>(`${api}/sessions`),
      levels(read),
      roles(read),
      read.maybe<{ groups: people.Catalogue[] }>("/api/admin/catalogue"),
      read.get<Records>(`${api}/notes`),
    ]);
    return people.userPage({
      ...base,
      user: found.user,
      activity: found.activity,
      tab,
      support,
      sessions: sessions.sessions,
      levels: allLevels,
      roles: allRoles,
      catalogue: catalogue?.groups ?? [],
      records: notes,
    });
  });

  page("/admin/invites", async (base, read) => {
    const tab = people.INVITE_TABS.find((t) => t === base.url.searchParams.get("tab")) ?? "one";
    const [list, allLevels, allRoles, organisations, templates, links] = await Promise.all([
      read.get<{
        invites: people.AdminInvite[];
        nextCursor: string | null;
        counts: people.InviteCounts;
      }>(`/api/admin/invites${query(base.url, ["q", "cursor", "status", "organisation"])}`),
      levels(read),
      roles(read),
      orgList(read),
      read.maybe<{ templates: people.InviteTemplate[] }>("/api/admin/invites/templates"),
      tab === "links"
        ? read.maybe<{ links: people.InviteLink[] }>("/api/admin/invites/links")
        : null,
    ]);
    return people.invitesPage({
      ...base,
      tab,
      invites: list.invites,
      counts: list.counts,
      next: list.nextCursor,
      orgs: organisations.map((o) => ({ id: o.id, name: o.name })),
      templates: templates?.templates ?? [],
      links: links?.links ?? [],
      levels: allLevels,
      roles: allRoles,
    });
  });

  page("/admin/roles", async (base, read) => {
    const [list, catalogue] = await Promise.all([
      read.get<{ roles: people.Role[] }>("/api/admin/roles"),
      read.get<{ groups: people.Catalogue[] }>("/api/admin/catalogue"),
    ]);
    return people.rolesPage({ ...base, ...list, catalogue: catalogue.groups });
  });
  page("/admin/roles/:id", async (base, read, c) => {
    const [found, catalogue] = await Promise.all([
      read.get<{ role: people.Role; members: { id: string; email: string; name: string }[] }>(
        `/api/admin/roles/${encodeURIComponent(c.req.param("id")!)}`,
      ),
      read.get<{ groups: people.Catalogue[] }>("/api/admin/catalogue"),
    ]);
    return people.rolePage({ ...base, ...found, catalogue: catalogue.groups });
  });

  page("/admin/support", async (base, read) => {
    const status = base.url.searchParams.get("status") === "closed" ? "closed" : "open";
    const list = await read.get<{ requests: records.SupportRequest[] }>(
      `/api/admin/support?status=${status}`,
    );
    return records.supportPage({ ...base, ...list, status });
  });

  // ---- Organisations
  page("/admin/orgs", async (base, read) => {
    const [list, saved] = await Promise.all([
      read.get<{ organisations: orgs.OrgRow[] }>(`/api/admin/orgs${query(base.url, ["q", "tag"])}`),
      views(read),
    ]);
    return orgs.orgsPage({ ...base, orgs: list.organisations, views: saved });
  });
  page("/admin/orgs/new", async (base, read) => {
    if (!base.viewer.can("accounts.orgs.manage")) throw new Refused(403);
    return orgs.orgNewPage({ ...base, tools: TOOLS, orgs: await orgList(read) });
  });
  page("/admin/orgs/:id", async (base, read, c) => {
    const id = encodeURIComponent(c.req.param("id")!);
    const asked = c.req.query("tab");
    const tab = orgs.ORG_TABS.find((t) => t === asked) ?? "people";
    const [found, organisations, notes, support, billing] = await Promise.all([
      read.get<OrgAnswer>(`/api/admin/orgs/${id}`),
      orgList(read),
      read.get<Records>(`/api/admin/orgs/${id}/notes`),
      deps.sql(c.env).query(
        `SELECT 1 AS open FROM organisation_support_session
         WHERE user_id = $1 AND organisation_id = $2 AND closed_at IS NULL AND expires_at > now()`,
        [base.viewer.id, c.req.param("id")!],
      ),
      tab === "billing" ? read.get<OrgBilling>(`/api/admin/orgs/${id}/billing`) : null,
    ]);
    return orgs.orgPage({
      ...base,
      ...found,
      org: found.organisation,
      tab,
      tools: TOOLS,
      orgs: organisations,
      records: notes,
      supporting: support.length > 0,
      billing,
    });
  });
  page("/admin/billing", async (base, read) =>
    adminBillingPage({
      ...base,
      ...(await read.get<{
        on: boolean;
        mode: string;
        plans: Plan[];
        subscriptions: Subscription[];
      }>("/api/admin/billing")),
    }),
  );
  page("/admin/requests", async (base, read) =>
    orgs.requestsPage({ ...base, ...(await read.get<orgs.RequestsData>("/api/admin/requests")) }),
  );
  page("/admin/domains", async (base, read) => {
    const list = await read.get<{ domains: records.DomainRow[] }>("/api/admin/domains");
    return records.domainsPage({ ...base, ...list });
  });

  // ---- Records
  page("/admin/audit", async (base, read) => {
    const search = query(base.url, ["q", "actor", "action", "target", "from", "to", "cursor"]);
    const [list, saved, retention] = await Promise.all([
      read.get<{ entries: people.AuditEntry[]; nextCursor: string | null }>(
        `/api/admin/audit${search}`,
      ),
      views(read),
      read.maybe<{ settings: { auditRetentionDays: number; emailRetentionDays: number } }>(
        "/api/admin/logs/settings",
      ),
    ]);
    return records.auditPage({
      ...base,
      ...list,
      views: saved,
      retention: retention?.settings ?? null,
    });
  });
  page("/admin/emails", async (base, read) => {
    const tab = base.url.searchParams.get("tab") === "delivery" ? "delivery" : "log";
    if (tab === "delivery") {
      const delivery = await read.get<records.Delivery>("/api/admin/suppressions");
      return records.emailsPage({
        ...{ ...base, tab, delivery },
        ...{ emails: [], nextCursor: null, views: [] },
      });
    }
    const search = query(base.url, ["q", "status", "from", "to", "cursor"]);
    const [list, saved] = await Promise.all([
      read.get<{ emails: records.EmailRow[]; nextCursor: string | null }>(
        `/api/admin/emails${search}`,
      ),
      views(read),
    ]);
    return records.emailsPage({ ...base, tab, ...list, views: saved, delivery: null });
  });

  // ---- Platform
  page("/admin/insights", async (base, read) => {
    const data = await read.get<Insights>(`/api/admin/insights${query(base.url, ["days"])}`);
    return platform.insightsPage({ ...base, data });
  });
  page("/admin/clients", async (base, read, c) => {
    const list = await read.get<{ clients: platform.Client[] }>("/api/admin/clients");
    const issuer = new URL("/api/auth", c.env.ACCOUNTS_URL).toString();
    return platform.clientsPage({ ...base, ...list, issuer });
  });
  page("/admin/clients/new", async (base) => {
    if (!base.viewer.can("accounts.clients.manage")) throw new Refused(403);
    return platform.clientNewPage({ ...base, tools: TOOLS });
  });
  page("/admin/clients/:id", async (base, read, c) => {
    const found = await read.get<{ client: platform.Client }>(
      `/api/admin/clients/${encodeURIComponent(c.req.param("id")!)}`,
    );
    return platform.clientPage({ ...base, ...found, tools: TOOLS });
  });
  page("/admin/keys", async (base, read) => {
    const [list, apps] = await Promise.all([
      read.get<{ keys: platform.ApiKey[] }>(`/api/admin/keys${query(base.url, ["app"])}`),
      read.get<{ apps: string[] }>("/api/admin/keys/apps"),
    ]);
    return platform.keysPage({ ...base, ...list, ...apps });
  });
  page("/admin/keys/:id", async (base, read, c) => {
    const found = await read.get<{ key: platform.ApiKey; uses: KeyUse[] }>(
      `/api/admin/keys/${encodeURIComponent(c.req.param("id")!)}`,
    );
    return developer.keyPage({ ...base, apiKey: found.key, uses: found.uses });
  });
  page("/admin/webhooks", async (base, read) => {
    const list = await read.get<{ webhooks: Webhook[] }>("/api/admin/webhooks");
    return developer.webhooksPage({ ...base, ...list });
  });
  page("/admin/webhooks/:id", async (base, read, c) => {
    const found = await read.get<{ webhook: Webhook; deliveries: Delivery[] }>(
      `/api/admin/webhooks/${encodeURIComponent(c.req.param("id")!)}`,
    );
    return developer.webhookPage({ ...base, ...found });
  });
  page("/admin/api", async (base, _read, c) =>
    apiReferencePage({ ...base, doc: openApi(), origin: new URL(c.env.ACCOUNTS_URL).origin }),
  );
  page("/admin/api/openapi.json", async (_base, _read, c) => c.json(openApi()));
  // Nobody else is told these exist: they get the same answer as for any wrong address.
  const developerPage = (path: string, draw: Page) => {
    app.get(path, async (c, next) => {
      const found = await developerViewer(shared, c);
      if (!found.viewer || !("why" in found)) return next();
      await recordDenied(shared, c, { why: found.why, user: found.viewer });
      return c.notFound();
    });
    page(path, draw);
  };
  developerPage("/admin/mcp", async (base, _read, c) =>
    mcpPage({
      ...base,
      tokens: await listTokens(deps.sql(c.env), base.viewer.id),
      origin: new URL(c.env.ACCOUNTS_URL).origin,
    }),
  );
  developerPage("/admin/mcp/tokens/:id", async (base, _read, c) => {
    const sql = deps.sql(c.env);
    const token = await getToken(sql, base.viewer.id, c.req.param("id")!);
    if (!token) return null;
    return mcpTokenPage({
      ...base,
      origin: new URL(c.env.ACCOUNTS_URL).origin,
      token,
      analytics: await tokenAnalytics(sql, token.id, {
        days: requestDays(c.req.query("days")),
        page: requestPage(c.req.query("page")),
      }),
    });
  });
  developerPage("/admin/mcp/:name", async (base, _read, c) => {
    const endpoint = findEndpoint(c.req.param("name")!);
    return endpoint
      ? mcpEndpointPage({ ...base, endpoint, origin: new URL(c.env.ACCOUNTS_URL).origin })
      : null;
  });
  page("/admin/flags", async (base, read) => {
    const [list, organisations] = await Promise.all([
      read.get<{ flags: Flag[] }>("/api/admin/flags"),
      orgList(read),
    ]);
    return platform.flagsPage({ ...base, ...list, orgs: organisations });
  });
  page("/admin/notices", async (base, read) => {
    const [list, organisations] = await Promise.all([
      read.get<{ notices: platform.NoticeRow[]; maintenance: Maintenance | null }>(
        "/api/admin/notices",
      ),
      orgList(read),
    ]);
    return platform.noticesPage({ ...base, ...list, orgs: organisations });
  });
  page("/admin/templates", async (base, read) => {
    const list = await read.get<{ templates: platform.TemplateRow[] }>("/api/admin/templates");
    return platform.templatesPage({ ...base, ...list });
  });
  page("/admin/templates/:id", async (base, read, c) => {
    const [template, organisations] = await Promise.all([
      read.get<platform.TemplateFull>(
        `/api/admin/templates/${encodeURIComponent(c.req.param("id")!)}${query(base.url, ["org"])}`,
      ),
      orgList(read),
    ]);
    const org = organisations.find((o) => o.id === c.req.query("org")) ?? null;
    return platform.templatePage({ ...base, template, orgs: organisations, org });
  });
  // The email itself, for the preview frame. Its own page, because emails style themselves inline
  // and the pages around them may not.
  page("/admin/templates/:id/frame", async (base, _read, c) => {
    const id = c.req.param("id");
    if (!base.viewer.can("accounts.platform.manage")) throw new Refused(403);
    if (!isWordingId(id)) return null;
    const part = (name: string, max: number) => (c.req.query(name) ?? "").slice(0, max);
    const { button, ...words } = applyWording(
      {
        subject: part("subject", 200),
        heading: part("heading", 200),
        body: part("body", 2000),
        button: part("button", 60),
      },
      WORDINGS[id].sample,
    );
    const { html } = renderMail({
      to: base.viewer.email,
      ...words,
      action: { label: button, url: c.env.ACCOUNTS_URL },
    });
    c.header("cache-control", "no-store");
    return c.html(html) as Response;
  });

  // ---- Settings
  page("/admin/onboarding", async (base, read) => {
    const found = await read.get<{ settings: settings.Onboarding }>("/api/admin/onboarding");
    return settings.onboardingPage({ ...base, ...found });
  });
  page("/admin/system", async (base, read) => {
    const [info, safety] = await Promise.all([
      read.get<settings.SystemInfo>("/api/admin/system"),
      read.maybe<AuditSafety>("/api/admin/audit/safety"),
    ]);
    return settings.systemPage({ ...base, info, safety });
  });
  page("/admin/policies", async (base, read) =>
    governance.policiesPage({
      ...base,
      ...(await read.get<Pick<Parameters<typeof governance.policiesPage>[0], "policies">>(
        "/api/admin/policies",
      )),
    }),
  );
  page("/admin/data-requests", async (base, read) =>
    governance.dataRequestsPage({
      ...base,
      requests: await read.get<DataRequests>("/api/admin/data-requests"),
    }),
  );
  page("/admin/reviews", async (base, read) =>
    governance.reviewsPage({
      ...base,
      ...(await read.get<
        Pick<Parameters<typeof governance.reviewsPage>[0], "reviews" | "emergency" | "owners">
      >("/api/admin/reviews")),
    }),
  );
  page("/admin/design", async (base) => settings.designPage(base));
}
