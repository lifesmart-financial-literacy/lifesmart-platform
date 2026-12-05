import { describe, expect, it } from "vitest";

import { buildAiExport, selectionIsEmpty } from "../src/lib/ai-export";
import type { AppDetailResponse, OverviewResponse } from "../worker/types";

const overview: OverviewResponse = {
  range: 7,
  from: "2026-11-28",
  to: "2026-12-04",
  generatedAt: "2026-12-05T18:00:00.000Z",
  sources: { ga4: "live", cloudflare: "demo", enquiries: "live", appApis: "off" },
  current: { visitors: 120, sessions: 140, pageViews: 300, cfVisits: 90, cfPageViews: 110 },
  previous: { visitors: 100, sessions: 100, pageViews: 200, cfVisits: 80, cfPageViews: 90 },
  trend: [{ date: "2026-12-04", visitors: 20, sessions: 22, cfVisits: 15 }],
  apps: [
    {
      id: "marketing",
      name: "Marketing",
      tagline: "Public site",
      url: "https://lifesmartfinance.com",
      color: "#14616e",
      hasGa4: true,
      current: { visitors: 80, sessions: 90, pageViews: 200, cfVisits: 40, cfPageViews: 50 },
      previous: { visitors: 70, sessions: 60, pageViews: 100, cfVisits: 30, cfPageViews: 40 },
      spark: [1, 2],
    },
  ],
  enquiries: {
    total: 4,
    previous: 2,
    quote: 3,
    signup: 1,
    byOrg: { school: 2, business: 1, charity: 1 },
  },
  appApis: [{ app: "accounts", name: "Accounts", status: "missing_key", message: "No key" }],
};

const detail: AppDetailResponse = {
  range: 7,
  from: "2026-11-28",
  to: "2026-12-04",
  generatedAt: "2026-12-05T18:00:00.000Z",
  sources: overview.sources,
  app: {
    id: "marketing",
    name: "Marketing",
    tagline: "Public site",
    url: "https://lifesmartfinance.com",
    color: "#14616e",
    hasGa4: true,
  },
  current: {
    visitors: 80,
    sessions: 90,
    pageViews: 200,
    cfVisits: 40,
    cfPageViews: 50,
    engagementRate: 0.5,
    avgSessionSeconds: 95,
  },
  previous: { visitors: 70, sessions: 60, pageViews: 100, cfVisits: 30, cfPageViews: 40 },
  trend: overview.trend,
  topPages: [{ path: "/schools", views: 40, visitors: 30 }],
  cfTopPaths: [],
  breakdowns: null,
  events: [{ name: "cta_clicked", count: 12, previous: 8 }],
  conversions: [{ event: "generate_lead", label: "Lead", count: 2, previous: 1 }],
  enquiries: {
    total: 4,
    previous: 2,
    quote: 3,
    signup: 1,
    byOrg: { school: 2, business: 1, charity: 1 },
    byStatus: { new: 3, contacted: 1, won: 0, closed: 0 },
    flagged: 0,
    byDay: [{ date: "2026-12-04", count: 1 }],
    bySource: [{ path: "/contact", count: 4 }],
  },
  appApi: null,
};

describe("buildAiExport", () => {
  it("starts with instructions and only the selected sections", () => {
    const text = buildAiExport({
      preparedFor: { name: "Ali", email: "ali@lifesmartfinance.com" },
      overview,
      details: [detail],
      selection: { overview: true, enquiries: true, appApis: false, appIds: [] },
    });
    expect(text.startsWith("# LifeSmart analytics export")).toBe(true);
    expect(text).toContain("Do not invent numbers");
    expect(text).toContain("Prepared for: Ali ali@lifesmartfinance.com");
    expect(text).toContain("cloudflare: demo");
    expect(text).toContain("| GA4 visitors | 120 |");
    expect(text).toContain("## Marketing enquiries");
    expect(text).not.toContain("First-party app APIs");
    expect(text).not.toContain("cta_clicked");
  });

  it("includes a selected app's pages and events", () => {
    const text = buildAiExport({
      overview,
      details: [detail],
      selection: { overview: false, enquiries: false, appApis: false, appIds: ["marketing"] },
    });
    expect(text).toContain("## Marketing");
    expect(text).toContain("/schools");
    expect(text).toContain("cta_clicked");
    expect(text).not.toContain("## Suite overview");
  });

  it("treats an empty tick list as nothing to build", () => {
    expect(
      selectionIsEmpty({ overview: false, enquiries: false, appApis: false, appIds: [] }),
    ).toBe(true);
  });
});
