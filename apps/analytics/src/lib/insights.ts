import type { OverviewResponse } from "../../worker/types";
import { change } from "./utils";

/** A sentence the home page can show from numbers it already loaded. */
export interface Insight {
  id: string;
  tone: "up" | "down" | "warn";
  text: string;
  /** When set, the card opens this app. */
  appId?: string;
}

const SOURCE_LABEL = {
  ga4: "Google Analytics",
  cloudflare: "Cloudflare",
  enquiries: "Enquiries",
  appApis: "App APIs",
} as const;

const MIN_BASE = 20;
const APP_MOVE = 15;
const ENQUIRY_MOVE = 25;

function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  if (names.length === 2) return `${names[0]} and ${names[1]}`;
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}

function percent(delta: number): string {
  return Math.abs(delta).toFixed(Math.abs(delta) >= 10 ? 0 : 1);
}

/**
 * Up to three things worth saying. Quiet apps (both periods under 20) and
 * moves under 15% stay off the strip. A missing app key is not a problem.
 */
export function selectInsights(data: OverviewResponse): Insight[] {
  const out: Insight[] = [];

  const sourceErrors = (Object.keys(SOURCE_LABEL) as (keyof typeof SOURCE_LABEL)[])
    .filter((key) => data.sources[key] === "error")
    .map((key) => SOURCE_LABEL[key]!);
  const apiErrors = data.appApis.filter((row) => row.status === "error");
  if (sourceErrors.length) {
    out.push({
      id: "source-error",
      tone: "warn",
      text: `${joinNames(sourceErrors)} did not load. The other numbers are still here.`,
    });
  } else if (apiErrors[0]) {
    const first = apiErrors[0];
    const extra = apiErrors.length - 1;
    out.push({
      id: "api-error",
      tone: "warn",
      appId: extra === 0 ? first.app : undefined,
      text:
        extra === 0
          ? `${first.name} did not load its own numbers.`
          : `${first.name} and ${extra} more did not load their own numbers.`,
    });
  }

  const movers = data.apps
    .map((app) => {
      const current = app.hasGa4 ? app.current.visitors : app.current.cfVisits;
      const previous = app.hasGa4 ? app.previous.visitors : app.previous.cfVisits;
      return {
        app,
        delta: change(current, previous),
        metric: app.hasGa4 ? "visitors" : "visits",
        loud: current >= MIN_BASE || previous >= MIN_BASE,
      };
    })
    .filter((row) => row.loud && row.delta !== null && Math.abs(row.delta) >= APP_MOVE);

  const rise = movers
    .filter((row) => (row.delta ?? 0) > 0)
    .sort((a, b) => (b.delta ?? 0) - (a.delta ?? 0))[0];
  const fall = movers
    .filter((row) => (row.delta ?? 0) < 0)
    .sort((a, b) => (a.delta ?? 0) - (b.delta ?? 0))[0];

  for (const row of [rise, fall]) {
    if (!row || row.delta === null) continue;
    const up = row.delta > 0;
    out.push({
      id: `${up ? "up" : "down"}-${row.app.id}`,
      tone: up ? "up" : "down",
      appId: row.app.id,
      text: `${row.app.name} ${row.metric} are ${up ? "up" : "down"} ${percent(row.delta)}% on the previous period.`,
    });
  }

  if (data.enquiries && data.enquiries.previous > 0) {
    const delta = change(data.enquiries.total, data.enquiries.previous);
    if (delta !== null && Math.abs(delta) >= ENQUIRY_MOVE) {
      const up = delta > 0;
      out.push({
        id: "enquiries",
        tone: up ? "up" : "down",
        appId: data.apps.some((app) => app.id === "marketing") ? "marketing" : undefined,
        text: `Marketing enquiries are ${up ? "up" : "down"} ${percent(delta)}% on the previous period.`,
      });
    }
  }

  return out.slice(0, 3);
}
