import { z } from "zod";

/**
 * What our JSON endpoints take and return. The server, the browser code and the OpenAPI file all
 * use these, and the tests check every answer against them (test/contract.ts), so changing an
 * answer without changing its contract fails.
 *
 * `audience: "app"` is a promise to other teams and goes in the API reference: add fields freely,
 * but never remove or retype one. `"accounts"` is only for our own pages.
 */
const id = z.string();
const when = z.iso.datetime().meta({ description: "ISO 8601, in UTC" });
const day = z.iso.date();
const strings = z.array(z.string());

export const Problem = z
  .strictObject({
    error: z.string().meta({ description: "A code for programs. Does not change." }),
    message: z.string().optional().meta({ description: "A sentence you can show to people." }),
    field: z.string().optional().meta({ description: "The field that is wrong." }),
  })
  .meta({ id: "Problem", description: "What went wrong." });

const Role = z.enum(["owner", "admin", "member"]);
export const Organisation = z
  .strictObject({
    id,
    slug: z.string(),
    name: z.string(),
    kind: z.string().optional(),
    role: z.string().nullable(),
    entitlements: z.array(z.string()).optional(),
    support: z
      .boolean()
      .optional()
      .meta({ description: "A LifeSmart person helping this organisation, not a member." }),
  })
  .meta({ id: "Organisation" });

const principal = z.enum(["employee", "external"]).meta({
  description: "`employee` works at LifeSmart. `external` belongs to an organisation.",
});
const entitlements = strings.meta({
  description: "Ids of the tools this person can open for their organisation.",
});

export const Session = z
  .strictObject({
    authenticated: z.literal(true),
    user: z.strictObject({
      id,
      email: z.string(),
      name: z.string(),
      image: z.string().nullable(),
      emailVerified: z.boolean(),
    }),
    expiresAt: when,
    permissions: strings.meta({ description: "`*` means everything." }),
    roles: z.array(z.strictObject({ id, name: z.string() })),
    principal,
    access_level: z.null().optional(),
    org: Organisation.nullable().optional(),
    org_id: id.optional(),
    org_slug: z.string().optional(),
    org_name: z.string().optional(),
    org_kind: z.string().optional(),
    org_role: z.string().nullable().optional(),
    entitlements: entitlements.optional(),
    organisations: z
      .array(z.strictObject({ id, name: z.string(), slug: z.string(), role: Role }))
      .optional()
      .meta({ description: "Only for someone in more than one organisation." }),
    mfa: z.strictObject({
      required: z.boolean(),
      state: z.string(),
      totp: z.boolean(),
      passkeys: z.int(),
      deadline: when.nullable(),
      daysLeft: z.int().nullable(),
    }),
    auth: z.strictObject({ amr: strings, acr: z.string(), mfa: z.boolean() }),
  })
  .meta({ id: "Session" });
const SignedOut = z
  .strictObject({ authenticated: z.literal(false), user: z.null(), expiresAt: z.null() })
  .meta({ id: "SignedOut" });

export const Profile = z
  .strictObject({
    id,
    email: z.string(),
    email_verified: z.boolean().optional(),
    display_name: z.string(),
    picture: z.string().meta({ description: "Always set: a drawn one when there is no photo." }),
    job_title: z.string().nullable(),
    employee_type: z.string().nullable(),
    organisation: z.string().nullable(),
    timezone: z.string().nullable(),
    theme: z.enum(["system", "light", "dark"]),
    notify_email: z.strictObject({ product: z.boolean(), security: z.boolean() }),
    principal: principal.optional(),
    org_id: id.nullable().optional(),
    org_role: z.string().nullable().optional(),
    entitlements: entitlements.optional(),
  })
  .meta({ id: "Profile" });
const ProfileAnswer = z.strictObject({ profile: Profile });

export const LauncherApp = z
  .strictObject({
    id,
    name: z.string(),
    description: z.string(),
    url: z.string(),
    icon: z.string(),
    status: z.string(),
    statusKind: z.string(),
    locked: z.boolean(),
    ask: z.string().nullable(),
    reason: z.string().nullable(),
    toolId: z.string().nullable(),
    clientId: z.string().nullable(),
  })
  .meta({ id: "App" });

const range = z.strictObject({ from: day, to: day });
const report = { app: z.literal("accounts"), version: z.string() };
const dates = { from: day.optional(), to: day.optional() };
const byKey = { 401: Problem, 503: Problem };
const done = z.strictObject({ ok: z.literal(true) });

interface Endpoint {
  method: "get" | "post" | "patch";
  path: string;
  title: string;
  about?: string;
  /** Who may call it: the shared cookie, a key, the introspection secret or anyone. */
  auth: "cookie" | "key" | "introspect" | "none";
  audience: "app" | "accounts";
  query?: z.ZodObject;
  body?: z.ZodType;
  answers: Record<number, z.ZodType>;
}

