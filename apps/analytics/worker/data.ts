/** Builds the overview and per-app responses from GA4, Cloudflare Web Analytics and D1, or demo data. */
import { appApisMode, fetchAppApis } from "./app-apis";
import { cached } from "./cache";
import { rumQuery } from "./cloudflare";
import type { AppConfig, RangeDays } from "./config";
import { gaDate, windowFor, type Window } from "./dates";
import {
  demoBreakdowns,
  demoEnquiries,
  demoEvents,
  demoPages,
  demoTotals,
  demoTrend,
} from "./demo";
import { enquiryCounts } from "./enquiries";
import type { Env } from "./env";
import {
  batchRunReports,
  parseServiceAccount,
  rowsOf,
  streamHostFilter,
  type FilterExpression,
  type RunReportRequest,
  type RunReportResponse,
  type ServiceAccount,
} from "./ga4";
import type {
  AppApiRow,
  AppDetailResponse,
  AppSummary,
  BreakdownRow,
  Breakdowns,
  EnquiryCounts,
  FocusResponse,
  OverviewResponse,
  PageRow,
  SourceState,
  Sources,
  Totals,
  TrendPoint,
} from "./types";

const TTL = { ga4: 15 * 60, cloudflare: 10 * 60, enquiries: 5 * 60, appApis: 5 * 60 };

export interface DataDeps {
  env: Env;
  apps: AppConfig[];
  ctx?: Pick<ExecutionContext, "waitUntil">;
  fetchImpl?: typeof fetch;
  now?: Date;
  refresh?: boolean;
}

export function sourceModes(
  env: Env,
  apps: AppConfig[] = [],
): {
  ga4: "live" | "demo" | "off";
  cloudflare: "live" | "demo" | "off";
  enquiries: "live" | "demo" | "off";
  appApis: "live" | "off";
} {
  const demo = (env.DEMO_MODE ?? "auto").trim().toLowerCase();
  if (demo === "on" || demo === "true") {
    return { ga4: "demo", cloudflare: "demo", enquiries: "demo", appApis: appApisMode(env, apps) };
  }
  const fallback = demo === "off" || demo === "false" ? "off" : "demo";
  return {
    ga4: parseServiceAccount(env.GA_SERVICE_ACCOUNT_JSON) ? "live" : fallback,
    cloudflare: env.CF_API_TOKEN?.trim() && env.CF_ACCOUNT_ID?.trim() ? "live" : fallback,
    enquiries: env.ENQUIRIES_DB ? "live" : fallback,
    appApis: appApisMode(env, apps),
  };
}

const zero = (): Totals => ({
  visitors: 0,
  sessions: 0,
  pageViews: 0,
  cfVisits: 0,
  cfPageViews: 0,
});

/** Strip query strings and anything that looks like an identifier, as the shared package does. */
export function redactPath(input: string): string {
  let p = String(input || "/")
    .split("#")[0]!
    .split("?")[0]!;
  if (!p.startsWith("/")) p = `/${p}`;
  return p
    .split("/")
    .map((seg) =>
      !seg
        ? seg
        : seg.includes("@") ||
            /^[0-9a-f-]{16,}$/i.test(seg) ||
            /^\d{4,}$/.test(seg) ||
            seg.length > 40 ||
            (/\d/.test(seg) && /^[A-Z0-9]{5,8}$/.test(seg))
          ? ":id"
          : seg,
    )
    .join("/")
    .slice(0, 120);
}

/** A path the UI already shows. Identifier segments are the literal `:id`. */
export function isSafePageKey(path: string): boolean {
  if (!path.startsWith("/") || path.length > 120 || path.includes("?") || path.includes("#"))
    return false;
  return path
    .split("/")
    .every((seg) => seg === "" || seg === ":id" || /^[A-Za-z0-9._~+-]+$/.test(seg));
}

export function isSafeEventKey(name: string): boolean {
  return /^[A-Za-z][A-Za-z0-9_]{0,79}$/.test(name);
}

function escapeRegExp(value: string): string {
  return value.replace(/[\\^$.*+?()[\]{}|]/g, "\\$&");
}

/**
 * Match the redacted path in GA4. Exact when every segment is public.
 * `:id` becomes a single path segment so the identifier itself is never queried.
 */
