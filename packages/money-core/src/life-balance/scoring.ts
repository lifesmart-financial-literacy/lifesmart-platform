/**
 * Life Balance wheel scoring, lifted from the Lifebalance app
 * (lifesmart-financial-literacy/Lifebalance, `src/lifebalance/LifeBalance.js` and
 * `src/lifebalance/pages/Page2.js` / `Page5.js`).
 *
 * Behaviour is kept identical to the app, including two quirks that are pinned by tests
 * and listed in the package README:
 *  - averages are rounded to one decimal place *before* they are compared;
 *  - action lookups match area labels exactly, and two labels in the action tables
 *    ("Health & Wellbeing", "Growth & Purpose") differ from the wheel labels
 *    ("Health & Well-being", "Personal Growth & Purpose"), so those areas always get the
 *    fallback advice.
 *
 * Pure functions only: no DOM, no storage, no logging.
 */

export const SCORE_MIN = 0;
export const SCORE_MAX = 10;
/** Starting slider value for every area in the app. */
export const DEFAULT_SCORE = 5;

export interface LifeArea {
  /** Stable id for storage / analytics. Not used by the original app. */
  id: string;
  /** Display label, exactly as the app shows it. */
  label: string;
  /** The reflection prompt under the label. */
  prompt: string;
}

/** The seven wheel areas, in app order (Page2.js). */
export const LIFE_AREAS: readonly LifeArea[] = [
  { id: "health", label: "Health & Well-being", prompt: "How am I doing mentally and physically?" },
  {
    id: "family",
    label: "Family & Connections",
    prompt: "Do I have people I rely on and who rely on me?",
  },
  {
    id: "career",
    label: "Career & Income",
    prompt: "Do I earn enough for the life I want, in a career that feels right?",
  },
  {
    id: "lifestyle",
    label: "Lifestyle, Spending & Fun",
    prompt: "Do I spend intentionally on joy, or just impulse?",
  },
  {
    id: "housing",
    label: "Housing, Safety & Security",
    prompt: "Does my living situation support or stress me?",
  },
  {
    id: "giving",
    label: "Giving & Contribution",
    prompt: "Do I give time or money to causes I care about?",
  },
  {
    id: "growth",
    label: "Personal Growth & Purpose",
    prompt: "Am I learning and moving toward my purpose?",
  },
];

export const LIFE_AREA_LABELS: readonly string[] = LIFE_AREAS.map((a) => a.label);

/** One score per area, in `LIFE_AREAS` order, each 0-10. */
export type LifeBalanceScores = readonly number[];

/**
 * Mean of the scores rounded to one decimal place, or `null` when there are none
 * (the app shows "-" in that case). Rounding matches `Number.prototype.toFixed(1)`.
 */
export function averageScore(scores: LifeBalanceScores): number | null {
  if (!scores.length) {
    return null;
  }
  return Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1));
}

/** The app's display string for an average: one decimal place, or "-" when empty. */
export function formatAverage(scores: LifeBalanceScores): string {
  return scores.length ? (scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1) : "-";
}

export interface LifeBalanceAverages {
  /** Average of today's ratings. */
  now: number | null;
  /** Average of ratings imagined with extra money. */
  money: number | null;
  /** Average of ratings imagined with extra time. */
  time: number | null;
}

export interface BiggestJump {
  /** Area label, or "" when it could not be computed. */
  area: string;
  /** Improvement in points, rounded to one decimal place. */
  value: number;
}

/**
 * The area with the largest improvement from `base` to `after`.
 *
 * Mirrors LifeBalance.js: returns `{ area: "", value: 0 }` if either list is empty;
 * otherwise the first area with the strictly greatest difference wins (so ties go to the
 * earlier area, and a negative "jump" is returned if every area went down).
 */
export function biggestJump(
  base: LifeBalanceScores,
  after: LifeBalanceScores,
  areas: readonly string[] = LIFE_AREA_LABELS,
): BiggestJump {
  let result: BiggestJump = { area: "", value: 0 };
  if (!base.length || !after.length) {
    return result;
  }
  let maxDiff = -Infinity;
  areas.forEach((area, i) => {
    const diff = (after[i] as number) - (base[i] as number);
    if (diff > maxDiff) {
      maxDiff = diff;
      result = { area, value: +diff.toFixed(1) };
    }
  });
  return result;
}

export interface LifeBalanceAction {
  area: string;
  action: string;
}

/** Advice when extra money goes to an area (Page5.js `MONEY_ACTIONS`, verbatim). */
export const MONEY_ACTIONS: readonly LifeBalanceAction[] = [
  {
    area: "Health & Wellbeing",
    action:
      "See if you can set aside some money within your budget to spend on better nutrition and exercise.",
  },
  {
    area: "Family & Connections",
    action:
      'Create a "relationship fund" for trips, shared meals or meaningful gifts. Schedule one experience this month and pay for it upfront so it really happens.',
  },
  {
    area: "Career & Income",
    action:
      "Invest in a skill course, mentor or certification that advances you toward a role you truly want. Treat it as a high-return asset, not an expense.",
  },
  {
    area: "Lifestyle, Spending & Fun",
    action:
      "Pre-plan fun experiences (concert, adventure day) instead of impulse buys to ensure lasting happiness.",
  },
  {
    area: "Housing, Safety & Security",
    action:
      "Build or top-up an emergency fund (3-6 months expenses) or pay down high-interest debt. This single move reduces financial anxiety quickly.",
  },
  {
    area: "Giving & Contribution",
    action:
      "Automate a monthly donation or set up a giving-pot for spontaneous causes. Align with values so generosity becomes a habit, not an after-thought.",
  },
  {
    area: "Growth & Purpose",
    action:
      'Allocate a "growth pot" for books, courses or retreats that stretch your mind. Commit to one paid learning experience in the next quarter.',
  },
];

