import { describe, expect, it } from "vitest";
import { summarizeHouseholdNetWorth } from "./householdNetWorth.js";

describe("summarizeHouseholdNetWorth", () => {
  const assets = [
    { value: 100_000, ownershipScope: "mine" as const },
    { value: 50_000, ownershipScope: "joint" as const },
    { value: 20_000, ownershipScope: "partner" as const },
  ];
  const debts = [
    { value: 10_000, ownershipScope: "mine" as const },
    { value: 5_000, ownershipScope: "joint" as const },
  ];

  it("returns full net worth when household disabled", () => {
    const s = summarizeHouseholdNetWorth(assets, debts, 30_000, false);
    expect(s.soloNetWorth).toBe(155_000);
    expect(s.combinedNetWorth).toBe(155_000);
    expect(s.hasPartnerLines).toBe(false);
  });

  it("splits scopes when household enabled", () => {
    const s = summarizeHouseholdNetWorth(assets, debts, 30_000, true);
    expect(s.soloNetWorth).toBe(90_000);
    expect(s.jointNetWorth).toBe(45_000);
    expect(s.partnerNetWorth).toBe(20_000);
    expect(s.combinedNetWorth).toBe(155_000);
    expect(s.hasPartnerLines).toBe(true);
  });

  it("uses partner estimate when no partner-tagged lines", () => {
    const s = summarizeHouseholdNetWorth(
      [{ value: 80_000, ownershipScope: "mine" }],
      [],
      40_000,
      true,
    );
    expect(s.partnerNetWorth).toBe(40_000);
    expect(s.combinedNetWorth).toBe(120_000);
    expect(s.hasPartnerLines).toBe(false);
  });
});
