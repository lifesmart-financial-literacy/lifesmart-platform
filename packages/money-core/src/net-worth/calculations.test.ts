import { describe, expect, it } from "vitest";
import {
  ageBenchmark,
  calculateDebtTimeline,
  calculateFIMetrics,
  calculateHealthScore,
  calculatePercentile,
  calcProjection,
  calcTotals,
  DEFAULT_DEBT_RATES,
  fmt,
  fmtK,
  totalInterestDrag,
} from "./calculations.js";

describe("calcTotals", () => {
  it("correct net worth when assets exceed debts", () => {
    expect(calcTotals([{ value: 100 }, { value: 50 }], [{ balance: 40 }])).toEqual({
      totalAssets: 150,
      totalDebts: 40,
      netWorth: 110,
    });
  });

  it("negative net worth when debts exceed assets", () => {
    expect(calcTotals([{ value: 10 }], [{ balance: 40 }])).toEqual({
      totalAssets: 10,
      totalDebts: 40,
      netWorth: -30,
    });
  });

  it("zeros when both arrays empty", () => {
    expect(calcTotals([], [])).toEqual({
      totalAssets: 0,
      totalDebts: 0,
      netWorth: 0,
    });
  });

  it("handles asset value 0", () => {
    expect(calcTotals([{ value: 0 }, { value: 10 }], [])).toEqual({
      totalAssets: 10,
      totalDebts: 0,
      netWorth: 10,
    });
  });
});

describe("calcProjection", () => {
  it("length = max(1, 70 - age + 1)", () => {
    expect(calcProjection(10000, 200, 35)).toHaveLength(36);
    expect(calcProjection(0, 0, 68)).toHaveLength(3);
    expect(calcProjection(1000, 0, 70)).toHaveLength(1);
    expect(calcProjection(500, 100, 75)).toHaveLength(1);
  });

  it("first point age equals input age when age provided", () => {
    expect(calcProjection(1, 1, 42)[0]?.age).toBe(42);
  });

  it("last point age is 70 when age <= 70 span", () => {
    const p = calcProjection(1000, 100, 35);
    expect(p[p.length - 1]?.age).toBe(70);
  });

  it("conservative <= optimistic at each index", () => {
    const p = calcProjection(-5000, -100, 40);
    for (const pt of p) {
      expect(pt.conservative).toBeLessThanOrEqual(pt.optimistic);
    }
  });

  it("deterministic with same inputs", () => {
    const a = calcProjection(3333, 50, 41);
    const b = calcProjection(3333, 50, 41);
    expect(a).toEqual(b);
  });

  it("handles negative starting net worth", () => {
    const p = calcProjection(-20000, 300, 38);
    expect(p.length).toBeGreaterThan(0);
    expect(Number.isFinite(p[0]?.optimistic)).toBe(true);
  });

  it("handles age > 70 with at least one point", () => {
    const p = calcProjection(100000, 0, 72);
    expect(p.length).toBeGreaterThanOrEqual(1);
  });
});

describe("totalInterestDrag", () => {
  it("sums monthly interest across debts", () => {
    const m = totalInterestDrag([
      { balance: 1200, interestRate: 12, category: "credit_card" },
      { balance: 600, interestRate: 6, category: "car_loan" },
    ]);
    expect(m).toBeCloseTo((1200 * 12) / 100 / 12 + (600 * 6) / 100 / 12, 6);
  });

  it("returns 0 for empty debts", () => {
    expect(totalInterestDrag([])).toBe(0);
  });

  it("uses DEFAULT_DEBT_RATES when interestRate is null", () => {
    const cat = "credit_card";
    const rate = DEFAULT_DEBT_RATES[cat]!;
    const m = totalInterestDrag([{ balance: 1000, interestRate: null, category: cat }]);
    expect(m).toBeCloseTo((1000 * rate) / 100 / 12, 6);
  });
});

describe("ageBenchmark", () => {
  /** Boundaries match `if (a < n)` ladder - age 25 uses the &lt;30 bracket. */
  const cases: [number, number][] = [
    [24, 5000],
    [29, 25000],
    [34, 60000],
    [39, 110000],
    [44, 185000],
    [55, 310000],
    [59, 310000],
    [65, 420000],
    [70, 420000],
  ];

  it.each(cases)("median for age %i", (age, median) => {
    expect(ageBenchmark(age)?.median).toBe(median);
  });

  it("returns null when age is null", () => {
    expect(ageBenchmark(null)).toBeNull();
  });

  it("returns null when age < 18", () => {
    expect(ageBenchmark(17)).toBeNull();
  });
});

