/** Shapes shared by the Worker API and the React UI. Counts only: no personal data. */

export type SourceState = "live" | "demo" | "off" | "error";

export interface Sources {
  ga4: SourceState;
  cloudflare: SourceState;
  enquiries: SourceState;
  appApis: SourceState;
}

export interface AppApiRow {
  app: string;
  name: string;
  status: "ok" | "missing_key" | "error" | "disabled";
  statusCode?: number;
  message?: string;
  metrics?: Record<string, number>;
}

export interface TrendPoint {
  date: string; // YYYY-MM-DD
  visitors: number;
  sessions: number;
  cfVisits: number;
}

export interface Totals {
  visitors: number;
  sessions: number;
  pageViews: number;
  cfVisits: number;
  cfPageViews: number;
}

export interface AppSummary {
  id: string;
  name: string;
  tagline: string;
  url: string;
  color: string;
  hasGa4: boolean;
  note?: string;
  current: Totals;
  previous: Totals;
  spark: number[];
}

export interface EnquiryCounts {
  total: number;
  previous: number;
  quote: number;
  signup: number;
  byOrg: { school: number; business: number; charity: number };
  byStatus: { new: number; contacted: number; won: number; closed: number };
  flagged: number;
  byDay: { date: string; count: number }[];
  /** Page the form was opened from (a site path, never personal data). */
  bySource: { path: string; count: number }[];
}

export interface OverviewResponse {
  range: number;
  from: string;
  to: string;
  generatedAt: string;
  sources: Sources;
  current: Totals;
  previous: Totals;
  trend: TrendPoint[];
  apps: AppSummary[];
  enquiries: Pick<EnquiryCounts, "total" | "previous" | "quote" | "signup" | "byOrg"> | null;
  /** First-party Analytics API v1 summaries per app (graceful when keys missing). */
  appApis: AppApiRow[];
}

export interface PageRow {
  path: string;
  views: number;
  visitors: number;
}

export interface BreakdownRow {
  label: string;
  value: number;
}

/** Country, device, and channel. Country is never finer than a country. */
export interface Breakdowns {
  country: BreakdownRow[];
  device: BreakdownRow[];
  channel: BreakdownRow[];
}

export interface FocusResponse {
  kind: "page" | "event";
  key: string;
  from: string;
  to: string;
  total: number;
  trend: { date: string; count: number }[];
  /** Events on a page, or pages for an event. Paths are redacted. */
  related: { name: string; count: number }[];
}

export interface EventRow {
  name: string;
  count: number;
  previous: number;
}

export interface AppDetailResponse {
  range: number;
  from: string;
  to: string;
  generatedAt: string;
  sources: Sources;
  app: Omit<AppSummary, "current" | "previous" | "spark">;
  current: Totals & { engagementRate: number; avgSessionSeconds: number };
  previous: Totals;
  trend: TrendPoint[];
  topPages: PageRow[];
  cfTopPaths: PageRow[];
  /** Null when this app has no GA4 stream. */
  breakdowns: Breakdowns | null;
  events: EventRow[];
  conversions: { event: string; label: string; count: number; previous: number }[];
  enquiries: EnquiryCounts | null;
  appApi: AppApiRow | null;
}

export interface MeResponse {
  signedIn: boolean;
  allowed: boolean;
  name?: string;
  email?: string;
  env: string;
  version: string;
  ssoConfigured: boolean;
}
