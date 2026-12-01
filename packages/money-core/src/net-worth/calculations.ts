/**
 * Pure net-worth / projection math shared by API and web.
 * Do not log or persist secrets here.
 *
 * Peer comparison uses hardcoded UK-style age brackets from `ageBenchmark` only -
 * no aggregation of other users' data.
 */

export interface ProjectionPoint {
  age: number;
  optimistic: number;
  conservative: number;
}

export interface AssetValue {
  value: number;
}

export interface DebtBalance {
  balance: number;
}

/** Annual default APR % by `debts.category` when `interest_rate` is null. */
export const DEFAULT_DEBT_RATES: Record<string, number> = {
  mortgage: 4.5,
  credit_card: 24,
  car_loan: 9,
  personal_loan: 11,
  student_loan: 7.3,
  other: 15,
};

export interface DebtForInterest {
  balance: number;
  interestRate: number | null;
  category: string;
}

/**
 * Monthly interest cost (currency per month): sum of balance × APR / 100 / 12.
 * When `interestRate` is null, uses `DEFAULT_DEBT_RATES[category]` or 15%.
 */
export function totalInterestDrag(debts: DebtForInterest[]): number {
  return debts.reduce((s, d) => {
    const raw = d.interestRate;
    const rate = raw === null || raw === undefined ? (DEFAULT_DEBT_RATES[d.category] ?? 15) : raw;
    return s + (d.balance * rate) / 100 / 12;
  }, 0);
}

export function calcTotals(
  assets: AssetValue[],
  debts: DebtBalance[],
): { totalAssets: number; totalDebts: number; netWorth: number } {
  const ta = assets.reduce((sum, a) => sum + (a.value ?? 0), 0);
  const td = debts.reduce((sum, d) => sum + (d.balance ?? 0), 0);
  return { totalAssets: ta, totalDebts: td, netWorth: ta - td };
}

export interface ProjectionGrowthRates {
  /** Annual growth multiplier for optimistic track, e.g. 1.08 for 8%. */
  optimistic: number;
  /** Annual growth multiplier for conservative track, e.g. 1.05 for 5%. */
  conservative: number;
}

export const DEFAULT_PROJECTION_GROWTH: ProjectionGrowthRates = {
  optimistic: 1.08,
  conservative: 1.05,
};

export function growthRatesFromBps(
  optimisticBps: number,
  conservativeBps: number,
): ProjectionGrowthRates {
  return {
    optimistic: 1 + optimisticBps / 10_000,
    conservative: 1 + conservativeBps / 10_000,
  };
}

export function calcProjection(
  nw: number,
  surplus: number,
  currentAge: number | null,
  growth: ProjectionGrowthRates = DEFAULT_PROJECTION_GROWTH,
): ProjectionPoint[] {
  const ageIn = currentAge ?? 35;
  const span = Math.max(0, 70 - ageIn);
  const points = Math.max(1, span + 1);

  const data: ProjectionPoint[] = [];
  let seed = (Math.abs(Math.round(nw)) % 9973) + 1;
  const rand = (): number => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff - 0.5;
  };

  const yearsInner = Math.max(points - 1, 1);
  const optBase: number[] = [nw];
  const conBase: number[] = [nw];
  let o = nw;
  let c = nw;
  for (let y = 1; y <= yearsInner; y++) {
    const s = Math.max(0, surplus) * 12;
    o = (o + s) * growth.optimistic;
    c = (c + s) * growth.conservative;
    optBase.push(o);
    conBase.push(c);
  }

  let oNoise = 0;
  let cNoise = 0;
  for (let y = 0; y < points; y++) {
    oNoise = oNoise * 0.55 + rand() * 0.18;
    cNoise = cNoise * 0.55 + rand() * 0.13;
    let jOpt = Math.round(optBase[y]! * (1 + oNoise));
    let jCon = Math.round(conBase[y]! * (1 + cNoise));
    if (jCon > jOpt) {
      const t = jCon;
      jCon = jOpt;
      jOpt = t;
    }
    data.push({
      age: ageIn + y,
      optimistic: Math.max(-500_000, jOpt),
      conservative: Math.max(-500_000, jCon),
    });
  }
  return data;
}

export function ageBenchmark(age: number | null): { median: number; tracked: number } | null {
  if (age == null || age < 18) {
    return null;
  }
  const a = age;
  if (a < 25) {
    return { median: 5000, tracked: 18000 };
  }
  if (a < 30) {
    return { median: 25000, tracked: 52000 };
  }
  if (a < 35) {
    return { median: 60000, tracked: 105000 };
  }
  if (a < 40) {
    return { median: 110000, tracked: 185000 };
  }
  if (a < 50) {
    return { median: 185000, tracked: 290000 };
  }
  if (a < 60) {
    return { median: 310000, tracked: 460000 };
  }
  return { median: 420000, tracked: 610000 };
}

export interface HealthAnswers {
  emergencyFund: "yes" | "partial" | "no";
  pensionMatch: "yes" | "partial" | "no";
  investsMonthly: "yes" | "no";
  hasBudget: "yes" | "no";
  hasWill: "yes" | "no";
  hasProtection: "yes" | "no";
}

type PartialHealth = Partial<HealthAnswers>;

export interface AssetForHealth {
  value: number;
}
export interface DebtForHealth {
  balance: number;
  interestRate: number | null;
  category: string;
}