export function pagePathFilter(path: string): FilterExpression {
  if (!isSafePageKey(path)) throw new FocusInputError();
  if (!path.split("/").includes(":id")) {
    return {
      filter: { fieldName: "pagePath", stringFilter: { value: path, matchType: "EXACT" } },
    };
  }
  const pattern = path
    .split("/")
    .map((seg) => (seg === ":id" ? "[^/]+" : escapeRegExp(seg)))
    .join("/");
  return {
    filter: {
      fieldName: "pagePath",
      stringFilter: { value: `^${pattern}$`, matchType: "FULL_REGEXP" },
    },
  };
}

export class FocusInputError extends Error {
  constructor() {
    super("bad_focus");
  }
}

function combineFilters(base: FilterExpression, extra: FilterExpression): FilterExpression {
  return {
    andGroup: {
      expressions: [
        ...(base.andGroup?.expressions ?? [base]),
        ...(extra.andGroup?.expressions ?? [extra]),
      ],
    },
  };
}

function dimensionLabel(dimension: string, value: string): string {
  if (!value || value === "(not set)") return "Not set";
  if (dimension === "deviceCategory") return value.charAt(0).toUpperCase() + value.slice(1);
  return value;
}

function breakdownRows(
  report: RunReportResponse | undefined,
  dimension: string,
  metric: string,
): BreakdownRow[] {
  const merged = new Map<string, number>();
  for (const row of rowsOf(report ?? {})) {
    const label = dimensionLabel(dimension, String(row[dimension] ?? ""));
    merged.set(label, (merged.get(label) ?? 0) + Number(row[metric] ?? 0));
  }
  return [...merged]
    .map(([label, value]) => ({ label, value }))
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value)
    .slice(0, 8);
}

// --- GA4 ------------------------------------------------------------------------------------

interface GaOverview {
  totals: Map<string, { current: Totals; previous: Totals }>;
  trend: Map<string, Map<string, { visitors: number; sessions: number }>>;
}

async function gaOverview(
  sa: ServiceAccount,
  apps: AppConfig[],
  win: Window,
  deps: DataDeps,
): Promise<GaOverview> {
  const byProperty = new Map<string, AppConfig[]>();
  for (const app of apps)
    if (app.ga4)
      byProperty.set(app.ga4.propertyId, [...(byProperty.get(app.ga4.propertyId) ?? []), app]);
  const out: GaOverview = { totals: new Map(), trend: new Map() };
  await Promise.all(
    [...byProperty].map(async ([propertyId, list]) => {
      const streamToApp = new Map(list.map((a) => [a.ga4!.streamId, a.id]));
      const filter = streamHostFilter(
        [...streamToApp.keys()],
        list.flatMap((a) => a.hosts),
      );
      const requests: RunReportRequest[] = [
        {
          dateRanges: [
            { startDate: win.from, endDate: win.to, name: "current" },
            { startDate: win.prevFrom, endDate: win.prevTo, name: "previous" },
          ],
          dimensions: [{ name: "streamId" }],
          metrics: [{ name: "activeUsers" }, { name: "sessions" }, { name: "screenPageViews" }],
          dimensionFilter: filter,
        },
        {
          dateRanges: [{ startDate: win.from, endDate: win.to }],
          dimensions: [{ name: "streamId" }, { name: "date" }],
          metrics: [{ name: "activeUsers" }, { name: "sessions" }],
          dimensionFilter: filter,
          limit: 5000,
        },
      ];
      const [totals, trend] = await batchRunReports(sa, propertyId, requests, deps.fetchImpl);
      for (const r of rowsOf(totals!)) {
        const id = streamToApp.get(String(r.streamId));
        if (!id) continue;
        const entry = out.totals.get(id) ?? { current: zero(), previous: zero() };
        const t = r.dateRange === "previous" ? entry.previous : entry.current;
        t.visitors += Number(r.activeUsers);
        t.sessions += Number(r.sessions);
        t.pageViews += Number(r.screenPageViews);
        out.totals.set(id, entry);
      }
      for (const r of rowsOf(trend!)) {
        const id = streamToApp.get(String(r.streamId));
        if (!id) continue;
        const m = out.trend.get(id) ?? new Map();
        m.set(gaDate(String(r.date)), {
          visitors: Number(r.activeUsers),
          sessions: Number(r.sessions),
        });
        out.trend.set(id, m);
      }
    }),
  );
  return out;
}

// --- Cloudflare Web Analytics ---------------------------------------------------------------

interface CfOverview {
  current: Map<string, { visits: number; views: number }>;
  previous: Map<string, { visits: number; views: number }>;
  trend: Map<string, Map<string, number>>;
}

