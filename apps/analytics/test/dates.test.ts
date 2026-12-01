import { describe, expect, it } from "vitest";

import { addDays, gaDate, isoDay, windowFor } from "../worker/dates";

describe("dates", () => {
  it("builds inclusive current and previous windows", () => {
    const now = new Date("2026-12-01T15:00:00Z");
    const win = windowFor(7, now);
    expect(win.to).toBe("2026-12-01");
    expect(win.from).toBe("2026-11-25");
    expect(win.prevTo).toBe("2026-11-24");
    expect(win.prevFrom).toBe("2026-11-18");
    expect(win.days).toHaveLength(7);
    expect(win.days[0]).toBe(win.from);
    expect(win.days.at(-1)).toBe(win.to);
  });

  it("formats GA4 YYYYMMDD dates", () => {
    expect(gaDate("20261201")).toBe("2026-12-01");
    expect(gaDate("2026-12-01")).toBe("2026-12-01");
  });

  it("adds UTC calendar days", () => {
    expect(isoDay(addDays(new Date("2026-12-01T23:00:00Z"), -1))).toBe("2026-11-30");
  });
});
