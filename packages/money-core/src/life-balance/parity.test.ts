// Parity check: the original Lifebalance logic (LifeBalance.js + Page5.js, copied below with
// only the React parts removed) must agree with lifeBalanceSnapshot on random inputs.
import { describe, expect, it } from "vitest";
import { LIFE_AREA_LABELS, MONEY_ACTIONS, TIME_ACTIONS, lifeBalanceSnapshot } from "./scoring.js";
import { fallbackMoneyAction, fallbackTimeAction } from "./scoring.js";

/* eslint-disable @typescript-eslint/no-explicit-any */
function original(baseScores: number[], cashScores: number[], timeScores: number[]) {
  const avg = (arr: number[]) =>
    arr.length ? (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1) : "-";
  const averages: any = { now: avg(baseScores), money: avg(cashScores), time: avg(timeScores) };
  let biggestMoney: any = { area: "", value: 0 };
  let biggestTime: any = { area: "", value: 0 };
  if (baseScores.length && cashScores.length) {
    let maxDiff = -Infinity;
    LIFE_AREA_LABELS.forEach((area, i) => {
      const diff = cashScores[i]! - baseScores[i]!;
      if (diff > maxDiff) {
        maxDiff = diff;
        biggestMoney = { area, value: +diff.toFixed(1) };
      }
    });
  }
  if (baseScores.length && timeScores.length) {
    let maxDiff = -Infinity;
    LIFE_AREA_LABELS.forEach((area, i) => {
      const diff = timeScores[i]! - baseScores[i]!;
      if (diff > maxDiff) {
        maxDiff = diff;
        biggestTime = { area, value: +diff.toFixed(1) };
      }
    });
  }
  // Page5.js: same fallback branches, evaluated with the string averages.
  const fbMoney = () => {
    if (averages.now >= 8) return fallbackMoneyAction({ now: 8 }, biggestMoney);
    if (biggestMoney.value < 2) return fallbackMoneyAction({ now: 0 }, { area: "", value: 0 });
    if (averages.now >= 6) return fallbackMoneyAction({ now: 6 }, { area: "", value: 9 });
    return fallbackMoneyAction({ now: 0 }, { area: "", value: 9 });
  };
  const fbTime = () => {
    if (averages.now >= 8) return fallbackTimeAction({ now: 8 }, biggestTime);
    if (biggestTime.value < 2) return fallbackTimeAction({ now: 0 }, { area: "", value: 0 });
    if (averages.now >= 6) return fallbackTimeAction({ now: 6 }, { area: "", value: 9 });
    return fallbackTimeAction({ now: 0 }, { area: "", value: 9 });
  };
  const moneyAction = MONEY_ACTIONS.find((a) => a.area === biggestMoney.area)?.action || fbMoney();
  const timeAction = TIME_ACTIONS.find((a) => a.area === biggestTime.area)?.action || fbTime();
  return { averages, biggestMoney, biggestTime, moneyAction, timeAction };
}

function rng(seed: number) {
  return () => {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    return seed / 0xffffffff;
  };
}

describe("parity with the Lifebalance app", () => {
  it("matches on 2,000 random sessions", () => {
    const r = rng(42);
    const scores = () => Array.from({ length: 7 }, () => Math.round(r() * 10));
    const maybe = () => (r() < 0.1 ? [] : scores());
    for (let i = 0; i < 2000; i++) {
      const base = maybe();
      const money = maybe();
      const time = maybe();
      const o = original(base, money, time);
      const s = lifeBalanceSnapshot({ base, money, time });
      const num = (v: string) => (v === "-" ? null : Number(v));
      expect(s.averages).toEqual({
        now: num(o.averages.now),
        money: num(o.averages.money),
        time: num(o.averages.time),
      });
      expect({ area: s.biggestMoney.area, value: s.biggestMoney.value }).toEqual(o.biggestMoney);
      expect({ area: s.biggestTime.area, value: s.biggestTime.value }).toEqual(o.biggestTime);
      expect(s.biggestMoney.action).toBe(o.moneyAction);
      expect(s.biggestTime.action).toBe(o.timeAction);
    }
  });
});