export function calculateHealthScore(
  assets: AssetForHealth[],
  debts: DebtForHealth[],
  income: number,
  spending: number,
  answers: PartialHealth,
): { score: number; isPartial: boolean; answered: number } {
  const surplus = income - spending;
  let earned = 0;

  if (assets.some((a) => (a.value ?? 0) > 0)) {
    earned += 5;
  }

  const { totalAssets, totalDebts } = calcTotals(assets, debts);
  const netWorth = totalAssets - totalDebts;
  if (netWorth > 0) {
    earned += 15;
  }

  const effectiveApr = (d: DebtForHealth): number =>
    d.interestRate === null || d.interestRate === undefined
      ? (DEFAULT_DEBT_RATES[d.category] ?? 15)
      : d.interestRate;

  const hasHighAprDebt = debts.some((d) => (d.balance ?? 0) > 0 && effectiveApr(d) > 15);
  if (!hasHighAprDebt) {
    earned += 10;
  }

  if (surplus > 0 && income > 0) {
    earned += Math.min(10, 10 * (surplus / income));
  }

  const qEmergency = answers.emergencyFund;
  if (qEmergency === "yes") {
    earned += 15;
  } else if (qEmergency === "partial") {
    earned += 8;
  }

  const qPen = answers.pensionMatch;
  if (qPen === "yes") {
    earned += 12;
  } else if (qPen === "partial") {
    earned += 6;
  }

  if (answers.investsMonthly === "yes") {
    earned += 12;
  }
  if (answers.hasBudget === "yes") {
    earned += 8;
  }
  if (answers.hasWill === "yes") {
    earned += 6;
  }
  if (answers.hasProtection === "yes") {
    earned += 6;
  }

  const qKeys: (keyof HealthAnswers)[] = [
    "emergencyFund",
    "pensionMatch",
    "investsMonthly",
    "hasBudget",
    "hasWill",
    "hasProtection",
  ];
  let answered = 0;
  for (const k of qKeys) {
    if (answers[k] !== undefined && answers[k] !== null) {
      answered += 1;
    }
  }

  const maxPossible = 99;
  const score = Math.round((earned / maxPossible) * 100);
  return {
    score: Math.min(100, Math.max(0, score)),
    isPartial: answered < 6,
    answered,
  };
}

export function calculatePercentile(
  netWorth: number,
  benchmark: { median: number; tracked: number } | null,
): number | null {
  if (!benchmark) {
    return null;
  }
  const ratio = netWorth / benchmark.median;
  if (ratio <= 0) {
    return 10;
  }
  if (ratio < 0.5) {
    return 25;
  }
  if (ratio < 0.8) {
    return 35;
  }
  if (ratio < 1) {
    return 45;
  }
  if (ratio < 1.5) {
    return 60;
  }
  if (ratio < 2) {
    return 72;
  }
  if (ratio < 3) {
    return 82;
  }
  return 90;
}

export function calculateFIMetrics(
  productiveAssets: number,
  monthlySpending: number,
  surplus: number,
  age: number,
  fiGrowthRate = 0.07,
): {
  fireNumber: number | null;
  coastFINumber: number | null;
  fiProgress: number;
  yearsToFI: number | null;
} {
  const growth = 1 + fiGrowthRate;
  const fireNumber = monthlySpending > 0 ? monthlySpending * 12 * 25 : null;
  const coastFINumber =
    fireNumber !== null && monthlySpending > 0
      ? fireNumber / Math.pow(growth, Math.max(1, 65 - age))
      : null;

  let fiProgress = 0;
  if (fireNumber !== null && fireNumber > 0) {
    fiProgress = Math.min(100, Math.round((productiveAssets / fireNumber) * 100));
  }

  let yearsToFI: number | null = null;
  if (surplus > 0 && fireNumber !== null && productiveAssets < fireNumber && monthlySpending > 0) {
    const gap = fireNumber - productiveAssets;
    const annualSave = surplus * 12;
    const inner = 1 + (gap * fiGrowthRate) / annualSave;
    if (annualSave > 0 && inner > 0 && growth > 1) {
      yearsToFI = Math.ceil(Math.log(inner) / Math.log(growth));
    }
  }

  return { fireNumber, coastFINumber, fiProgress, yearsToFI };
}

export interface DebtForTimeline {
  balance: number;
  interestRate: number | null;
  category: string;
  minPayment: number | null;
}

export function calculateDebtTimeline(debt: DebtForTimeline): {
  monthsToFree: number;
  colour: "red" | "amber" | "blue";
} {
  const apr =
    debt.interestRate === null || debt.interestRate === undefined
      ? (DEFAULT_DEBT_RATES[debt.category] ?? 15)
      : debt.interestRate;
  const monthlyInterest = (debt.balance * apr) / 100 / 12;
  const defaultPay = Math.max(25, debt.balance * 0.02);
  const effectivePayment =
    debt.minPayment !== null && debt.minPayment !== undefined && debt.minPayment > 0
      ? debt.minPayment
      : defaultPay;
  const netPrincipal = Math.max(effectivePayment - monthlyInterest, 1);
  let months = Math.ceil(debt.balance / netPrincipal);
  if (months > 360) {
    months = 360;
  }
  let colour: "red" | "amber" | "blue";
  if (apr > 15) {
    colour = "red";
  } else if (apr > 8) {
    colour = "amber";
  } else {
    colour = "blue";
  }
  return { monthsToFree: months, colour };
}

/** GBP formatting for tests (fixed £ symbol). */
export function fmt(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) {
    return "£0";
  }
  const a = Math.abs(Math.round(value)).toLocaleString("en-GB");
  return value < 0 ? `-£${a}` : `£${a}`;
}

export function fmtK(value: number | null | undefined): string {
  if (value == null || Number.isNaN(value)) {
    return "£0";
  }
  const a = Math.abs(value);
  if (a >= 1_000_000) {
    return `£${(a / 1e6).toFixed(1)}M`;
  }
  if (a >= 1000) {
    return `£${(a / 1000).toFixed(0)}k`;
  }
  return `£${Math.round(a)}`;
}