async function cfOverview(
  env: Env,
  apps: AppConfig[],
  win: Window,
  deps: DataDeps,
): Promise<CfOverview> {
  const hostToApp = new Map(apps.flatMap((a) => a.hosts.map((h) => [h, a.id] as const)));
  const hosts = [...hostToApp.keys()];
  const [cur, prev] = await Promise.all([
    rumQuery(
      env.CF_API_TOKEN!,
      env.CF_ACCOUNT_ID!,
      { from: win.from, to: win.to, hosts, dims: ["date", "requestHost"], limit: 5000 },
      deps.fetchImpl,
    ),
    rumQuery(
      env.CF_API_TOKEN!,
      env.CF_ACCOUNT_ID!,
      { from: win.prevFrom, to: win.prevTo, hosts, dims: ["requestHost"] },
      deps.fetchImpl,
    ),
  ]);
  const out: CfOverview = { current: new Map(), previous: new Map(), trend: new Map() };
  for (const g of cur) {
    const id = hostToApp.get(g.dimensions.requestHost ?? "");
    if (!id) continue;
    const c = out.current.get(id) ?? { visits: 0, views: 0 };
    c.visits += g.sum.visits;
    c.views += g.count;
    out.current.set(id, c);
    const t = out.trend.get(id) ?? new Map<string, number>();
    t.set(g.dimensions.date!, (t.get(g.dimensions.date!) ?? 0) + g.sum.visits);
    out.trend.set(id, t);
  }
  for (const g of prev) {
    const id = hostToApp.get(g.dimensions.requestHost ?? "");
    if (!id) continue;
    const c = out.previous.get(id) ?? { visits: 0, views: 0 };
    c.visits += g.sum.visits;
    c.views += g.count;
    out.previous.set(id, c);
  }
  return out;
}

// --- Helpers --------------------------------------------------------------------------------

async function attempt<T>(
  mode: "live" | "demo" | "off",
  live: () => Promise<T>,
): Promise<{ state: SourceState; value: T | null }> {
  if (mode !== "live") return { state: mode, value: null };
  try {
    return { state: "live", value: await live() };
  } catch (err) {
    console.warn("analytics source failed:", err instanceof Error ? err.message : "unknown error");
    return { state: "error", value: null };
  }
}

function sum(list: Totals[]): Totals {
  return list.reduce(
    (a, b) => ({
      visitors: a.visitors + b.visitors,
      sessions: a.sessions + b.sessions,
      pageViews: a.pageViews + b.pageViews,
      cfVisits: a.cfVisits + b.cfVisits,
      cfPageViews: a.cfPageViews + b.cfPageViews,
    }),
    zero(),
  );
}

function summaryBase(app: AppConfig): Omit<AppSummary, "current" | "previous" | "spark"> {
  return {
    id: app.id,
    name: app.name,
    tagline: app.tagline,
    url: app.url,
    color: app.color,
    hasGa4: Boolean(app.ga4),
    ...(app.note ? { note: app.note } : {}),
  };
}

// --- Overview -------------------------------------------------------------------------------