export const API = {
  session: {
    method: "get",
    path: "/api/session",
    title: "Who is signed in",
    about: "Always up to date: a session ended a second ago answers 401.",
    auth: "cookie",
    audience: "app",
    answers: { 200: Session, 401: SignedOut },
  },
  flags: {
    method: "get",
    path: "/api/me/flags",
    title: "Feature flags for this person",
    about: "A flag that is missing is off.",
    auth: "cookie",
    audience: "app",
    answers: { 200: z.strictObject({ flags: z.record(z.string(), z.boolean()) }), 401: Problem },
  },
  apps: {
    method: "get",
    path: "/api/me/apps",
    title: "Apps this person can open",
    auth: "cookie",
    audience: "app",
    answers: {
      200: z.strictObject({
        apps: z.array(LauncherApp),
        audience: z.string(),
        linked: z.array(z.strictObject({ id, name: z.string(), kind: z.string() })),
      }),
      401: Problem,
    },
  },
  profile: {
    method: "get",
    path: "/api/profile/me",
    title: "The person's profile",
    about: "Takes the cookie or an OIDC access token.",
    auth: "cookie",
    audience: "app",
    answers: { 200: ProfileAnswer, 401: Problem },
  },
  saveProfile: {
    method: "patch",
    path: "/api/profile/me",
    title: "Change the profile",
    about: "Send only what changes. Work fields are ignored for people outside LifeSmart.",
    auth: "cookie",
    audience: "app",
    body: z
      .object({
        name: z.string(),
        image: z.string().nullable(),
        jobTitle: z.string().nullable(),
        employeeType: z.string().nullable(),
        organisation: z.string().nullable(),
        timezone: z.string().nullable(),
        themePreference: z.enum(["system", "light", "dark"]),
        notifyEmailProduct: z.boolean(),
        notifyEmailSecurity: z.boolean(),
        notifyEmailInvites: z.boolean(),
        notifyEmailWeekly: z.boolean(),
      })
      .partial(),
    answers: { 200: ProfileAnswer, 400: Problem, 401: Problem, 403: Problem, 404: Problem },
  },
  switchOrganisation: {
    method: "post",
    path: "/api/me/active-org",
    title: "Switch organisation",
    about: "Changes which organisation this session is for. Load the page again afterwards.",
    auth: "cookie",
    audience: "app",
    body: z.object({ organisationId: id }),
    answers: { 200: done, 400: Problem, 401: Problem, 403: Problem },
  },
  firebaseToken: {
    method: "post",
    path: "/api/firebase-token",
    title: "A Firebase sign-in token",
    about: "For apps that still read Firestore. Call it from a lifesmartfinance.com page.",
    auth: "cookie",
    audience: "app",
    body: z.object({ projectId: z.string() }),
    answers: {
      200: z.strictObject({
        token: z.string(),
        uid: z.string(),
        expiresIn: z.int().meta({ description: "Seconds." }),
      }),
      401: Problem,
      403: Problem,
      404: Problem,
    },
  },
  introspect: {
    method: "post",
    path: "/api/keys/introspect",
    title: "Check an API key",
    about:
      "For servers. Send the visitor's `ip` and the `endpoint` they called, or a key tied to a network is refused.",
    auth: "introspect",
    audience: "app",
    body: z.object({
      token: z.string().meta({ description: "The key you were given." }),
      app: z.string().optional().meta({ description: "Refuse keys made for another app." }),
      ip: z.string().optional(),
      endpoint: z.string().optional().meta({ description: "Like `GET /summary`. No query." }),
    }),
    answers: {
      200: z.strictObject({
        active: z.boolean(),
        app: z.string().optional(),
        scopes: strings.optional(),
        label: z.string().optional(),
        expires_at: when.nullable().optional(),
        key_id: id.optional(),
        reason: z.enum(["revoked", "expired", "wrong_app", "network", "rate"]).optional(),
        retry_after: z.int().optional().meta({ description: "Seconds, when `reason` is `rate`." }),
      }),
      400: Problem,
      401: Problem,
      429: Problem,
      503: Problem,
    },
  },
  analyticsHealth: {
    method: "get",
    path: "/api/analytics/v1/health",
    title: "Analytics: is it up",
    auth: "none",
    audience: "app",
    answers: {
      200: z.strictObject({ ...report, ok: z.boolean(), time: when, build: z.string() }),
    },
  },
  analyticsMetrics: {
    method: "get",
    path: "/api/analytics/v1/metrics",
    title: "Analytics: what is counted",
    auth: "key",
    audience: "app",
    answers: {
      200: z.strictObject({
        ...report,
        metrics: z.array(z.strictObject({ name: z.string(), description: z.string() })),
      }),
      ...byKey,
    },
  },
  analyticsSummary: {
    method: "get",
    path: "/api/analytics/v1/summary",
    title: "Analytics: totals",
    about: "The last 28 days unless you say otherwise.",
    auth: "key",
    audience: "app",
    query: z.object(dates),
    answers: {
      200: z.strictObject({
        ...report,
        range,
        generatedAt: when,
        metrics: z.record(z.string(), z.number()),
        sources: strings,
      }),
      ...byKey,
    },
  },
  analyticsTimeseries: {
    method: "get",
    path: "/api/analytics/v1/timeseries",
    title: "Analytics: one number over time",
    auth: "key",
    audience: "app",
    query: z.object({
      ...dates,
      metric: z.enum(["users_created", "sessions_created"]).optional(),
      interval: z.enum(["day", "week"]).optional(),
    }),
    answers: {
      200: z.strictObject({
        app: report.app,
        metric: z.string(),
        interval: z.enum(["day", "week"]),
        points: z.array(z.strictObject({ date: day, value: z.number() })),
      }),
      400: Problem,
      ...byKey,
    },
  },
  analyticsEvents: {
    method: "get",
    path: "/api/analytics/v1/events",
    title: "Analytics: sign-ins by app",
    auth: "key",
    audience: "app",
    query: z.object({ ...dates, limit: z.int().min(1).max(100).optional() }),
    answers: {
      200: z.strictObject({
        ...report,
        range,
        events: z.array(z.strictObject({ name: z.string(), count: z.int() })),
      }),
      ...byKey,
    },
  },
  health: {
    method: "get",
    path: "/api/health",
    title: "Is it running",
    auth: "none",
    audience: "app",
    about: "Also says which commit it is running, so that a release can be checked.",
    answers: {
      200: z.strictObject({
        ok: z.literal(true),
        service: z.literal("accounts"),
        commit: z.string().nullable(),
      }),
    },
  },
  ready: {
    method: "get",
    path: "/api/health/ready",
    title: "Can it serve people",
    about: "Also checks the database, its migrations and the settings. For uptime monitors.",
    auth: "none",
    audience: "app",
    answers: Object.fromEntries(
      [200, 503].map((status) => [
        status,
        z.strictObject({
          ok: z.boolean(),
          service: z.literal("accounts"),
          checks: z.array(z.strictObject({ name: z.string(), ok: z.boolean() })),
        }),
      ]),
    ),
  },

  // ---- Our own pages
  stepUpMethods: {
    method: "get",
    path: "/api/me/step-up",
    title: "Ways to confirm it is you",
    auth: "cookie",
    audience: "accounts",
    answers: {
      200: z.strictObject({
        methods: z.strictObject({
          password: z.boolean(),
          totp: z.boolean(),
          passkey: z.boolean(),
          email: z.boolean(),
        }),
      }),
      401: Problem,
    },
  },
  stepUp: {
    method: "post",
    path: "/api/me/step-up",
    title: "Confirm it is you",
    auth: "cookie",
    audience: "accounts",
    body: z.object({ method: z.string(), value: z.string().optional() }),
    answers: { 200: done, 400: Problem, 401: Problem, 403: Problem, 429: Problem },
  },
  inviteRequest: {
    method: "post",
    path: "/api/invite-request",
    title: "Ask for a new invitation",
    auth: "none",
    audience: "accounts",
    body: z.object({ email: z.string(), token: z.string().optional() }),
    answers: {
      200: z.strictObject({ ok: z.literal(true), notified: z.int().optional() }),
      400: Problem,
      403: Problem,
      429: Problem,
    },
  },
  totpQr: {
    method: "post",
    path: "/api/security/totp-qr",
    title: "Authenticator setup code",
    auth: "cookie",
    audience: "accounts",
    body: z.object({ uri: z.string() }),
    answers: { 200: z.strictObject({ svg: z.string() }), 400: Problem, 401: Problem, 403: Problem },
  },
  avatar: {
    method: "post",
    path: "/api/profile/avatar",
    title: "Save a photo",
    auth: "cookie",
    audience: "accounts",
    answers: {
      200: z.strictObject({ url: z.string(), profile: Profile }),
      400: Problem,
      401: Problem,
      403: Problem,
      404: Problem,
      503: Problem,
    },
  },
} as const satisfies Record<string, Endpoint>;

