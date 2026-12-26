import { useEffect } from "react";

/**
 * Tracks the cursor across frosted glass surfaces so a soft monochrome spotlight
 * follows it. Throttled with requestAnimationFrame and skipped when the pointer is coarse
 * or reduced motion is on.
 */
export function useSpotlight(): void {
  useEffect(() => {
    if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
    const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let raf = 0;
    let last: { el: HTMLElement; x: number; y: number } | null = null;

    const onMove = (event: PointerEvent) => {
      if (reduced()) return;
      const target = event.target as Element | null;
      const el = target?.closest<HTMLElement>(".card-surface, .spotlight");
      if (!el) return;
      last = { el, x: event.clientX, y: event.clientY };
      if (raf) return;
      raf = requestAnimationFrame(() => {
        raf = 0;
        if (!last) return;
        const rect = last.el.getBoundingClientRect();
        last.el.style.setProperty("--mx", `${last.x - rect.left}px`);
        last.el.style.setProperty("--my", `${last.y - rect.top}px`);
      });
    };

    document.addEventListener("pointermove", onMove, { passive: true });
    return () => {
      document.removeEventListener("pointermove", onMove);
      if (raf) cancelAnimationFrame(raf);
    };
  }, []);
}