export async function overview(range: RangeDays, deps: DataDeps): Promise<OverviewResponse> {
  const win = windowFor(range, deps.now);
  const modes = sourceModes(deps.env, deps.apps);
  const opts = (ttl: number) => ({ ttlSeconds: ttl, ctx: deps.ctx, refresh: deps.refresh });
  const sa = parseServiceAccount(deps.env.GA_SERVICE_ACCOUNT_JSON);

  const [ga, cf, enq, appApis] = await Promise.all([
    attempt(modes.ga4, () =>
      cached(`ga4:overview:${range}:${win.to}`, opts(TTL.ga4), () =>
        gaOverview(sa!, deps.apps, win, deps).then(serialiseGa),
      ).then(reviveGa),
    ),
    attempt(modes.cloudflare, () =>
      cached(`cf:overview:${range}:${win.to}`, opts(TTL.cloudflare), () =>
        cfOverview(deps.env, deps.apps, win, deps).then(serialiseCf),
      ).then(reviveCf),
    ),
    attempt(modes.enquiries, () =>
      cached(`enq:${range}:${win.to}`, opts(TTL.enquiries), () =>
        enquiryCounts(deps.env.ENQUIRIES_DB!, win),
      ),
    ),
    attempt(modes.appApis === "live" ? "live" : "off", () =>
      cached(`appapis:${range}:${win.to}`, opts(TTL.appApis), () =>
        fetchAppApis(deps.env, deps.apps, range, {
          fetchImpl: deps.fetchImpl,
          now: deps.now,
        }),
      ),
    ),
  ]);
  const sources: Sources = {
    ga4: ga.state,
    cloudflare: cf.state,
    enquiries: enq.state,
    appApis: appApis.state === "live" ? (appApis.value?.state ?? "live") : appApis.state,
  };

  const apps: AppSummary[] = deps.apps.map((app) => {
    const demoCur = demoTotals(app, win.days);
    const prevDays = windowFor(range, new Date(`${win.prevTo}T12:00:00Z`)).days;
    const demoPrev = demoTotals(app, prevDays);
    const current = zero();
    const previous = zero();
    if (ga.state === "demo") {
      Object.assign(current, pick(demoCur, ["visitors", "sessions", "pageViews"]));
      Object.assign(previous, pick(demoPrev, ["visitors", "sessions", "pageViews"]));
    }
    if (ga.value) {
      const t = ga.value.totals.get(app.id);
      if (t) {
        Object.assign(current, pick(t.current, ["visitors", "sessions", "pageViews"]));
        Object.assign(previous, pick(t.previous, ["visitors", "sessions", "pageViews"]));
      }
    }
    if (cf.state === "demo") {
      current.cfVisits = demoCur.cfVisits;
      current.cfPageViews = demoCur.cfPageViews;
      previous.cfVisits = demoPrev.cfVisits;
      previous.cfPageViews = demoPrev.cfPageViews;
    }
    if (cf.value) {
      const c = cf.value.current.get(app.id);
      const p = cf.value.previous.get(app.id);
      current.cfVisits = c?.visits ?? 0;
      current.cfPageViews = c?.views ?? 0;
      previous.cfVisits = p?.visits ?? 0;
      previous.cfPageViews = p?.views ?? 0;
    }
    const demoT = demoTrend(app, win.days);
    const spark = win.days.map((d, i) => {
      if (ga.state === "demo") return app.ga4 ? demoT[i]!.visitors : demoT[i]!.cfVisits;
      if (ga.value && app.ga4) return ga.value.trend.get(app.id)?.get(d)?.visitors ?? 0;
      if (cf.state === "demo") return demoT[i]!.cfVisits;
      return cf.value?.trend.get(app.id)?.get(d) ?? 0;
    });
    return { ...summaryBase(app), current, previous, spark };
  });
  apps.sort(
    (a, b) => b.current.visitors - a.current.visitors || b.current.cfVisits - a.current.cfVisits,
  );

  const trend: TrendPoint[] = win.days.map((date, i) => {
    const point = { date, visitors: 0, sessions: 0, cfVisits: 0 };
    for (const app of deps.apps) {
      if (ga.state === "demo" || cf.state === "demo") {
        const d = demoTrend(app, [date])[0]!;
        if (ga.state === "demo") {
          point.visitors += d.visitors;
          point.sessions += d.sessions;
        }
        if (cf.state === "demo") point.cfVisits += d.cfVisits;
      }
      const g = ga.value?.trend.get(app.id)?.get(date);
      if (g) {
        point.visitors += g.visitors;
        point.sessions += g.sessions;
      }
      point.cfVisits += cf.value?.trend.get(app.id)?.get(date) ?? 0;
    }
    void i;
    return point;
  });

  let enquiries: OverviewResponse["enquiries"] = null;
  const e =
    enq.state === "demo"
      ? demoEnquiries(win.days, windowFor(range, new Date(`${win.prevTo}T12:00:00Z`)).days)
      : enq.value;
  if (e)
    enquiries = {
      total: e.total,
      previous: e.previous,
      quote: e.quote,
      signup: e.signup,
      byOrg: e.byOrg,
    };

  const appApiRows: AppApiRow[] = (appApis.value?.apps ?? []).map((row) => {
    const cfg = deps.apps.find((a) => a.id === row.app);
    return {
      app: row.app,
      name: cfg?.name ?? row.app,
      status: row.status,
      statusCode: row.statusCode,
      message: row.message,
      metrics: row.metrics,
    };
  });

  return {
    range,
    from: win.from,
    to: win.to,
    generatedAt: new Date().toISOString(),
    sources,
    current: sum(apps.map((a) => a.current)),
    previous: sum(apps.map((a) => a.previous)),
    trend,
    apps,
    enquiries,
    appApis: appApiRows,
  };
}

function pick<T extends object, K extends keyof T>(obj: T, keys: K[]): Pick<T, K> {
  return Object.fromEntries(keys.map((k) => [k, obj[k]])) as Pick<T, K>;
}

