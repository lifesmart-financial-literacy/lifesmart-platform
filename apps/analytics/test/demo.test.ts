import { describe, expect, it } from "vitest";

import { APPS } from "../worker/config";
import { windowFor } from "../worker/dates";
import { demoEnquiries, demoEvents, demoPages, demoTotals, demoTrend } from "../worker/demo";

describe("demo data", () => {
  it("is deterministic for the same app and window", () => {
    const marketing = APPS.find((a) => a.id === "marketing")!;
    const { days } = windowFor(28, new Date("2026-12-01T12:00:00Z"));
    expect(demoTotals(marketing, days)).toEqual(demoTotals(marketing, days));
    expect(demoTrend(marketing, days)).toEqual(demoTrend(marketing, days));
    expect(demoPages(marketing, 1000)[0]?.path).toBe("/");
  });

  it("returns events and enquiry aggregates without personal data", () => {
    const budget = APPS.find((a) => a.id === "budget")!;
    const win = windowFor(7, new Date("2026-12-01T12:00:00Z"));
    const prev = windowFor(7, new Date("2026-11-24T12:00:00Z")).days;
    const events = demoEvents(budget, win.days, prev);
    expect(events.some((e) => e.name === "tool_completed")).toBe(true);
    const enq = demoEnquiries(win.days, prev);
    expect(enq.total).toBeGreaterThanOrEqual(0);
    expect(enq.bySource.every((s) => s.path.startsWith("/") || s.path === "(direct)")).toBe(true);
  });
});
