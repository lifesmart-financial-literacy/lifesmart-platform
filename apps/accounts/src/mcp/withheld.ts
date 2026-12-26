/**
 * Every route under /api that this API does not offer, and why.
 *
 * test/mcp-registry.test.ts walks the app's routes. Each must be in some endpoint's `covers` or
 * match a line here, so a new route cannot be forgotten: somebody has to add it or say why not.
 * A path ending in * matches everything under it. The first line that matches is the reason.
 */
export interface Withheld {
  /** METHOD /path, as the app registers it. Several, when the reason is the same. */
  routes: string[];
  why: string;
  /** What to use instead, when there is something. */
  instead?: string;
}

export const WITHHELD: Withheld[] = [
  {
    routes: ["* /api/mcp*"],
    why: "This API itself. A token must not be able to make, renew or list tokens.",
    instead: "The developer page, signed in and freshly checked.",
  },
  {
    routes: [
      "POST /api/admin/keys",
      "POST /api/admin/keys/:id/rotate",
      "POST /api/admin/clients",
      "POST /api/admin/clients/:id/secret",
      "POST /api/admin/webhooks",
      "POST /api/admin/webhooks/:id/secret",
      "POST /api/orgs/:id/directory",
    ],
    why: "The answer is a new secret. An assistant's transcript is no place for one.",
    instead:
      "The console, which shows it once. developer_keys_revoke turns a leaked key off at once.",
  },
  {
    routes: ["POST /api/orgs/:id/connection", "POST /api/orgs/:id/connection/try"],
    why: "Setting up single sign-on needs a secret typed in, and trying it needs a browser.",
    instead: "The organisation's sign-in page. orgs_sso_switch and orgs_sso_remove do the rest.",
  },
  {
    routes: [
      "POST /api/admin/invites/links",
      "POST /api/admin/emails/:id/invite-link",
      "POST /api/orgs/:id/billing/checkout",
      "POST /api/orgs/:id/billing/manage",
    ],
    why: "The answer is an address that works for whoever holds it: to join, or to pay.",
    instead: "invites_create sends the link to the person, and billing_start sends an invoice.",
  },
  {
    routes: ["* /api/*/export", "POST /api/admin/users/:id/data"],
    why: "A whole file of people's data, which is what this API is built to avoid.",
    instead: "The list endpoints, a page at a time, or the download button on the page.",
  },
  {
    routes: ["POST /api/profile/avatar", "POST /api/orgs/:id/logo"],
    why: "These send or fetch pictures, not JSON.",
  },
  {
    routes: [
      "* /api/admin/view-as*",
      "POST /api/admin/users/:id/view-as",
      "POST /api/admin/orgs/:id/support",
      "POST /api/admin/orgs/support/close",
    ],
    why: "These change what a browser session sees. A token has no browser session to change.",
    instead: "Every read endpoint already answers for any person or organisation.",
  },
  {
    routes: ["GET /api/admin/summary", "GET /api/admin/home", "GET /api/admin/me"],
    why: "Bundles made for one page, and larger than any one question needs.",
    instead:
      "analytics_totals_get, invites_list, logs_emails_list, logs_audit_list and me_access_get.",
  },
  {
    routes: [
      "POST /api/orgs/:id/invites",
      "POST /api/orgs/:id/invites/*",
      "POST /api/orgs/:id/members/*",
      "POST /api/orgs/:id/contacts",
      "POST /api/orgs/:id/domains",
      "POST /api/orgs/:id/domains/remove",
      "POST /api/orgs/:id/domains/restore",
      "POST /api/orgs/:id/access-requests/:request",
      "POST /api/admin/orgs/:id/invites",
    ],
    why: "The same job as a staff route, but only for organisations you are in.",
    instead: "The orgs_ and invites_ endpoints, which work for every organisation.",
  },
  {
    routes: [
      "* /api/auth/*",
      "* /api/sign-in/*",
      "* /api/sso/*",
      "* /api/recovery*",
      "* /api/email-change/*",
      "POST /api/me/step-up*",
      "POST /api/me/password",
      "POST /api/security/totp-qr",
      "* /api/account/keep",
      "* /api/emails*",
      "* /api/invite-link*",
      "* /api/invite-request*",
      "* /api/firebase-token",
    ],
    why: "Signing in, or following a link from an email. Each needs the person and a browser.",
  },
  {
    routes: [
      "* /api/webhooks/*",
      "* /api/scim/*",
      "POST /api/csp-report",
      "POST /api/analytics",
      "POST /api/keys/introspect",
    ],
    why: "Other computers call these, each with its own proof of who it is.",
  },
  {
    routes: ["* /api/analytics/v1/*"],
    why: "The same numbers for the analytics app, which has its own keys.",
    instead: "analytics_totals_get and analytics_timeseries_get.",
  },
];

/** Whether a line like "* /api/auth/*" means this route. */
export function matches(line: string, route: string): boolean {
  const [method, path] = line.split(" ") as [string, string];
  const parts = path.split("*").map((part) => part.replace(/[.+?^${}()|[\]\\]/g, "\\$&"));
  return new RegExp(`^${method === "*" ? "[A-Z]+" : method} ${parts.join(".*")}$`).test(route);
}

/** The reason a route is not offered, or nothing if nobody wrote one. */
export const withheldFor = (route: string) =>
  WITHHELD.find((w) => w.routes.some((line) => matches(line, route)));