// Maps do not survive JSON in the edge cache, so cache plain objects and revive them.
function serialiseGa(v: GaOverview) {
  return { totals: [...v.totals], trend: [...v.trend].map(([k, m]) => [k, [...m]] as const) };
}
function reviveGa(v: ReturnType<typeof serialiseGa>): GaOverview {
  return { totals: new Map(v.totals), trend: new Map(v.trend.map(([k, m]) => [k, new Map(m)])) };
}
function serialiseCf(v: CfOverview) {
  return {
    current: [...v.current],
    previous: [...v.previous],
    trend: [...v.trend].map(([k, m]) => [k, [...m]] as const),
  };
}
function reviveCf(v: ReturnType<typeof serialiseCf>): CfOverview {
  return {
    current: new Map(v.current),
    previous: new Map(v.previous),
    trend: new Map(v.trend.map(([k, m]) => [k, new Map(m)])),
  };
}

// --- Per app --------------------------------------------------------------------------------

interface GaDetail {
  current: Totals & { engagementRate: number; avgSessionSeconds: number };
  previous: Totals;
  trend: [string, { visitors: number; sessions: number }][];
  pages: PageRow[];
  events: { name: string; count: number; previous: number }[];
  breakdowns: Breakdowns;
}

async function gaDetail(
  sa: ServiceAccount,
  app: AppConfig,
  win: Window,
  deps: DataDeps,
): Promise<GaDetail> {
  const filter = streamHostFilter([app.ga4!.streamId], app.hosts);
  const both = [
    { startDate: win.from, endDate: win.to, name: "current" },
    { startDate: win.prevFrom, endDate: win.prevTo, name: "previous" },
  ];
  const cur = [{ startDate: win.from, endDate: win.to }];
  const [core, cuts] = await Promise.all([
    batchRunReports(
      sa,
      app.ga4!.propertyId,
      [
        {
          dateRanges: both,
          metrics: [
            { name: "activeUsers" },
            { name: "sessions" },
            { name: "screenPageViews" },
            { name: "engagementRate" },
            { name: "averageSessionDuration" },
          ],
          dimensionFilter: filter,
        },
        {
          dateRanges: cur,
          dimensions: [{ name: "date" }],
          metrics: [{ name: "activeUsers" }, { name: "sessions" }],
          dimensionFilter: filter,
          limit: 400,
        },
        {
          dateRanges: cur,
          dimensions: [{ name: "pagePath" }],
          metrics: [{ name: "screenPageViews" }, { name: "activeUsers" }],
          dimensionFilter: filter,
          orderBys: [{ metric: { metricName: "screenPageViews" }, desc: true }],
          limit: 25,
        },
        {
          dateRanges: both,
          dimensions: [{ name: "eventName" }],
          metrics: [{ name: "eventCount" }],
          dimensionFilter: filter,
          limit: 100,
        },
      ],
      deps.fetchImpl,
    ),
    batchRunReports(
      sa,
      app.ga4!.propertyId,
      [
        {
          dateRanges: cur,
          dimensions: [{ name: "country" }],
          metrics: [{ name: "activeUsers" }],
          dimensionFilter: filter,
          orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
          limit: 8,
        },
        {
          dateRanges: cur,
          dimensions: [{ name: "deviceCategory" }],
          metrics: [{ name: "activeUsers" }],
          dimensionFilter: filter,
          orderBys: [{ metric: { metricName: "activeUsers" }, desc: true }],
          limit: 8,
        },
        {
          dateRanges: cur,
          dimensions: [{ name: "sessionDefaultChannelGroup" }],
          metrics: [{ name: "sessions" }],
          dimensionFilter: filter,
          orderBys: [{ metric: { metricName: "sessions" }, desc: true }],
          limit: 8,
        },
      ],
      deps.fetchImpl,
    ),
  ]);
  const [totals, trend, pages, events] = core;
  const [country, device, channel] = cuts;
  const out: GaDetail = {
    current: { ...zero(), engagementRate: 0, avgSessionSeconds: 0 },
    previous: zero(),
    trend: [],
    pages: [],
    events: [],
    breakdowns: {
      country: breakdownRows(country, "country", "activeUsers"),
      device: breakdownRows(device, "deviceCategory", "activeUsers"),
      channel: breakdownRows(channel, "sessionDefaultChannelGroup", "sessions"),
    },
  };
  for (const r of rowsOf(totals!)) {
    const t = r.dateRange === "previous" ? out.previous : out.current;
    t.visitors = Number(r.activeUsers);
    t.sessions = Number(r.sessions);
    t.pageViews = Number(r.screenPageViews);
    if (r.dateRange !== "previous") {
      out.current.engagementRate = Number(r.engagementRate);
      out.current.avgSessionSeconds = Math.round(Number(r.averageSessionDuration));
    }
  }
  out.trend = rowsOf(trend!).map((r) => [
    gaDate(String(r.date)),
    { visitors: Number(r.activeUsers), sessions: Number(r.sessions) },
  ]);
  const merged = new Map<string, PageRow>();
  for (const r of rowsOf(pages!)) {
    const path = redactPath(String(r.pagePath));
    const row = merged.get(path) ?? { path, views: 0, visitors: 0 };
    row.views += Number(r.screenPageViews);
    row.visitors += Number(r.activeUsers);
    merged.set(path, row);
  }
  out.pages = [...merged.values()].sort((a, b) => b.views - a.views).slice(0, 10);
  const ev = new Map<string, { name: string; count: number; previous: number }>();
  for (const r of rowsOf(events!)) {
    const name = String(r.eventName);
    const e = ev.get(name) ?? { name, count: 0, previous: 0 };
    if (r.dateRange === "previous") e.previous += Number(r.eventCount);
    else e.count += Number(r.eventCount);
    ev.set(name, e);
  }
  out.events = [...ev.values()].sort((a, b) => b.count - a.count);
  return out;
}

