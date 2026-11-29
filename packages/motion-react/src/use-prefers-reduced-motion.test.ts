/**
 * @vitest-environment jsdom
 */
import { cleanup, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { usePrefersReducedMotion } from "./use-prefers-reduced-motion.js";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function stubMatchMedia(matches: boolean) {
  const listeners = new Set<(ev: MediaQueryListEvent) => void>();
  const mq = {
    matches,
    media: "(prefers-reduced-motion: reduce)",
    addEventListener: (_: string, fn: (ev: MediaQueryListEvent) => void) => {
      listeners.add(fn);
    },
    removeEventListener: (_: string, fn: (ev: MediaQueryListEvent) => void) => {
      listeners.delete(fn);
    },
    dispatch: (next: boolean) => {
      mq.matches = next;
      for (const fn of listeners) fn({ matches: next } as MediaQueryListEvent);
    },
  };
  vi.stubGlobal("matchMedia", vi.fn(() => mq) as unknown as typeof window.matchMedia);
  return mq;
}

describe("usePrefersReducedMotion", () => {
  it("is false when the query does not match", () => {
    stubMatchMedia(false);
    const { result } = renderHook(() => usePrefersReducedMotion());
    expect(result.current).toBe(false);
  });

  it("is true when the user prefers reduced motion", () => {
    stubMatchMedia(true);
    const { result } = renderHook(() => usePrefersReducedMotion());
    expect(result.current).toBe(true);
  });
});
