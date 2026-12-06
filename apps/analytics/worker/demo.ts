/**
 * Demo numbers for when a source has no credentials yet (staging, local dev, screenshots).
 * Deterministic per app and day, so the same range always shows the same picture. Every
 * response that uses them says so in `sources`, and the UI shows a "Demo data" badge.
 */
import type { AppConfig } from "./config";
import type { Breakdowns, EnquiryCounts, PageRow, Totals, TrendPoint } from "./types";

function hash(s: string): number {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function rand(seed: string): number {
  return (hash(seed) % 10_000) / 10_000;
}

const BASE: Record<string, number> = {
  marketing: 180,
  buzzer: 140,
  quiz: 95,
  home: 70,
  networth: 60,
  budget: 32,
  lifebalance: 26,
  spzero: 44,
  cafe: 12,
  balinca: 18,
  accounts: 22,
};

export function demoDay(
  app: AppConfig,
  date: string,
): {
  visitors: number;
  sessions: number;
  pageViews: number;
  cfVisits: number;
  cfPageViews: number;
} {
  const base = BASE[app.id] ?? 20;
  const d = new Date(`${date}T00:00:00Z`);
  const dow = d.getUTCDay();
  // Schools and workplaces: busier on weekdays, quiet at weekends.
  const weekly = dow === 0 || dow === 6 ? 0.45 : 1 + (dow === 2 || dow === 3 ? 0.15 : 0);
  const growth = 1 + (d.getTime() - Date.UTC(2026, 8, 1)) / (1000 * 60 * 60 * 24 * 365);
  const noise = 0.75 + rand(`${app.id}:${date}`) * 0.5;
  const visitors = app.ga4 ? Math.round(base * weekly * growth * noise) : 0;
  const sessions = Math.round(visitors * (1.18 + rand(`s:${app.id}:${date}`) * 0.2));
  const pageViews = Math.round(sessions * (2.1 + rand(`p:${app.id}:${date}`) * 1.4));
  const cfVisits = Math.round(base * weekly * growth * noise * 1.35);
  const cfPageViews = Math.round(cfVisits * (2 + rand(`c:${app.id}:${date}`)));
  return { visitors, sessions, pageViews, cfVisits, cfPageViews };
}

export function demoTotals(app: AppConfig, days: string[]): Totals {
  const t: Totals = { visitors: 0, sessions: 0, pageViews: 0, cfVisits: 0, cfPageViews: 0 };
  for (const day of days) {
    const x = demoDay(app, day);
    t.sessions += x.sessions;
    t.pageViews += x.pageViews;
    t.cfVisits += x.cfVisits;
    t.cfPageViews += x.cfPageViews;
    t.visitors += x.visitors;
  }
  // Returning visitors: unique visitors over a range are fewer than the sum of daily ones.
  t.visitors = Math.round(t.visitors * (days.length > 7 ? 0.72 : 0.86));
  return t;
}

export function demoTrend(app: AppConfig, days: string[]): TrendPoint[] {
  return days.map((date) => {
    const x = demoDay(app, date);
    return { date, visitors: x.visitors, sessions: x.sessions, cfVisits: x.cfVisits };
  });
}

const PAGES: Record<string, string[]> = {
  marketing: [
    "/",
    "/software",
    "/schools",
    "/software/lifesmart-live",
    "/enquire",
    "/software/financial-quiz",
    "/about",
    "/software/net-worth-tool",
    "/workplaces",
    "/charities",
  ],
  buzzer: [
    "/",
    "/teacher",
    "/teacher/lessons",
    "/guide",
    "/teacher/sessions/new",
    "/pricing",
    "/teacher/league",
  ],
  quiz: ["/", "/quiz", "/results", "/leaderboard", "/admin"],
  home: ["/", "/lessons", "/tools", "/lessons/:id", "/account"],
  networth: ["/", "/onboarding", "/dashboard", "/learn", "/assets", "/sign-in"],
  budget: ["/", "/plan", "/summary"],
  lifebalance: ["/", "/wheel", "/results"],
  spzero: ["/", "/challenge", "/results"],
  cafe: ["/", "/solo"],
  balinca: ["/", "/play", "/portfolio"],
  accounts: ["/sign-in", "/", "/admin", "/consent"],
};

export function demoPages(app: AppConfig, totalViews: number): PageRow[] {
  const pages = PAGES[app.id] ?? ["/"];
  let remaining = totalViews;
  return pages
    .map((path, i) => {
      const share = i === pages.length - 1 ? 1 : 0.32 + rand(`pg:${app.id}:${path}`) * 0.18;
      const views = Math.max(0, Math.round(remaining * share));
      remaining -= views;
      return { path, views, visitors: Math.round(views * 0.62) };
    })
    .sort((a, b) => b.views - a.views);
}

const EVENTS: Record<string, string[]> = {
  marketing: [
    "page_view",
    "cta_clicked",
    "outbound_link_clicked",
    "session_start",
    "first_visit",
    "user_engagement",
  ],
  buzzer: [
    "page_view",
    "session_start",
    "first_visit",
    "user_engagement",
    "sign_up",
    "login",
    "lesson_completed",
  ],
  quiz: ["page_view", "session_start", "tool_started", "tool_completed", "first_visit", "sign_up"],
  home: [
    "page_view",
    "session_start",
    "tool_started",
    "tool_completed",
    "feature_used",
    "login",
    "sign_up",
  ],
  networth: ["page_view", "session_start", "login", "sign_up", "lesson_completed", "first_visit"],
  budget: ["page_view", "tool_started", "tool_completed", "feature_used", "session_start"],
  lifebalance: [
    "page_view",
    "tool_started",
    "tool_step_completed",
    "tool_completed",
    "result_exported",
  ],
  spzero: ["page_view", "tool_started", "tool_completed"],
};

export function demoEvents(
  app: AppConfig,
  days: string[],
  prevDays: string[],
): { name: string; count: number; previous: number }[] {
  const names = EVENTS[app.id] ?? [];
  const cur = demoTotals(app, days);
  const prev = demoTotals(app, prevDays);
  return names
    .map((name, i) => {
      const f =
        name === "page_view"
          ? 1
          : name === "session_start"
            ? 0.45
            : (0.35 / (i + 1)) * (0.6 + rand(`ev:${app.id}:${name}`));
      return {
        name,
        count: Math.round(cur.pageViews * f),
        previous: Math.round(prev.pageViews * f * (0.85 + rand(`evp:${app.id}:${name}`) * 0.2)),
      };
    })
    .sort((a, b) => b.count - a.count);
}

const COUNTRIES = ["United Kingdom", "Ireland", "United States", "United Arab Emirates", "Canada"];
const DEVICES = ["Desktop", "Mobile", "Tablet"];
const CHANNELS = ["Direct", "Organic Search", "Referral", "Organic Social", "Email"];

function splitTotal(
  seed: string,
  labels: string[],
  total: number,
): { label: string; value: number }[] {
  const weights = labels.map((label) => 0.15 + rand(`${seed}:${label}`));
  const sum = weights.reduce((a, b) => a + b, 0);
  let left = Math.max(0, total);
  return labels
    .map((label, i) => {
      const value =
        i === labels.length - 1 ? left : Math.max(0, Math.round((total * weights[i]!) / sum));
      left -= value;
      return { label, value };
    })
    .filter((row) => row.value > 0)
    .sort((a, b) => b.value - a.value);
}

export function demoBreakdowns(app: AppConfig, visitors: number, sessions: number): Breakdowns {
  return {
    country: splitTotal(`country:${app.id}`, COUNTRIES, visitors),
    device: splitTotal(`device:${app.id}`, DEVICES, visitors),
    channel: splitTotal(`channel:${app.id}`, CHANNELS, sessions),
  };
}

export function demoEnquiries(days: string[], prevDays: string[]): EnquiryCounts {
  const byDay = days.map((date) => {
    const dow = new Date(`${date}T00:00:00Z`).getUTCDay();
    const r = rand(`enq:${date}`);
    const count = dow === 0 || dow === 6 ? (r > 0.85 ? 1 : 0) : r > 0.55 ? (r > 0.9 ? 2 : 1) : 0;
    return { date, count };
  });
  const total = byDay.reduce((a, b) => a + b.count, 0);
  const previous = prevDays.reduce((a, date) => a + (rand(`enq:${date}`) > 0.6 ? 1 : 0), 0);
  const school = Math.round(total * 0.55);
  const business = Math.round(total * 0.3);
  const quote = Math.round(total * 0.62);
  const won = Math.round(total * 0.12);
  const contacted = Math.round(total * 0.4);
  return {
    total,
    previous,
    quote,
    signup: total - quote,
    byOrg: { school, business, charity: total - school - business },
    byStatus: { new: total - won - contacted, contacted, won, closed: 0 },
    flagged: 0,
    byDay,
    bySource: [
      { path: "/enquire", count: Math.round(total * 0.4) },
      { path: "/software/lifesmart-live", count: Math.round(total * 0.25) },
      { path: "/schools", count: Math.round(total * 0.2) },
      {
        path: "/software/financial-quiz",
        count: total - Math.round(total * 0.4) - Math.round(total * 0.25) - Math.round(total * 0.2),
      },
    ].filter((s) => s.count > 0),
  };
}