interface CfDetail {
  current: { visits: number; views: number };
  previous: { visits: number; views: number };
  trend: [string, number][];
  paths: PageRow[];
}

async function cfDetail(env: Env, app: AppConfig, win: Window, deps: DataDeps): Promise<CfDetail> {
  const q = (from: string, to: string, dims: ("date" | "requestPath")[], limit?: number) =>
    rumQuery(
      env.CF_API_TOKEN!,
      env.CF_ACCOUNT_ID!,
      { from, to, hosts: app.hosts, dims, limit },
      deps.fetchImpl,
    );
  const [days, prev, paths] = await Promise.all([
    q(win.from, win.to, ["date"]),
    q(win.prevFrom, win.prevTo, ["date"]),
    q(win.from, win.to, ["requestPath"], 50),
  ]);
  const total = (gs: typeof days) =>
    gs.reduce((a, g) => ({ visits: a.visits + g.sum.visits, views: a.views + g.count }), {
      visits: 0,
      views: 0,
    });
  const merged = new Map<string, PageRow>();
  for (const g of paths) {
    const path = redactPath(g.dimensions.requestPath ?? "/");
    const row = merged.get(path) ?? { path, views: 0, visitors: 0 };
    row.views += g.count;
    row.visitors += g.sum.visits;
    merged.set(path, row);
  }
  return {
    current: total(days),
    previous: total(prev),
    trend: days.map((g) => [g.dimensions.date!, g.sum.visits]),
    paths: [...merged.values()].sort((a, b) => b.views - a.views).slice(0, 10),
  };
}

