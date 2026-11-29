import { duration as durationTokens } from "@lifesmart-financial-literacy/tokens";

/** Parse a CSS duration token such as "180ms" or "0.42s" into seconds. */
export function durationSeconds(css: string): number {
  const m = /^(\d+(?:\.\d+)?)(ms|s)$/.exec(css.trim());
  if (!m) {
    throw new Error(`durationSeconds expects a CSS time such as 180ms, got ${css}`);
  }
  const value = Number(m[1]);
  return m[2] === "s" ? value : value / 1000;
}

/** Token durations in seconds, for Motion `transition.duration`. */
export const DURATION = {
  fast: durationSeconds(durationTokens.fast),
  base: durationSeconds(durationTokens.base),
  slow: durationSeconds(durationTokens.slow),
  reveal: durationSeconds(durationTokens.reveal),
  leaderboard: durationSeconds(durationTokens.leaderboard),
} as const;
