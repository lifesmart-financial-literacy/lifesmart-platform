import { describe, expect, it } from "vitest";
import {
  DEFAULT_SCORE,
  LIFE_AREAS,
  LIFE_AREA_LABELS,
  MONEY_ACTIONS,
  SCORE_MAX,
  SCORE_MIN,
  TIME_ACTIONS,
  averageScore,
  biggestJump,
  fallbackMoneyAction,
  fallbackTimeAction,
  formatAverage,
  lifeBalanceSnapshot,
  recommendedMoneyAction,
  recommendedTimeAction,
} from "./scoring.js";

const fives = Array(7).fill(DEFAULT_SCORE) as number[];

describe("LIFE_AREAS", () => {
  it("has the seven app areas in order", () => {
    expect(LIFE_AREA_LABELS).toEqual([
      "Health & Well-being",
      "Family & Connections",
      "Career & Income",
      "Lifestyle, Spending & Fun",
      "Housing, Safety & Security",
      "Giving & Contribution",
      "Personal Growth & Purpose",
    ]);
  });

  it("has unique ids and a prompt for every area", () => {
    expect(new Set(LIFE_AREAS.map((a) => a.id)).size).toBe(7);
    for (const a of LIFE_AREAS) expect(a.prompt.length).toBeGreaterThan(0);
  });

  it("uses a 0-10 scale starting at 5", () => {
    expect([SCORE_MIN, SCORE_MAX, DEFAULT_SCORE]).toEqual([0, 10, 5]);
  });
});

describe("averageScore / formatAverage", () => {
  it("returns null and '-' when there are no scores", () => {
    expect(averageScore([])).toBeNull();
    expect(formatAverage([])).toBe("-");
  });

  it("rounds to one decimal place like toFixed(1)", () => {
    const scores = [6, 7, 5, 8, 6, 4, 7]; // 43 / 7 = 6.142857...
    expect(averageScore(scores)).toBe(6.1);
    expect(formatAverage(scores)).toBe("6.1");
  });

  it("keeps a trailing .0 in the display string", () => {
    expect(formatAverage(fives)).toBe("5.0");
    expect(averageScore(fives)).toBe(5);
  });

  it("rounds before comparison (7.96 -> 8.0)", () => {
    // 55.7 / 7 = 7.957...
    const scores = [8, 8, 8, 8, 8, 8, 7.7];
    expect(formatAverage(scores)).toBe("8.0");
    expect(averageScore(scores)).toBe(8);
  });
});

describe("biggestJump", () => {
  it("is empty when either list is empty", () => {
    expect(biggestJump([], fives)).toEqual({ area: "", value: 0 });
    expect(biggestJump(fives, [])).toEqual({ area: "", value: 0 });
  });

  it("finds the area with the largest increase", () => {
    const after = [5, 6, 9, 5, 5, 5, 5];
    expect(biggestJump(fives, after)).toEqual({ area: "Career & Income", value: 4 });
  });

  it("gives ties to the earlier area", () => {
    const after = [5, 8, 5, 8, 5, 5, 5];
    expect(biggestJump(fives, after).area).toBe("Family & Connections");
  });

  it("returns the least-bad drop when every area goes down", () => {
    const base = [9, 9, 9, 9, 9, 9, 9];
    const after = [1, 2, 3, 8, 4, 5, 6];
    expect(biggestJump(base, after)).toEqual({
      area: "Lifestyle, Spending & Fun",
      value: -1,
    });
  });

  it("returns zero for no change, on the first area", () => {
    expect(biggestJump(fives, fives)).toEqual({ area: "Health & Well-being", value: 0 });
  });

  it("rounds the value to one decimal place", () => {
    const after = [5.26, 5, 5, 5, 5, 5, 5];
    expect(biggestJump(fives, after).value).toBe(0.3);
  });

  it("accepts custom area labels", () => {
    expect(biggestJump([1, 1], [1, 3], ["a", "b"])).toEqual({ area: "b", value: 2 });
  });
});