export async function appDetail(
  app: AppConfig,
  range: RangeDays,
  deps: DataDeps,
): Promise<AppDetailResponse> {
  const win = windowFor(range, deps.now);
  const prevDays = windowFor(range, new Date(`${win.prevTo}T12:00:00Z`)).days;
  const modes = sourceModes(deps.env, deps.apps);
  if (!app.ga4 && modes.ga4 !== "off") modes.ga4 = "off";
  const opts = (ttl: number) => ({ ttlSeconds: ttl, ctx: deps.ctx, refresh: deps.refresh });
  const sa = parseServiceAccount(deps.env.GA_SERVICE_ACCOUNT_JSON);
  const [ga, cf, enq, appApis] = await Promise.all([
    attempt(modes.ga4, () =>
      cached(`ga4:app:${app.id}:${range}:${win.to}`, opts(TTL.ga4), () =>
        gaDetail(sa!, app, win, deps),
      ),
    ),
    attempt(modes.cloudflare, () =>
      cached(`cf:app:${app.id}:${range}:${win.to}`, opts(TTL.cloudflare), () =>
        cfDetail(deps.env, app, win, deps),
      ),
    ),
    app.enquiries
      ? attempt(modes.enquiries, () =>
          cached(`enq:${range}:${win.to}`, opts(TTL.enquiries), () =>
            enquiryCounts(deps.env.ENQUIRIES_DB!, win),
          ),
        )
      : Promise.resolve({ state: "off" as SourceState, value: null }),
    attempt(modes.appApis === "live" ? "live" : "off", () =>
      cached(`appapis:app:${app.id}:${range}:${win.to}`, opts(TTL.appApis), () =>
        fetchAppApis(deps.env, [app], range, {
          fetchImpl: deps.fetchImpl,
          now: deps.now,
        }),
      ),
    ),
  ]);
  const sources: Sources = {
    ga4: app.ga4 ? ga.state : "off",
    cloudflare: cf.state,
    enquiries: enq.state,
    appApis: appApis.state === "live" ? (appApis.value?.state ?? "live") : appApis.state,
  };

  const current: AppDetailResponse["current"] = {
    ...zero(),
    engagementRate: 0,
    avgSessionSeconds: 0,
  };
  const previous = zero();
  const demoCur = demoTotals(app, win.days);
  const demoPrev = demoTotals(app, prevDays);
  let topPages: PageRow[] = [];
  let events: AppDetailResponse["events"] = [];
  let breakdowns: Breakdowns | null = app.ga4 ? { country: [], device: [], channel: [] } : null;
  const gaTrend = new Map<string, { visitors: number; sessions: number }>();
  const cfTrend = new Map<string, number>();

  if (ga.state === "demo") {
    Object.assign(current, pick(demoCur, ["visitors", "sessions", "pageViews"]), {
      engagementRate: 0.58,
      avgSessionSeconds: 146,
    });
    Object.assign(previous, pick(demoPrev, ["visitors", "sessions", "pageViews"]));
    topPages = demoPages(app, demoCur.pageViews);
    events = demoEvents(app, win.days, prevDays);
    breakdowns = demoBreakdowns(app, demoCur.visitors, demoCur.sessions);
    for (const t of demoTrend(app, win.days)) gaTrend.set(t.date, t);
  } else if (ga.value) {
    Object.assign(current, ga.value.current);
    Object.assign(previous, ga.value.previous);
    topPages = ga.value.pages;
    events = ga.value.events;
    breakdowns = ga.value.breakdowns;
    for (const [d, v] of ga.value.trend) gaTrend.set(d, v);
  }
  let cfTopPaths: PageRow[] = [];
  if (cf.state === "demo") {
    current.cfVisits = demoCur.cfVisits;
    current.cfPageViews = demoCur.cfPageViews;
    previous.cfVisits = demoPrev.cfVisits;
    previous.cfPageViews = demoPrev.cfPageViews;
    cfTopPaths = demoPages(app, demoCur.cfPageViews);
    for (const t of demoTrend(app, win.days)) cfTrend.set(t.date, t.cfVisits);
  } else if (cf.value) {
    current.cfVisits = cf.value.current.visits;
    current.cfPageViews = cf.value.current.views;
    previous.cfVisits = cf.value.previous.visits;
    previous.cfPageViews = cf.value.previous.views;
    cfTopPaths = cf.value.paths;
    for (const [d, v] of cf.value.trend) cfTrend.set(d, v);
  }
  const trend = win.days.map((date) => ({
    date,
    visitors: gaTrend.get(date)?.visitors ?? 0,
    sessions: gaTrend.get(date)?.sessions ?? 0,
    cfVisits: cfTrend.get(date) ?? 0,
  }));
  const eventMap = new Map(events.map((e) => [e.name, e]));
  const conversions = app.conversions.map((c) => ({
    ...c,
    count: eventMap.get(c.event)?.count ?? 0,
    previous: eventMap.get(c.event)?.previous ?? 0,
  }));
  const enquiries: EnquiryCounts | null = app.enquiries
    ? enq.state === "demo"
      ? demoEnquiries(win.days, prevDays)
      : (enq.value as EnquiryCounts | null)
    : null;

  const apiRow = appApis.value?.apps?.[0];
  const appApi: AppApiRow | null = apiRow
    ? {
        app: app.id,
        name: app.name,
        status: apiRow.status,
        statusCode: apiRow.statusCode,
        message: apiRow.message,
        metrics: apiRow.metrics,
      }
    : null;

  return {
    range,
    from: win.from,
    to: win.to,
    generatedAt: new Date().toISOString(),
    sources,
    app: summaryBase(app),
    current,
    previous,
    trend,
    topPages,
    cfTopPaths,
    breakdowns,
    events: events.slice(0, 15),
    conversions,
    enquiries,
    appApi,
  };
}

function spreadCounts(
  days: string[],
  total: number,
  weight: (date: string) => number,
): { date: string; count: number }[] {
  const weights = days.map(weight);
  const sum = weights.reduce((a, b) => a + b, 0);
  let left = total;
  return days.map((date, i) => {
    const count =
      i === days.length - 1 || sum === 0
        ? left
        : Math.max(0, Math.round((total * weights[i]!) / sum));
    left -= count;
    return { date, count };
  });
}