export type ApiName = keyof typeof API;
export const ENDPOINTS: Record<ApiName, Endpoint> = API;

type Entries = (typeof API)[ApiName];
/** The answer to a call that worked. */
export type Answer<N extends ApiName> = (typeof API)[N]["answers"] extends { 200: infer S }
  ? S extends z.ZodType
    ? z.infer<S>
    : never
  : never;

export type Method = "GET" | "POST" | "PATCH";
export type PathFor<M extends Method> = Extract<Entries, { method: Lowercase<M> }>["path"];
type Find<P extends string, M extends Method> = {
  [N in ApiName]: (typeof API)[N] extends { path: P; method: Lowercase<M> } ? N : never;
}[ApiName];
/** For the browser's `call()`: what a path answers with, and what it must be sent. */
export type AnswerAt<P extends string, M extends Method> =
  Find<P, M> extends infer N extends ApiName ? Answer<N> : never;
export type BodyAt<P extends string, M extends Method> =
  Find<P, M> extends infer N extends ApiName
    ? (typeof API)[N] extends { body: infer B extends z.ZodType }
      ? z.input<B>
      : undefined
    : never;

export function contractFor(method: string, path: string): Endpoint | undefined {
  return Object.values(ENDPOINTS).find((e) => e.method === method.toLowerCase() && e.path === path);
}
