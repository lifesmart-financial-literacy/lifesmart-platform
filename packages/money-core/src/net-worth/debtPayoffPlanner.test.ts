import { describe, expect, it } from "vitest";
import { comparePayoffMethods, simulateDebtPayoff } from "./debtPayoffPlanner.js";

describe("simulateDebtPayoff", () => {
  const debts = [
    {
      id: "cc",
      name: "Credit card",
      balance: 3000,
      interestRate: 22,
      category: "credit_card",
      minPayment: 90,
    },
    {
      id: "loan",
      name: "Personal loan",
      balance: 5000,
      interestRate: 9,
      category: "personal_loan",
      minPayment: 120,
    },
  ];

  it("returns zero months when no debts", () => {
    expect(simulateDebtPayoff([], "avalanche", 100).monthsToDebtFree).toBe(0);
  });

  it("avalanche finishes faster than minimum-only on high-APR stack", () => {
    const withExtra = simulateDebtPayoff(debts, "avalanche", 200);
    const minsOnly = simulateDebtPayoff(debts, "avalanche", 0);
    expect(withExtra.monthsToDebtFree).toBeLessThan(minsOnly.monthsToDebtFree);
    expect(withExtra.payoffOrder[0]?.id).toBe("cc");
  });

  it("snowball pays smallest balance first in order", () => {
    const r = simulateDebtPayoff(debts, "snowball", 50);
    expect(r.payoffOrder[0]?.id).toBe("cc");
  });

  it("comparePayoffMethods returns both variants", () => {
    const c = comparePayoffMethods(debts, 100);
    expect(c.avalanche.method).toBe("avalanche");
    expect(c.snowball.method).toBe("snowball");
  });
});
