/** Lightweight GPU-friendly motion helpers: spotlight glow, count-up stats, refresh motion. */
import { $$ } from "./dom";

const reduced = () =>
  document.documentElement.dataset.motion === "reduce" ||
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Tracks cursor position across elevated cards for a subtle monochrome spotlight sheen. */
function bindSpotlight() {
  if (!window.matchMedia("(hover: hover) and (pointer: fine)").matches) return;
  let raf = 0;
  let last: { el: HTMLElement; x: number; y: number } | null = null;
  document.addEventListener(
    "pointermove",
    (event) => {
      if (reduced()) return;
      const el = (event.target as Element | null)?.closest<HTMLElement>(
        ".card, .app-tile, .stat, .auth-card",
      );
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
    },
    { passive: true },
  );
}

/** Smoothly counts up pure integer stat figures on entrance. */
function animateStats() {
  if (reduced()) return;
  for (const el of $$<HTMLElement>(".stat-value, .stat dd")) {
    if (el.dataset.counted) continue;
    const raw = el.textContent?.trim() ?? "";
    const match = /^([£$+]?)([\d,]+)(%?)$/.exec(raw);
    if (!match) continue;
    const target = Number(match[2]!.replaceAll(",", ""));
    if (!Number.isFinite(target) || target === 0 || target > 1_000_000) continue;
    el.dataset.counted = "1";
    const [, prefix, , suffix] = match;
    const start = performance.now();
    const duration = 560;
    const fmt = (n: number) => `${prefix}${Math.round(n).toLocaleString("en-GB")}${suffix}`;
    const tick = (now: number) => {
      const p = Math.min(1, (now - start) / duration);
      const eased = 1 - (1 - p) ** 3;
      el.textContent = p < 1 ? fmt(target * eased) : raw;
      if (p < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
}

export function bindMotion() {
  bindSpotlight();
  animateStats();
  document.addEventListener("ls:refresh", () => {
    animateStats();
    const main = document.querySelector<HTMLElement>(".main");
    if (!main || reduced()) return;
    main.classList.remove("ls-refreshing");
    void main.offsetWidth;
    main.classList.add("ls-refreshing");
  });
}
