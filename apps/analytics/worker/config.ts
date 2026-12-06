/**
 * Which app lives where. Public IDs only (GA4 property / stream / measurement IDs and
 * hostnames are not secrets). Secrets live in Worker secrets, see env.ts.
 *
 * GA4 layout on humzabutt1711@gmail.com (1 Dec 2026):
 *   - 566627429 "LifeSmart Marketing Site" (account 417706913): marketing, G-GTM1TM0984
 *   - 566218074 "LifeSmart Suite" (account 417706913): Budget Tool, G-4PWJM2848E
 *   - 526706924 "lifesmart-home" (Firebase, account 346682429): one web stream per app
 * A property shared by several apps is split by `streamId` and then by `hostName`, so staging,
 * preview and localhost traffic in the same stream never reaches the production numbers.
 */

export type AppId =
  | "marketing"
  | "buzzer"
  | "quiz"
  | "home"
  | "networth"
  | "budget"
  | "lifebalance"
  | "spzero"
  | "cafe"
  | "balinca"
  | "accounts"
  | "calculator";

export interface Ga4Source {
  propertyId: string;
  streamId: string;
  measurementId: string;
}

export interface AppConfig {
  id: AppId;
  name: string;
  tagline: string;
  url: string;
  /**
   * Host the dashboard calls for /api/analytics/v1. Defaults to `url`.
   * Net Worth's branded host answers browsers, but Worker subrequests get
   * Cloudflare 522 because the web `/*` route and the API `/api/*` route share it.
   */
  apiUrl?: string;
  /** Production hostnames. Used for both GA4 (hostName) and Cloudflare Web Analytics (requestHost). */
  hosts: string[];
  /** GA4 stream this app reports into, or null when it has none. */
  ga4: Ga4Source | null;
  /** Events from the shared catalogue that count as a conversion for this app. */
  conversions: { event: string; label: string }[];
  /** Pupil-facing apps never load GA4 (ADR 0001). Shown as a note, not an error. */
  note?: string;
  /** Pulls enquiry counts from the marketing D1 table. */
  enquiries?: boolean;
  /** Accent for charts, from the LifeSmart palette. */
  color: string;
  /**
   * Central key-registry app id (keys/apps.json) used for ANALYTICS_APP_KEY_* secrets.
   * Defaults to `id` when omitted. Needed when dashboard ids differ (quiz→fq, buzzer→live).
   */
  keyAppId?: string;
  /** Path prefix for the Analytics API v1 on this app. */
  analyticsPath?: string;
}

export const PROPERTY_HOME = "526706924";
export const PROPERTY_SUITE = "566218074";
export const PROPERTY_MARKETING = "566627429";