describe("fallback actions", () => {
  const big = { area: "x", value: 3 };
  const small = { area: "x", value: 1 };

  it("checks now >= 8 first", () => {
    expect(fallbackMoneyAction({ now: 8 }, small)).toMatch(/great financial position/);
    expect(fallbackTimeAction({ now: 8 }, small)).toMatch(/already doing great/);
  });

  it("then a jump under 2 points", () => {
    expect(fallbackMoneyAction({ now: 7 }, small)).toMatch(/quite balanced/);
    expect(fallbackTimeAction({ now: 3 }, small)).toMatch(/quite balanced/);
  });

  it("then now >= 6", () => {
    expect(fallbackMoneyAction({ now: 6 }, big)).toMatch(/right track/);
    expect(fallbackTimeAction({ now: 6.5 }, big)).toMatch(/small pockets of time/);
  });

  it("otherwise the low-score advice", () => {
    expect(fallbackMoneyAction({ now: 5.9 }, big)).toMatch(/^Start with small/);
    expect(fallbackTimeAction({ now: 2 }, big)).toMatch(/^Start with small/);
  });

  it("treats an empty average like the app's '-' (never >= n)", () => {
    expect(fallbackMoneyAction({ now: null }, big)).toMatch(/^Start with small/);
    expect(fallbackTimeAction({ now: null }, small)).toMatch(/quite balanced/);
  });
});

describe("recommended actions", () => {
  it("uses the area's listed action when the label matches", () => {
    const jump = { area: "Housing, Safety & Security", value: 4 };
    expect(recommendedMoneyAction({ now: 5 }, jump)).toBe(MONEY_ACTIONS[4]!.action);
    expect(recommendedTimeAction({ now: 5 }, jump)).toBe(TIME_ACTIONS[4]!.action);
  });

  it("has an action for each of the seven areas in both tables", () => {
    expect(MONEY_ACTIONS).toHaveLength(7);
    expect(TIME_ACTIONS).toHaveLength(7);
  });

  // Known quirk, preserved on purpose: the action tables use "Health & Wellbeing" and
  // "Growth & Purpose", but the wheel labels are "Health & Well-being" and
  // "Personal Growth & Purpose", so those two areas fall back.
  it.each(["Health & Well-being", "Personal Growth & Purpose"])(
    "falls back for %s because the labels differ (app behaviour)",
    (area) => {
      const jump = { area, value: 4 };
      expect(recommendedMoneyAction({ now: 5 }, jump)).toBe(fallbackMoneyAction({ now: 5 }, jump));
      expect(recommendedTimeAction({ now: 5 }, jump)).toBe(fallbackTimeAction({ now: 5 }, jump));
    },
  );

  it("falls back when there is no area", () => {
    const none = { area: "", value: 0 };
    expect(recommendedMoneyAction({ now: null }, none)).toMatch(/quite balanced/);
  });
});

describe("lifeBalanceSnapshot", () => {
  it("computes what the Personal Snapshot page shows", () => {
    const base = [4, 6, 5, 7, 3, 6, 5];
    const money = [5, 7, 7, 8, 8, 6, 6];
    const time = [6, 9, 5, 8, 4, 7, 6];
    const s = lifeBalanceSnapshot({ base, money, time });
    expect(s.averages).toEqual({ now: 5.1, money: 6.7, time: 6.4 });
    expect(s.biggestMoney.area).toBe("Housing, Safety & Security");
    expect(s.biggestMoney.value).toBe(5);
    expect(s.biggestMoney.action).toBe(MONEY_ACTIONS[4]!.action);
    expect(s.biggestTime.area).toBe("Family & Connections");
    expect(s.biggestTime.value).toBe(3);
    expect(s.biggestTime.action).toBe(TIME_ACTIONS[1]!.action);
  });

  it("handles an unfinished flow", () => {
    const s = lifeBalanceSnapshot({ base: fives, money: [], time: [] });
    expect(s.averages).toEqual({ now: 5, money: null, time: null });
    expect(s.biggestMoney).toMatchObject({ area: "", value: 0 });
    expect(s.biggestMoney.action).toMatch(/quite balanced/);
  });

  it("does not mutate its inputs", () => {
    const base = Object.freeze([...fives]);
    const money = Object.freeze([6, 6, 6, 6, 6, 6, 6]);
    expect(() => lifeBalanceSnapshot({ base, money, time: money })).not.toThrow();
  });
});
