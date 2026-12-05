import { describe, expect, it } from "vitest";

import { selectInsights } from "../src/lib/insights";
import type { OverviewResponse } from "../worker/types";

function overview(patch: Partial<OverviewResponse> = {}): OverviewResponse {
  const base: OverviewResponse = {
    range: 28,
    from: "2026-11-08",
    to: "2026-12-05",
    generatedAt: "2026-12-05T18:00:00.000Z",
    sources: { ga4: "live", cloudflare: "live", enquiries: "live", appApis: "live" },
    current: { visitors: 200, sessions: 220, pageViews: 400, cfVisits: 180, cfPageViews: 200 },
    previous: { visitors: 180, sessions: 200, pageViews: 360, cfVisits: 170, cfPageViews: 190 },
    trend: [],
    apps: [
      app("quiz", "Financial Quiz", true, 120, 80),
      app("networth", "Net Worth Tool", true, 40, 70),
      app("accounts", "Accounts", false, 4, 3),
    ],
    enquiries: {
      total: 10,
      previous: 10,
      quote: 6,
      signup: 4,
      byOrg: { school: 6, business: 3, charity: 1 },
    },
    appApis: [],
  };
  return { ...base, ...patch };
}

function app(
  id: string,
  name: string,
  hasGa4: boolean,
  currentVisitors: number,
  previousVisitors: number,
): OverviewResponse["apps"][number] {
  const totals = {
    visitors: hasGa4 ? currentVisitors : 0,
    sessions: currentVisitors,
    pageViews: currentVisitors * 2,
    cfVisits: hasGa4 ? 0 : currentVisitors,
    cfPageViews: currentVisitors,
  };
  const previous = {
    ...totals,
    visitors: hasGa4 ? previousVisitors : 0,
    cfVisits: hasGa4 ? 0 : previousVisitors,
  };
  return {
    id,
    name,
    tagline: name,
    url: "https://example.com",
    color: "#14616e",
    hasGa4,
    current: totals,
    previous,
    spark: [],
  };
}

describe("selectInsights", () => {
  it("names the largest rise and fall and skips a quiet app", () => {
    const insights = selectInsights(overview());
    expect(insights.map((row) => row.id)).toEqual(["up-quiz", "down-networth"]);
    expect(insights[0]?.text).toContain("Financial Quiz visitors are up");
    expect(insights[1]?.text).toContain("Net Worth Tool visitors are down");
    expect(insights.some((row) => row.appId === "accounts")).toBe(false);
  });

  it("puts a failed source ahead of movers and caps at three", () => {
    const insights = selectInsights(
      overview({
        sources: { ga4: "error", cloudflare: "live", enquiries: "error", appApis: "live" },
        enquiries: {
          total: 20,
          previous: 10,
          quote: 12,
          signup: 8,
          byOrg: { school: 10, business: 6, charity: 4 },
        },
      }),
    );
    expect(insights).toHaveLength(3);
    expect(insights[0]?.id).toBe("source-error");
    expect(insights[0]?.text).toContain("Google Analytics and Enquiries");
    expect(insights.some((row) => row.id === "enquiries")).toBe(false);
  });

  it("mentions an app API error and ignores a missing key", () => {
    const insights = selectInsights(
      overview({
        apps: [app("quiz", "Financial Quiz", true, 50, 48)],
        appApis: [
          { app: "quiz", name: "Financial Quiz", status: "error", message: "internal" },
          { app: "budget", name: "Budget", status: "missing_key" },
        ],
      }),
    );
    expect(insights.map((row) => row.id)).toEqual(["api-error"]);
    expect(insights[0]?.appId).toBe("quiz");
  });

  it("stays quiet when nothing crossed the threshold", () => {
    expect(
      selectInsights(
        overview({
          apps: [app("quiz", "Financial Quiz", true, 50, 48)],
          enquiries: null,
        }),
      ),
    ).toEqual([]);
  });
});
