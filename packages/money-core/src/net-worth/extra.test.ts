// Additional coverage written for @lifesmart money-core; the three *.test.ts files next
// to this one are ported unchanged from networth-tool packages/db/src.
import { describe, expect, it } from "vitest";
import {
  DEFAULT_DEBT_RATES,
  DEFAULT_PROJECTION_GROWTH,
  ageBenchmark,
  calcProjection,
  calcTotals,
  calculateDebtTimeline,
  calculateFIMetrics,
  calculateHealthScore,
  calculatePercentile,
  fmt,
  fmtK,
  growthRatesFromBps,
  totalInterestDrag,
} from "./calculations.js";
import { comparePayoffMethods, simulateDebtPayoff } from "./debtPayoffPlanner.js";
import {
  OWNERSHIP_SCOPES,
  netWorthForScopes,
  sumScopedAssets,
  summarizeHouseholdNetWorth,
} from "./householdNetWorth.js";

describe("growth rates", () => {
  it("converts basis points to multipliers", () => {
    expect(growthRatesFromBps(800, 500)).toEqual({ optimistic: 1.08, conservative: 1.05 });
    expect(growthRatesFromBps(0, 0)).toEqual({ optimistic: 1, conservative: 1 });
  });

  it("defaults to 8% / 5%", () => {
    expect(DEFAULT_PROJECTION_GROWTH).toEqual({ optimistic: 1.08, conservative: 1.05 });
  });
});

describe("calcProjection details", () => {
  it("defaults age to 35 when null", () => {
    const p = calcProjection(10_000, 100, null);
    expect(p[0]!.age).toBe(35);
    expect(p).toHaveLength(36);
  });

  it("floors values at -500,000", () => {
    const p = calcProjection(-2_000_000, 0, 60);
    for (const pt of p) {
      expect(pt.optimistic).toBeGreaterThanOrEqual(-500_000);
      expect(pt.conservative).toBeGreaterThanOrEqual(-500_000);
    }
  });

  it("ignores a negative surplus", () => {
    const neg = calcProjection(50_000, -1000, 60);
    const zero = calcProjection(50_000, 0, 60);
    expect(neg).toEqual(zero);
  });

  it("grows faster with higher rates", () => {
    const slow = calcProjection(10_000, 200, 30, growthRatesFromBps(100, 100));
    const fast = calcProjection(10_000, 200, 30, growthRatesFromBps(1200, 1000));
    expect(fast.at(-1)!.optimistic).toBeGreaterThan(slow.at(-1)!.optimistic);
  });

  it("is a stable snapshot for fixed input", () => {
    expect(calcProjection(25_000, 300, 66)).toMatchInlineSnapshot(`
      [
        {
          "age": 66,
          "conservative": 23628,
          "optimistic": 25930,
        },
        {
          "age": 67,
          "conservative": 27286,
          "optimistic": 31759,
        },
        {
          "age": 68,
          "conservative": 33993,
          "optimistic": 35513,
        },
        {
          "age": 69,
          "conservative": 39898,
          "optimistic": 42543,
        },
        {
          "age": 70,
          "conservative": 44768,
          "optimistic": 50676,
        },
      ]
    `);
  });
});

describe("calcTotals with missing values", () => {
  it("treats undefined values as 0", () => {
    const assets = [{ value: undefined as unknown as number }, { value: 10 }];
    const debts = [{ balance: undefined as unknown as number }];
    expect(calcTotals(assets, debts)).toEqual({ totalAssets: 10, totalDebts: 0, netWorth: 10 });
  });
});

describe("totalInterestDrag fallbacks", () => {
  it("uses 15% for unknown categories", () => {
    expect(totalInterestDrag([{ balance: 1200, interestRate: null, category: "nope" }])).toBe(15);
  });

  it("respects an explicit 0% rate", () => {
    expect(totalInterestDrag([{ balance: 1200, interestRate: 0, category: "credit_card" }])).toBe(
      0,
    );
  });

  it("exposes the default rate table", () => {
    expect(DEFAULT_DEBT_RATES.credit_card).toBe(24);
    expect(DEFAULT_DEBT_RATES.mortgage).toBe(4.5);
  });
});

describe("ageBenchmark brackets", () => {
  it.each([
    [18, 5000],
    [24, 5000],
    [25, 25000],
    [30, 60000],
    [35, 110000],
    [40, 185000],
    [50, 310000],
    [60, 420000],
    [90, 420000],
  ])("age %i -> median %i", (age, median) => {
    expect(ageBenchmark(age)?.median).toBe(median);
  });
});

describe("calculatePercentile bands", () => {
  const b = { median: 100_000, tracked: 0 };
  it.each([
    [0, 10],
    [40_000, 25],
    [70_000, 35],
    [90_000, 45],
    [120_000, 60],
    [180_000, 72],
    [250_000, 82],
    [300_000, 90],
  ])("net worth %i -> %i", (nw, pct) => {
    expect(calculatePercentile(nw, b)).toBe(pct);
  });
});