/** Advice when extra time goes to an area (Page5.js `TIME_ACTIONS`, verbatim). */
export const TIME_ACTIONS: readonly LifeBalanceAction[] = [
  {
    area: "Health & Wellbeing",
    action:
      "Block 3×30-minute exercise or meditation sessions into your calendar this week. Protect them like appointments.",
  },
  {
    area: "Family & Connections",
    action:
      "Schedule a weekly device-free meal or call with loved ones. Consistency matters more than extravagant plans.",
  },
  {
    area: "Career & Income",
    action:
      "Dedicate one evening a week to career reflection, networking or portfolio projects that align with long-term goals.",
  },
  {
    area: "Lifestyle, Spending & Fun",
    action:
      "Reserve at least half a day each month for a low-cost hobby or local adventure you keep postponing.",
  },
  {
    area: "Housing, Safety & Security",
    action:
      "Use a weekend block to review insurance, create a household emergency plan, or declutter to make your home feel safer.",
  },
  {
    area: "Giving & Contribution",
    action:
      "Pledge two hours a month to a cause you care about (mentoring, community clean-up). Put the first date in your calendar now.",
  },
  {
    area: "Growth & Purpose",
    action:
      'Book a regular "learning hour" each week for reading, journaling or an online course to keep purpose front-of-mind.',
  },
];

/** `averages.now >= n` with the app's semantics: an empty average never qualifies. */
function nowAtLeast(averages: Pick<LifeBalanceAverages, "now">, n: number): boolean {
  return averages.now !== null && averages.now >= n;
}

/** Page5.js `getFallbackMoneyAction`. */
export function fallbackMoneyAction(
  averages: Pick<LifeBalanceAverages, "now">,
  biggestMoney: BiggestJump,
): string {
  if (nowAtLeast(averages, 8)) {
    return "You're already in a great financial position! Consider this a reminder to maintain your current spending habits and maybe help others develop similar financial discipline.";
  }
  if (biggestMoney.value < 2) {
    return "Your financial priorities are quite balanced! Focus on maintaining this equilibrium rather than making big changes. Small, consistent financial habits will compound over time.";
  }
  if (nowAtLeast(averages, 6)) {
    return "You're on the right track! Look for small ways to optimize your spending and saving. Even small adjustments to daily habits can create meaningful financial change over time.";
  }
  return "Start with small, manageable financial commitments. Even setting aside a small amount regularly can create meaningful change over time. Remember, consistency beats intensity.";
}

/** Page5.js `getFallbackTimeAction`. */
export function fallbackTimeAction(
  averages: Pick<LifeBalanceAverages, "now">,
  biggestTime: BiggestJump,
): string {
  if (nowAtLeast(averages, 8)) {
    return "You're already doing great! Consider this a reminder to maintain your current time management habits and maybe share your wisdom with others who could benefit from your approach.";
  }
  if (biggestTime.value < 2) {
    return "Your life areas are quite balanced! Focus on maintaining this equilibrium rather than making big changes. Small, consistent improvements in any area will compound over time.";
  }
  if (nowAtLeast(averages, 6)) {
    return "You're on the right track! Look for small pockets of time in your day (commute, waiting rooms, meal prep) to invest in activities that align with your values and goals.";
  }
  return "Start with small, manageable time commitments. Even 15 minutes daily in areas that matter to you can create meaningful change over time. Remember, consistency beats intensity.";
}

/** The money advice Page5 shows: the area's action if listed, else the fallback. */
export function recommendedMoneyAction(
  averages: Pick<LifeBalanceAverages, "now">,
  biggestMoney: BiggestJump,
): string {
  return (
    MONEY_ACTIONS.find((a) => a.area === biggestMoney.area)?.action ??
    fallbackMoneyAction(averages, biggestMoney)
  );
}

/** The time advice Page5 shows: the area's action if listed, else the fallback. */
export function recommendedTimeAction(
  averages: Pick<LifeBalanceAverages, "now">,
  biggestTime: BiggestJump,
): string {
  return (
    TIME_ACTIONS.find((a) => a.area === biggestTime.area)?.action ??
    fallbackTimeAction(averages, biggestTime)
  );
}

export interface LifeBalanceInput {
  /** Ratings today (Page 2). */
  base: LifeBalanceScores;
  /** Ratings imagined with extra money (Page 3). */
  money: LifeBalanceScores;
  /** Ratings imagined with extra time (Page 4). */
  time: LifeBalanceScores;
}

export interface LifeBalanceSnapshot {
  averages: LifeBalanceAverages;
  biggestMoney: BiggestJump & { action: string };
  biggestTime: BiggestJump & { action: string };
}

/** Everything the "Personal Snapshot" (Page 5) displays, computed in one call. */
export function lifeBalanceSnapshot(input: LifeBalanceInput): LifeBalanceSnapshot {
  const averages: LifeBalanceAverages = {
    now: averageScore(input.base),
    money: averageScore(input.money),
    time: averageScore(input.time),
  };
  const money = biggestJump(input.base, input.money);
  const time = biggestJump(input.base, input.time);
  return {
    averages,
    biggestMoney: { ...money, action: recommendedMoneyAction(averages, money) },
    biggestTime: { ...time, action: recommendedTimeAction(averages, time) },
  };
}
