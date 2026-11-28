import { DEFAULT_DEBT_RATES } from "./calculations.js";

export type PayoffMethod = "avalanche" | "snowball";

export interface DebtForPayoffPlan {
  id: string;
  name: string;
  balance: number;
  interestRate: number | null;
  category: string;
  minPayment: number | null;
}

export interface DebtPayoffOrderEntry {
  id: string;
  name: string;
  payoffMonth: number;
}

export interface DebtPayoffPlanResult {
  method: PayoffMethod;
  extraMonthly: number;
  monthsToDebtFree: number;
  totalInterestPaid: number;
  totalPaid: number;
  payoffOrder: DebtPayoffOrderEntry[];
}

const MAX_MONTHS = 600;
const PAID_EPSILON = 0.01;

interface SimDebt {
  id: string;
  name: string;
  balance: number;
  apr: number;
  min: number;
  paidOff: boolean;
}

function effectiveApr(debt: DebtForPayoffPlan): number {
  return debt.interestRate === null || debt.interestRate === undefined
    ? (DEFAULT_DEBT_RATES[debt.category] ?? 15)
    : debt.interestRate;
}

function effectiveMinPayment(debt: DebtForPayoffPlan, balance: number): number {
  const apr = effectiveApr(debt);
  const monthlyInterest = (balance * apr) / 100 / 12;
  const defaultPay = Math.max(25, balance * 0.02);
  const configured =
    debt.minPayment !== null && debt.minPayment !== undefined && debt.minPayment > 0
      ? debt.minPayment
      : defaultPay;
  return Math.max(configured, monthlyInterest + 1);
}

function pickTarget(debts: SimDebt[], method: PayoffMethod): SimDebt | null {
  const alive = debts.filter((d) => d.balance > PAID_EPSILON);
  if (alive.length === 0) {
    return null;
  }
  if (method === "avalanche") {
    return [...alive].sort((a, b) => b.apr - a.apr || a.balance - b.balance)[0]!;
  }
  return [...alive].sort((a, b) => a.balance - b.balance || b.apr - a.apr)[0]!;
}

function initSimDebts(debts: DebtForPayoffPlan[]): SimDebt[] {
  return debts
    .filter((d) => d.balance > PAID_EPSILON)
    .map((d) => {
      const balance = Math.max(0, d.balance);
      return {
        id: d.id,
        name: d.name,
        balance,
        apr: effectiveApr(d),
        min: effectiveMinPayment(d, balance),
        paidOff: false,
      };
    });
}

/** Multi-debt avalanche / snowball with optional extra monthly payment. */
export function simulateDebtPayoff(
  debts: DebtForPayoffPlan[],
  method: PayoffMethod,
  extraMonthly: number,
): DebtPayoffPlanResult {
  const state = initSimDebts(debts);
  const extra = Math.max(0, extraMonthly);

  if (state.length === 0) {
    return {
      method,
      extraMonthly: extra,
      monthsToDebtFree: 0,
      totalInterestPaid: 0,
      totalPaid: 0,
      payoffOrder: [],
    };
  }

  let months = 0;
  let totalInterest = 0;
  let rolledMinPayments = 0;
  const payoffOrder: DebtPayoffOrderEntry[] = [];

  while (state.some((d) => d.balance > PAID_EPSILON) && months < MAX_MONTHS) {
    months += 1;

    for (const d of state) {
      if (d.balance > PAID_EPSILON) {
        const interest = (d.balance * d.apr) / 100 / 12;
        d.balance += interest;
        totalInterest += interest;
      }
    }

    const alive = state.filter((d) => d.balance > PAID_EPSILON);
    const target = pickTarget(alive, method);
    let extraPool = extra + rolledMinPayments;
    rolledMinPayments = 0;

    for (const d of alive) {
      const pay = Math.min(d.min, d.balance);
      d.balance -= pay;
    }

    if (target && extraPool > 0 && target.balance > PAID_EPSILON) {
      const pay = Math.min(extraPool, target.balance);
      target.balance -= pay;
      extraPool -= pay;
    }

    for (const d of state) {
      if (d.balance <= PAID_EPSILON && !d.paidOff) {
        d.paidOff = true;
        d.balance = 0;
        rolledMinPayments += d.min;
        payoffOrder.push({ id: d.id, name: d.name, payoffMonth: months });
      }
    }
  }

  const startingPrincipal = initSimDebts(debts).reduce((s, d) => s + d.balance, 0);
  const totalPaid = startingPrincipal + totalInterest;

  return {
    method,
    extraMonthly: extra,
    monthsToDebtFree: months,
    totalInterestPaid: Math.round(totalInterest * 100) / 100,
    totalPaid: Math.round(totalPaid * 100) / 100,
    payoffOrder,
  };
}

export function comparePayoffMethods(
  debts: DebtForPayoffPlan[],
  extraMonthly: number,
): { avalanche: DebtPayoffPlanResult; snowball: DebtPayoffPlanResult } {
  return {
    avalanche: simulateDebtPayoff(debts, "avalanche", extraMonthly),
    snowball: simulateDebtPayoff(debts, "snowball", extraMonthly),
  };
}