describe("calculateHealthScore weights", () => {
  it("awards partial credit for partial answers", () => {
    const yes = calculateHealthScore([], [], 0, 0, { emergencyFund: "yes", pensionMatch: "yes" });
    const partial = calculateHealthScore([], [], 0, 0, {
      emergencyFund: "partial",
      pensionMatch: "partial",
    });
    expect(yes.score).toBeGreaterThan(partial.score);
    expect(partial.answered).toBe(2);
  });

  it("penalises high-APR debt via default rates", () => {
    const assets = [{ value: 100_000 }];
    const cc = [{ balance: 1000, interestRate: null, category: "credit_card" }];
    const mortgage = [{ balance: 1000, interestRate: null, category: "mortgage" }];
    expect(calculateHealthScore(assets, mortgage, 0, 0, {}).score).toBeGreaterThan(
      calculateHealthScore(assets, cc, 0, 0, {}).score,
    );
  });
});

describe("calculateFIMetrics", () => {
  it("computes years to FI with a positive surplus", () => {
    const r = calculateFIMetrics(100_000, 2000, 1000, 40);
    expect(r.fireNumber).toBe(600_000);
    expect(r.fiProgress).toBe(17);
    expect(r.yearsToFI).toBeGreaterThan(0);
    expect(r.coastFINumber).toBeCloseTo(600_000 / Math.pow(1.07, 25), 6);
  });

  it("caps progress at 100 and has no years once FI", () => {
    const r = calculateFIMetrics(1_000_000, 2000, 1000, 40);
    expect(r.fiProgress).toBe(100);
    expect(r.yearsToFI).toBeNull();
  });
});

describe("calculateDebtTimeline", () => {
  it("uses max(25, 2% of balance) when no minimum payment", () => {
    const r = calculateDebtTimeline({
      balance: 1000,
      interestRate: 0,
      category: "other",
      minPayment: null,
    });
    expect(r.monthsToFree).toBe(40);
  });
});

describe("fmt / fmtK edges", () => {
  it("handles null, NaN and negatives", () => {
    expect(fmt(null)).toBe("£0");
    expect(fmt(Number.NaN)).toBe("£0");
    expect(fmt(-1234.6)).toBe("-£1,235");
    expect(fmtK(undefined)).toBe("£0");
    expect(fmtK(2_500_000)).toBe("£2.5M");
    expect(fmtK(-4_000)).toBe("£4k");
    expect(fmtK(999.6)).toBe("£1000");
  });
});

describe("household helpers", () => {
  const assets = [
    { value: 100, ownershipScope: "mine" as const },
    { value: -50, ownershipScope: "joint" as const },
    { value: 40, ownershipScope: "partner" as const },
  ];
  const debts = [{ value: 30, ownershipScope: "joint" as const }];

  it("ignores negative line values", () => {
    expect(sumScopedAssets(assets)).toBe(140);
    expect(netWorthForScopes(assets, debts, ["joint"])).toBe(-30);
    expect(netWorthForScopes(assets, debts, OWNERSHIP_SCOPES)).toBe(110);
  });

  it("uses the partner estimate only when there are no partner lines", () => {
    const mineOnly = [{ value: 100, ownershipScope: "mine" as const }];
    expect(summarizeHouseholdNetWorth(mineOnly, [], 500, true).partnerNetWorth).toBe(500);
    expect(summarizeHouseholdNetWorth(mineOnly, [], -500, true).partnerNetWorth).toBe(0);
    expect(summarizeHouseholdNetWorth(assets, debts, 500, true).partnerNetWorth).toBe(40);
  });
});

describe("debt payoff planner", () => {
  const debts = [
    {
      id: "a",
      name: "Card",
      balance: 2000,
      interestRate: 25,
      category: "credit_card",
      minPayment: 60,
    },
    {
      id: "b",
      name: "Loan",
      balance: 500,
      interestRate: 6,
      category: "personal_loan",
      minPayment: 30,
    },
  ];

  it("returns an empty plan for no debts", () => {
    const r = simulateDebtPayoff([], "avalanche", 100);
    expect(r.monthsToDebtFree).toBe(0);
    expect(r.payoffOrder).toEqual([]);
  });

  it("avalanche targets the highest APR first, snowball the smallest balance", () => {
    expect(simulateDebtPayoff(debts, "avalanche", 200).payoffOrder[0]!.id).toBe("a");
    expect(simulateDebtPayoff(debts, "snowball", 200).payoffOrder[0]!.id).toBe("b");
  });

  it("avalanche never pays more interest than snowball here", () => {
    const { avalanche, snowball } = comparePayoffMethods(debts, 200);
    expect(avalanche.totalInterestPaid).toBeLessThanOrEqual(snowball.totalInterestPaid);
  });

  it("extra payments shorten the plan", () => {
    const base = simulateDebtPayoff(debts, "avalanche", 0);
    const extra = simulateDebtPayoff(debts, "avalanche", 300);
    expect(extra.monthsToDebtFree).toBeLessThan(base.monthsToDebtFree);
  });
});
