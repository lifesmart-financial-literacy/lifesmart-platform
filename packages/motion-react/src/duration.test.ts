import { describe, expect, it } from "vitest";
import { duration, ease, spring as springTokens } from "@lifesmart-financial-literacy/tokens";
import { DURATION, durationSeconds } from "./duration.js";
import { EASE, ENTER_OFFSET_PX, spring, transition } from "./presets.js";

describe("durationSeconds", () => {
  it("parses ms and s", () => {
    expect(durationSeconds("180ms")).toBe(0.18);
    expect(durationSeconds("0.42s")).toBe(0.42);
  });

  it("rejects junk", () => {
    expect(() => durationSeconds("180")).toThrow(/CSS time/);
  });
});

describe("token alignment", () => {
  it("exposes Marketing durations in seconds", () => {
    expect(DURATION.fast).toBe(0.18);
    expect(DURATION.base).toBe(0.42);
    expect(DURATION.slow).toBe(0.72);
    expect(DURATION.fast).toBe(durationSeconds(duration.fast));
    expect(DURATION.base).toBe(durationSeconds(duration.base));
  });

  it("uses Marketing easing tuples", () => {
    expect(EASE.out).toEqual([0.22, 1, 0.36, 1]);
    expect(EASE.quick).toEqual([0.16, 1, 0.3, 1]);
    expect(EASE.inOut).toEqual([0.65, 0, 0.35, 1]);
    expect(`cubic-bezier(${EASE.out.join(", ")})`.replace(/, /g, ", ")).toBeDefined();
    expect(ease["out-soft"]).toContain("0.22");
  });

  it("uses token springs and Marketing soft as default", () => {
    expect(spring.soft).toEqual(springTokens.soft);
    expect(transition.spring).toEqual(springTokens.soft);
    expect(transition.base).toEqual({ duration: 0.42, ease: EASE.out });
    expect(transition.fast).toEqual({ duration: 0.18, ease: EASE.quick });
    expect(ENTER_OFFSET_PX).toBe(16);
  });
});
