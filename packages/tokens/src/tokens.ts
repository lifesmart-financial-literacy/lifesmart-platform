/**
 * LifeSmart design tokens: single source of truth.
 *
 * Sources (see README for line-level detail):
 * - Brand palette, type, radius, motion, shadows: Marketing-Site `src/app/globals.css`
 *   `@theme` block ("Brand core", "Neutrals", "Type", "Radii", "Motion", "Shadows") and
 *   `src/app/fonts.css`.
 * - Classroom palette, MCQ choice colours, classroom motion and font: Buzzer
 *   `apps/web/src/index.css` (`[data-theme="lifesmart"]`, `[data-theme="lifesmart-night"]`)
 *   and `apps/web/tailwind.config.ts`.
 *
 * Values are copied, not invented. Do not add a colour here that is not in one of the
 * source apps without a design decision.
 */

/** Brand palette (Marketing-Site, Ali's October redesign). */
export const brandColors = {
  ink: "#06081a",
  "ink-800": "#0d1130",
  navy: "#161b45",
  "navy-700": "#1b2a4e",
  teal: "#14616e",
  "teal-600": "#135c69",
  "teal-400": "#1d8091",
  green: "#1fcb6a",
  "green-600": "#27df79",
  "green-400": "#41b47d",
  "green-200": "#86d0ac",
  rust: "#ff5a36",
  "rust-600": "#a63f1c",
  violet: "#7c5cff",
  "violet-300": "#b6aef8",
  cyan: "#19d3c5",
  blue: "#4a7ff7",
  gold: "#ffc83d",
  pink: "#ff4fa0",
  cream: "#faf7f3",
  sand: "#f2eee7",
  // Readable variants used for text on light backgrounds.
  "violet-readable": "#7351f2",
  "rust-readable": "#df4523",
  success: "#08783a",
  error: "#a63f1c",
} as const;

/** Neutrals (Marketing-Site). */
export const neutralColors = {
  "mint-50": "#faf7f3",
  "mint-100": "#e9f7f0",
  "mint-200": "#bce5d2",
  paper: "#ffffff",
  line: "#ddd8d0",
  "line-dark": "#24324a",
  muted: "#4f5368",
  "muted-dark": "#a9bcc6",
} as const;

/**
 * Classroom palette (Buzzer / LifeSmart.live "lifesmart" theme: navy + classroom yellow).
 * Buzzer stores these as space-separated RGB channels; hex here, channels via `rgbChannels`.
 */
export const classroomColors = {
  bg: "#f4f8fc",
  "bg-accent": "#e2eef8",
  surface: "#ffffff",
  "surface-elevated": "#ffffff",
  "surface-hover": "#e8f2fc",
  "surface-inset": "#d6e6f4",
  fg: "#0a1c3a",
  muted: "#466080",
  border: "#bad6ec",
  primary: "#0e3a70",
  "primary-fg": "#ffffff",
  accent: "#f5c41c",
  "accent-strong": "#e6a808",
  "accent-fg": "#122038",
  success: "#0f7636",
  "success-bg": "#dcfce7",
  error: "#dc2626",
  "error-bg": "#fee2e2",
} as const;

/** Classroom palette, night variant (Buzzer `[data-theme="lifesmart-night"]`). */
export const classroomNightColors = {
  bg: "#060e1c",
  "bg-accent": "#0a1830",
  surface: "#0c1c34",
  "surface-elevated": "#102644",
  "surface-hover": "#163052",
  "surface-inset": "#081428",
  fg: "#ecf4ff",
  muted: "#94b0d0",
  border: "#244870",
  primary: "#489ce8",
  "primary-fg": "#061020",
  accent: "#fbcc24",
  "accent-strong": "#f5b40c",
  "accent-fg": "#121c30",
  success: "#4ade80",
  "success-bg": "#103824",
  error: "#f87171",
  "error-bg": "#58181c",
} as const satisfies Record<keyof typeof classroomColors, string>;

/** Kahoot-style multiple-choice tiles (Buzzer): A red, B blue, C yellow, D green. */
export const choiceColors = {
  a: "#e21b3c",
  "a-fg": "#ffffff",
  b: "#1368ce",
  "b-fg": "#ffffff",
  c: "#d89e00",
  "c-fg": "#122038",
  d: "#26890c",
  "d-fg": "#ffffff",
} as const;

export const fonts = {
  /** Headings (Marketing). Apps must load the font themselves. */
  display: "'Boldonse', Impact, sans-serif",
  /** Body copy (Marketing). */
  sans: "'Hanken Grotesk', system-ui, sans-serif",
  /** UI labels and buttons (Marketing). */
  ui: "'Schibsted Grotesk', 'Hanken Grotesk', system-ui, sans-serif",
  /** Classroom screens and pupil pads (Buzzer, self-hosted via @fontsource/outfit). */
  classroom: "'Outfit', system-ui, sans-serif",
} as const;