describe("calculateHealthScore", () => {
  it("returns 0 when no data and no answers", () => {
    const r = calculateHealthScore(
      [],
      [{ balance: 1000, interestRate: 24, category: "credit_card" }],
      0,
      1000,
      {},
    );
    expect(r.score).toBe(0);
    expect(r.isPartial).toBe(true);
  });

  it("scores > 0 when net worth positive without answers", () => {
    const r = calculateHealthScore([{ value: 100 }], [], 3000, 1000, {});
    expect(r.score).toBeGreaterThan(0);
  });

  it("isPartial true when fewer than 6 questionnaire keys", () => {
    const r = calculateHealthScore([{ value: 1 }], [], 1000, 500, {
      emergencyFund: "yes",
    });
    expect(r.isPartial).toBe(true);
    expect(r.answered).toBeLessThan(6);
  });

  it("isPartial false when all six answered", () => {
    const ans = {
      emergencyFund: "yes" as const,
      pensionMatch: "yes" as const,
      investsMonthly: "yes" as const,
      hasBudget: "yes" as const,
      hasWill: "yes" as const,
      hasProtection: "yes" as const,
    };
    const r = calculateHealthScore([{ value: 1000 }], [], 5000, 2000, ans);
    expect(r.isPartial).toBe(false);
    expect(r.answered).toBe(6);
  });

  it("maximum score capped at 100", () => {
    const ans = {
      emergencyFund: "yes" as const,
      pensionMatch: "yes" as const,
      investsMonthly: "yes" as const,
      hasBudget: "yes" as const,
      hasWill: "yes" as const,
      hasProtection: "yes" as const,
    };
    const r = calculateHealthScore([{ value: 1_000_000 }], [], 50_000, 10_000, ans);
    expect(r.score).toBeLessThanOrEqual(100);
  });
});

describe("calculatePercentile", () => {
  const b = { median: 100_000, tracked: 200_000 };

  it("returns null without benchmark", () => {
    expect(calculatePercentile(50_000, null)).toBeNull();
  });

  it("returns 10 for net worth <= 0", () => {
    expect(calculatePercentile(0, b)).toBe(10);
    expect(calculatePercentile(-5000, b)).toBe(10);
  });

  it("returns 90 above 3x median", () => {
    expect(calculatePercentile(400_000, b)).toBe(90);
  });

  it.each([
    [40_000, 25],
    [70_000, 35],
    [95_000, 45],
    [130_000, 60],
    [170_000, 72],
    [250_000, 82],
  ])("ratio bracket for %i -> %i", (nw, pct) => {
    expect(calculatePercentile(nw, b)).toBe(pct);
  });
});

describe("calculateFIMetrics", () => {
  it("fireNumber matches 25× annual spending", () => {
    expect(calculateFIMetrics(100_000, 4000, 500, 40).fireNumber).toBe(4000 * 12 * 25);
  });

  it("fireNumber null when spending zero", () => {
    expect(calculateFIMetrics(0, 0, 1000, 35).fireNumber).toBeNull();
  });

  it("fiProgress between 0 and 100", () => {
    const r = calculateFIMetrics(250_000, 4000, 100, 42);
    expect(r.fiProgress).toBeGreaterThanOrEqual(0);
    expect(r.fiProgress).toBeLessThanOrEqual(100);
  });

  it("yearsToFI null when surplus <= 0", () => {
    expect(calculateFIMetrics(1000, 4000, -100, 38).yearsToFI).toBeNull();
  });
});

describe("calculateDebtTimeline", () => {
  it("colour red when APR > 15", () => {
    expect(
      calculateDebtTimeline({
        balance: 5000,
        interestRate: 20,
        category: "credit_card",
        minPayment: 150,
      }).colour,
    ).toBe("red");
  });

  it("colour amber when APR between 8 and 15", () => {
    expect(
      calculateDebtTimeline({
        balance: 4000,
        interestRate: 10,
        category: "personal_loan",
        minPayment: 120,
      }).colour,
    ).toBe("amber");
  });

  it("colour blue when APR <= 8", () => {
    expect(
      calculateDebtTimeline({
        balance: 6000,
        interestRate: 6,
        category: "mortgage",
        minPayment: 200,
      }).colour,
    ).toBe("blue");
  });

  it("caps months at 360", () => {
    const r = calculateDebtTimeline({
      balance: 900_000,
      interestRate: 4,
      category: "mortgage",
      minPayment: 5,
    });
    expect(r.monthsToFree).toBeLessThanOrEqual(360);
  });
});

describe("fmt / fmtK", () => {
  it("formats GBP", () => {
    expect(fmt(1234)).toBe("£1,234");
    expect(fmt(-1234)).toBe("-£1,234");
    expect(fmt(0)).toBe("£0");
  });

  it("formats compact thousands", () => {
    expect(fmtK(999)).toBe("£999");
    expect(fmtK(1000)).toBe("£1k");
    expect(fmtK(1500)).toBe("£2k");
    expect(fmtK(1_000_000)).toBe("£1.0M");
    expect(fmtK(0)).toBe("£0");
  });
});
