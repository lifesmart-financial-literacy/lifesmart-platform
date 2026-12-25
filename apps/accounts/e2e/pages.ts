/** Every page a person can open, in one place, so the checks that visit all of them agree. */

export const SIGNED_OUT = [
  "/sign-in",
  "/sign-in/organisation",
  "/sign-up",
  "/invite?token=invite-school",
  "/check-email",
  "/forgot-password",
  "/reset-password?token=x",
  "/reset-password",
  "/error?error=invite_expired",
  "/consent?client_id=buzzer",
  "/not-a-page",
];

export const ACCOUNT = [
  "/",
  "/security",
  "/security/sign-in",
  "/security/two-step",
  "/security/devices",
  "/security/apps",
  "/security/activity",
  "/profile",
  "/privacy",
  "/privacy/data",
  "/access",
  "/help",
  "/setup",
];

export const ORGANISATION = [
  "",
  "/people",
  "/groups",
  "/groups/group-maths",
  "/tools",
  "/tools/live",
  "/requests",
  "/billing",
  "/domains",
  "/security",
  "/sign-on",
  "/sign-on?kind=saml",
  "/directory",
  "/directory?from=google",
  "/branding",
  "/settings",
  "/history",
].map((path) => `/org/oakfield-academy${path}`);

export const STAFF = [
  "/admin",
  "/admin/insights",
  "/admin/users",
  "/admin/invites",
  "/admin/roles",
  "/admin/support",
  "/admin/orgs",
  "/admin/orgs/new",
  "/admin/domains",
  "/admin/requests",
  "/admin/billing",
  "/admin/policies",
  "/admin/reviews",
  "/admin/audit",
  "/admin/emails",
  "/admin/emails?tab=delivery",
  "/admin/clients",
  "/admin/clients/networth",
  "/admin/keys",
  "/admin/webhooks",
  "/admin/api",
  "/admin/flags",
  "/admin/notices",
  "/admin/templates",
  "/admin/templates/invite",
  "/admin/onboarding",
  "/admin/system",
  "/admin/design",
];

/** Pages whose address holds an id made when the sample data was. [list, the name to open, tabs] */
export const RECORDS = [
  ["/admin/users?q=priya", "Priya Shah"],
  ["/admin/orgs?q=oakfield", "Oakfield Academy"],
] as const;