/** Daily series plus the other cut for one redacted page or one event name. */
export async function appFocus(
  app: AppConfig,
  range: RangeDays,
  kind: "page" | "event",
  key: string,
  deps: DataDeps,
): Promise<FocusResponse> {
  if (kind === "page") pagePathFilter(key);
  else if (!isSafeEventKey(key)) throw new FocusInputError();
  if (!app.ga4) throw new FocusInputError();

  const win = windowFor(range, deps.now);
  const modes = sourceModes(deps.env, deps.apps);
  const base: Omit<FocusResponse, "total" | "trend" | "related"> = {
    kind,
    key,
    from: win.from,
    to: win.to,
  };

  if (modes.ga4 === "off") {
    return { ...base, total: 0, trend: win.days.map((date) => ({ date, count: 0 })), related: [] };
  }

  if (modes.ga4 !== "live") {
    const pages = demoPages(app, demoTotals(app, win.days).pageViews);
    const events = demoEvents(app, win.days, win.days);
    const pageViews = pages.reduce((sum, row) => sum + row.views, 0) || 1;
    if (kind === "page") {
      const views = pages.find((row) => row.path === key)?.views ?? 0;
      const share = views / pageViews;
      const trend = spreadCounts(win.days, views, (date) => demoTotals(app, [date]).pageViews);
      return {
        ...base,
        total: views,
        trend,
        related: events
          .filter((row) => row.name !== "page_view")
          .map((row) => ({ name: row.name, count: Math.round(row.count * share) }))
          .filter((row) => row.count > 0)
          .slice(0, 8),
      };
    }
    const count = events.find((row) => row.name === key)?.count ?? 0;
    const share = count / pageViews;
    return {
      ...base,
      total: count,
      trend: spreadCounts(win.days, count, (date) => demoTotals(app, [date]).pageViews),
      related: pages
        .map((row) => ({ name: row.path, count: Math.round(row.views * share) }))
        .filter((row) => row.count > 0)
        .slice(0, 8),
    };
  }

  const sa = parseServiceAccount(deps.env.GA_SERVICE_ACCOUNT_JSON);
  if (!sa) throw new Error("GA4 is not configured");
  const metric = kind === "page" ? "screenPageViews" : "eventCount";
  const relatedMetric = "eventCount";
  const extra: FilterExpression =
    kind === "page"
      ? pagePathFilter(key)
      : {
          filter: { fieldName: "eventName", stringFilter: { value: key, matchType: "EXACT" } },
        };
  const filter = combineFilters(streamHostFilter([app.ga4.streamId], app.hosts), extra);
  const cur = [{ startDate: win.from, endDate: win.to }];

  return cached(
    `ga4:focus:v3:${app.id}:${range}:${win.to}:${kind}:${key}`,
    {
      ttlSeconds: TTL.ga4,
      ctx: deps.ctx,
      refresh: deps.refresh,
    },
    async () => {
      const [trendReport, relatedReport] = await batchRunReports(
        sa,
        app.ga4!.propertyId,
        [
          {
            dateRanges: cur,
            dimensions: [{ name: "date" }],
            metrics: [{ name: metric }],
            dimensionFilter: filter,
            limit: 400,
          },
          {
            dateRanges: cur,
            dimensions: [{ name: "pagePath" }, { name: "eventName" }],
            metrics: [{ name: relatedMetric }],
            dimensionFilter: filter,
            limit: 2000,
          },
        ],
        deps.fetchImpl,
      );
      const byDate = new Map<string, number>();
      for (const row of rowsOf(trendReport ?? {})) {
        const date = gaDate(String(row.date));
        byDate.set(date, (byDate.get(date) ?? 0) + Number(row[metric] ?? 0));
      }
      const trend = win.days.map((date) => ({ date, count: byDate.get(date) ?? 0 }));
      const related = new Map<string, number>();
      for (const row of rowsOf(relatedReport ?? {})) {
        const path = redactPath(String(row.pagePath ?? "/"));
        const eventName = String(row.eventName ?? "");
        if (kind === "page" ? path !== key : eventName !== key) continue;
        const name = kind === "page" ? eventName : path;
        related.set(name, (related.get(name) ?? 0) + Number(row[relatedMetric] ?? 0));
      }
      return {
        ...base,
        total: trend.reduce((sum, point) => sum + point.count, 0),
        trend,
        related: [...related]
          .map(([name, count]) => ({ name, count }))
          .filter((row) => row.count > 0)
          .sort((a, b) => b.count - a.count)
          .slice(0, 8),
      };
    },
  );
}
