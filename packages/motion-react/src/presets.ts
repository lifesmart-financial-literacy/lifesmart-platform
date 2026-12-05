import type { Transition, Variants } from "motion/react";
import {
  ease,
  motion as motionTokens,
  spring as springTokens,
} from "@lifesmart-financial-literacy/tokens";
import { DURATION } from "./duration.js";

/** Cubic-bezier tuples, same curves as the CSS `--ls-ease-*` tokens. */
export const EASE = {
  out: parseEase(ease["out-soft"]),
  quick: parseEase(ease["out-quick"]),
  inOut: parseEase(ease["in-out-soft"]),
} as const;

function parseEase(css: string): [number, number, number, number] {
  const m = /^cubic-bezier\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*\)$/.exec(
    css,
  );
  if (!m) {
    throw new Error(`parseEase expects cubic-bezier(...), got ${css}`);
  }
  return [Number(m[1]), Number(m[2]), Number(m[3]), Number(m[4])];
}

export const spring = {
  snappy: { ...springTokens.snappy },
  soft: { ...springTokens.soft },
  gentle: { ...springTokens.gentle },
} as const;

/** Standard Motion transitions. `spring` is the default soft spring. */
export const transition = {
  base: { duration: DURATION.base, ease: EASE.out },
  fast: { duration: DURATION.fast, ease: EASE.quick },
  slow: { duration: DURATION.slow, ease: EASE.out },
  spring: spring.soft,
} satisfies Record<string, Transition>;

export const ENTER_OFFSET_PX = motionTokens.enterOffsetPx;
export const STAGGER_CHILDREN = motionTokens.staggerChildren;

export const fadeUp: Variants = {
  hidden: { opacity: 0, y: ENTER_OFFSET_PX },
  show: { opacity: 1, y: 0, transition: transition.base },
};

export const fadeIn: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: transition.base },
};

export const scaleIn: Variants = {
  hidden: { opacity: 0, scale: 0.97 },
  show: { opacity: 1, scale: 1, transition: transition.base },
};

export const reducedFade: Variants = {
  hidden: { opacity: 0 },
  show: { opacity: 1, transition: transition.fast },
};

/** Parent wrapper - children inherit `hidden`/`show` and play in sequence. */
export const stagger = (
  staggerChildren: number = STAGGER_CHILDREN,
  delayChildren = 0,
): Variants => ({
  hidden: {},
  show: { transition: { staggerChildren, delayChildren } },
});
