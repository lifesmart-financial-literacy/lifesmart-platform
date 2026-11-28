# @lifesmart-financial-literacy/money-core

Pure, framework-free TypeScript money maths for the LifeSmart suite. No DOM, no I/O, no
logging, no dependencies, so it runs the same in a browser, a Cloudflare Worker, or Node.

```ts
import { calcTotals, simulateDebtPayoff, lifeBalanceSnapshot } from "@lifesmart/money-core";
// or narrower entry points:
import { calcTotals } from "@lifesmart/money-core/net-worth";
import { biggestJump } from "@lifesmart/money-core/life-balance";
```

(`@lifesmart/money-core` is an npm alias; see `docs/publishing.md` at the repo root.)

## Where the code came from

| Module                           | Source                                                                           | Changes                                                  |
| -------------------------------- | -------------------------------------------------------------------------------- | -------------------------------------------------------- |
| `net-worth/calculations.ts`      | networth-tool `packages/db/src/calculations.ts`                                  | Prettier formatting only                                 |
| `net-worth/householdNetWorth.ts` | networth-tool `packages/db/src/householdNetWorth.ts`                             | Prettier formatting only                                 |
| `net-worth/debtPayoffPlanner.ts` | networth-tool `packages/db/src/debtPayoffPlanner.ts`                             | `.js` import suffix for ESM                              |
| `life-balance/scoring.ts`        | Lifebalance `src/lifebalance/LifeBalance.js`, `pages/Page2.js`, `pages/Page5.js` | Logic pulled out of React components into pure functions |

The networth-tool tests (`calculations.test.ts`, `householdNetWorth.test.ts`,
`debtPayoffPlanner.test.ts`) are ported unchanged apart from import suffixes.
`extra.test.ts`, `scoring.test.ts` and `parity.test.ts` are new; `parity.test.ts` runs the
original Lifebalance logic side by side with this package on 2,000 random sessions.

## API

### Net worth (`/net-worth`)

| Export                                                                                       | What it does                                                               |
| -------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| `calcTotals(assets, debts)`                                                                  | `{ totalAssets, totalDebts, netWorth }`                                    |
| `totalInterestDrag(debts)`                                                                   | Monthly interest cost; null APR uses `DEFAULT_DEBT_RATES[category]` or 15% |
| `calcProjection(netWorth, monthlySurplus, age, growth?)`                                     | Yearly optimistic / conservative points to age 70 (deterministic jitter)   |
| `growthRatesFromBps`, `DEFAULT_PROJECTION_GROWTH`                                            | Growth multipliers (default 8% / 5%)                                       |
| `ageBenchmark(age)`, `calculatePercentile(nw, benchmark)`                                    | Hard-coded UK age brackets; no other users' data                           |
| `calculateHealthScore(assets, debts, income, spending, answers)`                             | 0-100 money health score                                                   |
| `calculateFIMetrics(productiveAssets, monthlySpending, surplus, age, rate?)`                 | FIRE number, Coast FI, progress, years to FI                               |
| `calculateDebtTimeline(debt)`                                                                | Months to debt-free (cap 360) and a red / amber / blue colour              |
| `simulateDebtPayoff(debts, "avalanche" \| "snowball", extraMonthly)`, `comparePayoffMethods` | Multi-debt payoff simulation                                               |
| `summarizeHouseholdNetWorth`, `netWorthForScopes`, `sumScopedAssets`                         | Mine / joint / partner views                                               |
| `fmt`, `fmtK`                                                                                | GBP formatting (`£1,235`, `£12k`, `£2.5M`)                                 |

### Life Balance (`/life-balance`)

| Export                                                               | What it does                                           |
| -------------------------------------------------------------------- | ------------------------------------------------------ |
| `LIFE_AREAS`, `LIFE_AREA_LABELS`                                     | The seven wheel areas (id, label, prompt) in app order |
| `SCORE_MIN`, `SCORE_MAX`, `DEFAULT_SCORE`                            | 0, 10, 5                                               |
| `averageScore(scores)` / `formatAverage(scores)`                     | Mean to 1 dp (`null` / `"-"` when empty)               |
| `biggestJump(base, after, labels?)`                                  | Area with the largest improvement                      |
| `MONEY_ACTIONS`, `TIME_ACTIONS`                                      | Advice tables, verbatim                                |
| `recommendedMoneyAction`, `recommendedTimeAction`, `fallback*Action` | The advice Page 5 shows                                |
| `lifeBalanceSnapshot({ base, money, time })`                         | Everything the Personal Snapshot shows, in one call    |

## Preserved quirks (behaviour unchanged on purpose)

- Averages are rounded to one decimal **before** the `>= 8` / `>= 6` advice thresholds.
- `biggestJump` ties go to the earlier area, and if every area drops it returns the
  smallest drop (a negative value).
- The advice tables say "Health & Wellbeing" and "Growth & Purpose", but the wheel labels
  are "Health & Well-being" and "Personal Growth & Purpose", so those two areas always get
  the fallback advice. Fixing this is a product decision; it is pinned by a test so the
  change is deliberate when it happens.
- `calcProjection` adds deterministic pseudo-random jitter seeded from the net worth.

## Publishing

`publishConfig` targets GitHub Packages. Nothing has been published yet; see
`docs/publishing.md`.