export const APPS: AppConfig[] = [
  {
    id: "marketing",
    name: "Marketing site",
    tagline: "lifesmartfinance.com",
    url: "https://lifesmartfinance.com",
    hosts: ["lifesmartfinance.com", "www.lifesmartfinance.com"],
    ga4: { propertyId: PROPERTY_MARKETING, streamId: "16458236214", measurementId: "G-GTM1TM0984" },
    conversions: [
      { event: "cta_clicked", label: "CTA clicks" },
      { event: "outbound_link_clicked", label: "Clicks to apps" },
    ],
    enquiries: true,
    color: "#1fcb6a",
  },
  {
    id: "buzzer",
    name: "LifeSmart.live",
    tagline: "Classroom game shows",
    url: "https://lifesmart.live",
    hosts: ["lifesmart.live", "www.lifesmart.live"],
    ga4: { propertyId: PROPERTY_HOME, streamId: "16437101509", measurementId: "G-KCCBB49XFT" },
    conversions: [
      { event: "sign_up", label: "Teacher sign-ups" },
      { event: "lesson_completed", label: "Lessons completed" },
    ],
    note: "Pupil screens never load GA4, so GA4 counts teachers and visitors only.",
    color: "#14616e",
    keyAppId: "live",
  },
  {
    id: "quiz",
    name: "Financial Quiz",
    tagline: "Quizzes for schools and teams",
    url: "https://financial-quiz.lifesmartfinance.com",
    hosts: ["financial-quiz.lifesmartfinance.com"],
    ga4: { propertyId: PROPERTY_HOME, streamId: "16436903298", measurementId: "G-10C97YCP9F" },
    conversions: [
      { event: "tool_completed", label: "Quiz completions" },
      { event: "sign_up", label: "Sign-ups" },
    ],
    color: "#8a5a00",
    keyAppId: "fq",
  },
  {
    id: "home",
    name: "LifeSmart Home",
    tagline: "Lessons and tools hub",
    url: "https://home.lifesmartfinance.com",
    hosts: ["home.lifesmartfinance.com"],
    ga4: { propertyId: PROPERTY_HOME, streamId: "13696961649", measurementId: "G-9EH39WQP6E" },
    conversions: [
      { event: "sign_up", label: "Sign-ups" },
      { event: "tool_completed", label: "Tools completed" },
    ],
    color: "#a63f1c",
  },
  {
    id: "networth",
    name: "Net Worth Tool",
    tagline: "Track what you own and owe",
    url: "https://networthtool.lifesmartfinance.com",
    apiUrl: "https://networth-tool-api-production.lifesmart.workers.dev",
    hosts: ["networthtool.lifesmartfinance.com"],
    ga4: { propertyId: PROPERTY_HOME, streamId: "16437093912", measurementId: "G-7YGYJDJPC7" },
    conversions: [
      { event: "sign_up", label: "Sign-ups" },
      { event: "lesson_completed", label: "Lessons completed" },
    ],
    color: "#5b4bd6",
  },
  {
    id: "budget",
    name: "Budget Tool",
    tagline: "Plan a monthly budget",
    url: "https://budget.lifesmartfinance.com",
    hosts: ["budget.lifesmartfinance.com"],
    ga4: { propertyId: PROPERTY_SUITE, streamId: "16440256048", measurementId: "G-4PWJM2848E" },
    conversions: [
      { event: "tool_started", label: "Budgets started" },
      { event: "tool_completed", label: "Budgets finished" },
    ],
    color: "#0f8f8f",
  },
  {
    id: "lifebalance",
    name: "Life Balance",
    tagline: "Wellbeing wheel",
    url: "https://lifebalance.lifesmartfinance.com",
    hosts: ["lifebalance.lifesmartfinance.com"],
    ga4: { propertyId: PROPERTY_HOME, streamId: "16436989648", measurementId: "G-GRWNK02CK5" },
    conversions: [
      { event: "tool_completed", label: "Wheels completed" },
      { event: "result_exported", label: "Results exported" },
    ],
    color: "#c2417a",
  },
  {
    id: "spzero",
    name: "SPZero",
    tagline: "Spending challenge",
    url: "https://spzero.lifesmartfinance.com",
    hosts: ["spzero.lifesmartfinance.com"],
    ga4: { propertyId: PROPERTY_HOME, streamId: "16437079993", measurementId: "G-JRSWNFSKVT" },
    conversions: [{ event: "tool_completed", label: "Challenges completed" }],
    note: "Runs as a pupil surface, so GA4 stays off. Visitors come from Cloudflare Web Analytics.",
    color: "#3d7bd9",
  },
  {
    id: "cafe",
    name: "Keep the Cafe Open",
    tagline: "Lady Fatemah Trust session",
    url: "https://cafe.lifesmartfinance.com",
    hosts: ["cafe.lifesmartfinance.com"],
    ga4: null,
    keyAppId: "cafe",
    conversions: [],
    note: "Pupil phones never load GA4. The summary API returns session counts only, with no names.",
    color: "#097734",
  },
  {
    id: "balinca",
    name: "Balinca",
    tagline: "Investing game",
    url: "https://balinca.lifesmartfinance.com",
    hosts: ["balinca.lifesmartfinance.com"],
    ga4: null,
    conversions: [],
    note: "Not on the shared analytics package yet (Firebase Analytics only), so no GA4 stream here.",
    color: "#6c7a3a",
  },
  {
    id: "accounts",
    name: "Accounts",
    tagline: "LifeSmart sign-in",
    url: "https://accounts.lifesmartfinance.com",
    hosts: ["accounts.lifesmartfinance.com"],
    ga4: null,
    conversions: [],
    note: "No GA4 by design. Page loads come from Cloudflare Web Analytics. First-party metrics via App APIs.",
    color: "#4f5368",
  },
  {
    id: "calculator",
    name: "Calculator",
    tagline: "Compound interest widget",
    url: "https://spzero-widget.lifesmart.workers.dev",
    hosts: ["spzero-widget.lifesmart.workers.dev"],
    ga4: { propertyId: PROPERTY_HOME, streamId: "16437101857", measurementId: "G-STJNB940VW" },
    conversions: [{ event: "tool_completed", label: "Calculations finished" }],
    color: "#2f6fed",
  },
];

export const APP_BY_ID = new Map(APPS.map((a) => [a.id, a]));

export function appById(id: string): AppConfig | undefined {
  return APP_BY_ID.get(id as AppId);
}

/** Every GA4 property the dashboard reads; the service account needs Viewer on each. */
export function ga4Properties(apps: AppConfig[] = APPS): string[] {
  return [...new Set(apps.flatMap((a) => (a.ga4 ? [a.ga4.propertyId] : [])))];
}

export const RANGES = [7, 28, 90] as const;
export type RangeDays = (typeof RANGES)[number];

export function parseRange(value: string | undefined | null): RangeDays {
  const n = Number(value);
  return (RANGES as readonly number[]).includes(n) ? (n as RangeDays) : 28;
}

/**
 * Optional per-environment overrides, e.g. to point staging at different streams:
 * GA4_PROPERTY_OVERRIDES='{"marketing":{"propertyId":"1","streamId":"2","measurementId":"G-X"}}'
 */
export function resolveApps(overridesJson?: string): AppConfig[] {
  if (!overridesJson?.trim()) return APPS;
  let parsed: Record<string, Partial<Ga4Source> | null>;
  try {
    parsed = JSON.parse(overridesJson) as Record<string, Partial<Ga4Source> | null>;
  } catch {
    return APPS;
  }
  return APPS.map((app) => {
    if (!(app.id in parsed)) return app;
    const o = parsed[app.id];
    if (o === null) return { ...app, ga4: null };
    if (!o?.propertyId || !o.streamId) return app;
    return {
      ...app,
      ga4: {
        propertyId: String(o.propertyId),
        streamId: String(o.streamId),
        measurementId: String(o.measurementId ?? ""),
      },
    };
  });
}
