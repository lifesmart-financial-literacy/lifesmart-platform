import { describe, expect, it } from "vitest";

import { APPS, appById, ga4Properties, parseRange, resolveApps } from "../worker/config";

describe("config", () => {
  it("lists the suite apps with production hosts", () => {
    expect(APPS.map((a) => a.id)).toContain("marketing");
    expect(APPS.map((a) => a.id)).toContain("budget");
    expect(appById("budget")?.ga4?.measurementId).toBe("G-4PWJM2848E");
    expect(appById("marketing")?.ga4?.measurementId).toBe("G-GTM1TM0984");
    expect(appById("unknown")).toBeUndefined();
  });

  it("collects unique GA4 property ids", () => {
    const props = ga4Properties();
    expect(props).toContain("566627429");
    expect(props).toContain("566218074");
    expect(props).toContain("526706924");
    expect(new Set(props).size).toBe(props.length);
  });

  it("parses ranges with a 28-day default", () => {
    expect(parseRange("7")).toBe(7);
    expect(parseRange("90")).toBe(90);
    expect(parseRange("28")).toBe(28);
    expect(parseRange("3")).toBe(28);
    expect(parseRange(undefined)).toBe(28);
  });

  it("applies optional GA4 overrides without inventing streams", () => {
    const overridden = resolveApps(
      JSON.stringify({
        budget: { propertyId: "1", streamId: "2", measurementId: "G-X" },
        balinca: null,
      }),
    );
    expect(overridden.find((a) => a.id === "budget")?.ga4).toEqual({
      propertyId: "1",
      streamId: "2",
      measurementId: "G-X",
    });
    expect(overridden.find((a) => a.id === "balinca")?.ga4).toBeNull();
    expect(resolveApps("not-json")).toBe(APPS);
  });
});