export interface TextToken {
  size: string;
  lineHeight?: string;
  letterSpacing?: string;
  fontWeight?: string;
}

/** Fluid type scale (Marketing). */
export const text = {
  hero: {
    size: "clamp(2.75rem, 1.2rem + 5.2vw, 5rem)",
    lineHeight: "1.02",
    letterSpacing: "-0.035em",
    fontWeight: "700",
  },
  display: {
    size: "clamp(1.8rem, 1.2rem + 2.4vw, 3.7rem)",
    lineHeight: "1.15",
    letterSpacing: "-0.02em",
    fontWeight: "700",
  },
  title: {
    size: "clamp(1.25rem, 1rem + 1.2vw, 2rem)",
    lineHeight: "1.15",
    letterSpacing: "-0.02em",
    fontWeight: "700",
  },
  lead: { size: "clamp(1rem, 0.9rem + 0.6vw, 1.333333rem)", lineHeight: "1.4" },
  eyebrow: {
    size: "0.8125rem",
    lineHeight: "1.2",
    letterSpacing: "0.12em",
    fontWeight: "600",
  },
} as const satisfies Record<string, TextToken>;

/** Corner radii (Marketing). */
export const radius = {
  card: "1.375rem",
  panel: "1.75rem",
  pill: "999px",
} as const;

/** Easing curves: Marketing's three plus Buzzer's spring. */
export const ease = {
  "out-soft": "cubic-bezier(0.22, 1, 0.36, 1)",
  /** Same curve Buzzer calls `out-expo`. */
  "out-quick": "cubic-bezier(0.16, 1, 0.3, 1)",
  "in-out-soft": "cubic-bezier(0.65, 0, 0.35, 1)",
  spring: "cubic-bezier(0.34, 1.56, 0.64, 1)",
} as const;

/**
 * Durations: Marketing's fast/base/slow, plus Buzzer's classroom-specific reveal and
 * leaderboard timings. (Buzzer's own fast/base/slow are 150/250/400ms; they stay in
 * Buzzer's Tailwind config until a deliberate visual change aligns them.)
 */
export const duration = {
  fast: "180ms",
  base: "420ms",
  slow: "720ms",
  reveal: "650ms",
  leaderboard: "1800ms",
} as const;

/**
 * Spring physics for Motion / motion-v. CSS should keep using `ease` + `duration`.
 * `soft` is copied from Marketing-Site `src/lib/motion.ts` (`transition.spring`).
 * `snappy` and `gentle` are the suite standard for controls and large panels
 * (design decision, November 2026 - see docs/design/README.md).
 */
export const spring = {
  snappy: { type: "spring", stiffness: 500, damping: 35, mass: 0.8 },
  soft: { type: "spring", stiffness: 260, damping: 30, mass: 0.9 },
  gentle: { type: "spring", stiffness: 180, damping: 24, mass: 1 },
} as const;

export type SpringPreset = (typeof spring)[keyof typeof spring];

/** Shared motion numbers that are not durations or easings. */
export const motion = {
  /** Entrances travel this far or less (Marketing motion rule). */
  enterOffsetPx: 16,
  /** Default stagger between children, in seconds. */
  staggerChildren: 0.07,
  /** Skeleton pulse duration, as CSS time. */
  skeleton: "1.2s",
} as const;

/** Elevation (Marketing, plus Buzzer's classroom card). */
export const shadow = {
  card: "0 1px 2px rgb(9 18 35 / 0.04), 0 8px 24px -12px rgb(9 18 35 / 0.12)",
  lift: "0 2px 4px rgb(9 18 35 / 0.06), 0 24px 48px -20px rgb(9 18 35 / 0.24)",
  panel: "0 18px 40px -24px rgb(9 18 35 / 0.45)",
  offset: "0.5rem 0.5rem 0 0 #06081a",
  header: "0 1px 0 0 #ddd8d0, 0 8px 24px -20px rgb(9 18 35 / 0.5)",
  "classroom-card": "0 12px 36px -18px rgb(14 58 112 / 0.28)",
} as const;

export const tokens = {
  color: {
    brand: brandColors,
    neutral: neutralColors,
    classroom: classroomColors,
    classroomNight: classroomNightColors,
    choice: choiceColors,
  },
  font: fonts,
  text,
  radius,
  ease,
  duration,
  spring,
  motion,
  shadow,
} as const;

export type LifeSmartTokens = typeof tokens;

/** "#0e3a70" -> "14 58 112" (Buzzer's `rgb(var(--x) / <alpha-value>)` format). */
export function rgbChannels(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) {
    throw new Error(`rgbChannels expects a 6-digit hex colour, got ${hex}`);
  }
  const n = parseInt(m[1]!, 16);
  return `${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255}`;
}
