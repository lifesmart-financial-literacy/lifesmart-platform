import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { compile } from "tailwindcss";
import { describe, expect, it } from "vitest";
import {
  brandColors,
  choiceColors,
  classroomColors,
  classroomNightColors,
  lifesmartTailwind3Preset,
  neutralColors,
  rgbChannels,
  tailwindThemeCss,
  tokens,
  tokensCss,
} from "./index.js";

const require = createRequire(import.meta.url);

/** WCAG 2.x relative luminance contrast ratio. */
function contrast(a: string, b: string): number {
  const lum = (hex: string) => {
    const [r, g, bl] = rgbChannels(hex)
      .split(" ")
      .map((c) => {
        const s = Number(c) / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      }) as [number, number, number];
    return 0.2126 * r + 0.7152 * g + 0.0722 * bl;
  };
  const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

describe("rgbChannels", () => {
  it("converts hex to space-separated channels", () => {
    expect(rgbChannels("#0e3a70")).toBe("14 58 112");
    expect(rgbChannels("ffffff")).toBe("255 255 255");
  });
  it("rejects anything that is not 6-digit hex", () => {
    expect(() => rgbChannels("#fff")).toThrow();
    expect(() => rgbChannels("rgb(0 0 0)")).toThrow();
  });
});

describe("source fidelity", () => {
  // Channel values copied from Buzzer apps/web/src/index.css [data-theme="lifesmart"].
  const buzzerLifesmart: Record<string, string> = {
    bg: "244 248 252",
    "bg-accent": "226 238 248",
    surface: "255 255 255",
    "surface-elevated": "255 255 255",
    "surface-hover": "232 242 252",
    "surface-inset": "214 230 244",
    fg: "10 28 58",
    muted: "70 96 128",
    border: "186 214 236",
    primary: "14 58 112",
    "primary-fg": "255 255 255",
    accent: "245 196 28",
    "accent-strong": "230 168 8",
    "accent-fg": "18 32 56",
    success: "15 118 54",
    "success-bg": "220 252 231",
    error: "220 38 38",
    "error-bg": "254 226 226",
  };
  // ... and [data-theme="lifesmart-night"].
  const buzzerNight: Record<string, string> = {
    bg: "6 14 28",
    "bg-accent": "10 24 48",
    surface: "12 28 52",
    "surface-elevated": "16 38 68",
    "surface-hover": "22 48 82",
    "surface-inset": "8 20 40",
    fg: "236 244 255",
    muted: "148 176 208",
    border: "36 72 112",
    primary: "72 156 232",
    "primary-fg": "6 16 32",
    accent: "251 204 36",
    "accent-strong": "245 180 12",
    "accent-fg": "18 28 48",
    success: "74 222 128",
    "success-bg": "16 56 36",
    error: "248 113 113",
    "error-bg": "88 24 28",
  };
  const buzzerChoices: Record<string, string> = {
    a: "226 27 60",
    "a-fg": "255 255 255",
    b: "19 104 206",
    "b-fg": "255 255 255",
    c: "216 158 0",
    "c-fg": "18 32 56",
    d: "38 137 12",
    "d-fg": "255 255 255",
  };

  it("classroom palette matches Buzzer's lifesmart theme exactly", () => {
    const ours = Object.fromEntries(
      Object.entries(classroomColors).map(([k, v]) => [k, rgbChannels(v)]),
    );
    expect(ours).toEqual(buzzerLifesmart);
  });

  it("night palette matches Buzzer's lifesmart-night theme exactly", () => {
    const ours = Object.fromEntries(
      Object.entries(classroomNightColors).map(([k, v]) => [k, rgbChannels(v)]),
    );
    expect(ours).toEqual(buzzerNight);
  });

  it("choice tiles match Buzzer", () => {
    const ours = Object.fromEntries(
      Object.entries(choiceColors).map(([k, v]) => [k, rgbChannels(v)]),
    );
    expect(ours).toEqual(buzzerChoices);
  });

  it("brand core matches Marketing-Site globals.css", () => {
    expect(brandColors).toMatchObject({
      ink: "#06081a",
      navy: "#161b45",
      teal: "#14616e",
      green: "#1fcb6a",
      rust: "#ff5a36",
      violet: "#7c5cff",
      cyan: "#19d3c5",
      blue: "#4a7ff7",
      gold: "#ffc83d",
    });
    expect(neutralColors).toMatchObject({ paper: "#ffffff", line: "#ddd8d0", muted: "#4f5368" });
    expect(tokens.radius).toEqual({ card: "1.375rem", panel: "1.75rem", pill: "999px" });
    expect(tokens.duration).toMatchObject({ fast: "180ms", base: "420ms", slow: "720ms" });
  });

  it("every colour is a 6-digit hex", () => {
    const all = [
      ...Object.values(brandColors),
      ...Object.values(neutralColors),
      ...Object.values(classroomColors),
      ...Object.values(classroomNightColors),
      ...Object.values(choiceColors),
    ];
    for (const c of all) expect(c).toMatch(/^#[0-9a-f]{6}$/);
  });
});

describe("accessibility (WCAG contrast)", () => {
  it.each([
    ["ink on paper", brandColors.ink, neutralColors.paper, 4.5],
    ["paper on ink", neutralColors.paper, brandColors.ink, 4.5],
    ["ink on green (primary pill)", brandColors.ink, brandColors.green, 4.5],
    ["muted on paper", neutralColors.muted, neutralColors.paper, 4.5],
    ["muted-dark on ink", neutralColors["muted-dark"], brandColors.ink, 4.5],
    ["classroom fg on bg", classroomColors.fg, classroomColors.bg, 4.5],
    [
      "classroom primary-fg on primary",
      classroomColors["primary-fg"],
      classroomColors.primary,
      4.5,
    ],
    ["classroom accent-fg on accent", classroomColors["accent-fg"], classroomColors.accent, 4.5],
    ["night fg on bg", classroomNightColors.fg, classroomNightColors.bg, 4.5],
    // Choice tiles carry large, bold text: WCAG large-text threshold.
    ["choice A", choiceColors["a-fg"], choiceColors.a, 3],
    ["choice B", choiceColors["b-fg"], choiceColors.b, 3],
    ["choice C", choiceColors["c-fg"], choiceColors.c, 3],
    ["choice D", choiceColors["d-fg"], choiceColors.d, 3],
  ])("%s", (_name, fg, bg, min) => {
    expect(contrast(fg, bg)).toBeGreaterThanOrEqual(min);
  });
});

describe("tokensCss", () => {
  const css = tokensCss();

  it("namespaces every variable with --ls-", () => {
    const names = [...css.matchAll(/^\s*(--[\w-]+):/gm)].map((m) => m[1]!);
    expect(names.length).toBeGreaterThan(80);
    for (const n of names) expect(n.startsWith("--ls-")).toBe(true);
  });

  it("includes brand colours, rgb channel variants and the night theme", () => {
    expect(css).toContain("--ls-color-ink: #06081a;");
    expect(css).toContain("--ls-classroom-primary-rgb: 14 58 112;");
    expect(css).toContain("--ls-choice-a-rgb: 226 27 60;");
    expect(css).toContain('[data-ls-theme="classroom-night"]');
    expect(css).toContain("--ls-classroom-primary: #489ce8;");
  });

  it("zeroes durations for reduced motion", () => {
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*--ls-duration-base: 0ms;/);
  });

  it("has balanced braces", () => {
    expect(css.split("{").length).toBe(css.split("}").length);
  });
});

describe("Tailwind v4 preset (theme.css)", () => {
  it("compiles with Tailwind v4 and produces the expected utilities", async () => {
    const twDir = dirname(require.resolve("tailwindcss/package.json"));
    const input = `@import "tailwindcss/theme.css" layer(theme);\n@import "tailwindcss/utilities.css" layer(utilities);\n${tailwindThemeCss()}`;
    const compiler = await compile(input, {
      base: twDir,
      loadStylesheet: async (id: string, base: string) => {
        const file = id.startsWith("tailwindcss/")
          ? join(twDir, id.slice("tailwindcss/".length))
          : join(base, id);
        return { path: file, base: dirname(file), content: readFileSync(file, "utf8") };
      },
    });
    const out = compiler.build([
      "bg-ink",
      "text-green",
      "border-line",
      "bg-classroom-primary",
      "text-choice-a-fg",
      "rounded-card",
      "rounded-pill",
      "font-display",
      "text-hero",
      "ease-out-soft",
      "shadow-lift",
    ]);
    expect(out).toContain(".bg-ink");
    expect(out).toContain("--color-ink: #06081a");
    expect(out).toContain(".bg-classroom-primary");
    expect(out).toContain(".text-choice-a-fg");
    expect(out).toContain(".rounded-card");
    expect(out).toContain(".font-display");
    expect(out).toContain(".text-hero");
    expect(out).toContain(".ease-out-soft");
    expect(out).toContain(".shadow-lift");
  });
});

describe("Tailwind v3 preset", () => {
  it("only extends the theme and namespaces classroom colours", () => {
    const ext = lifesmartTailwind3Preset.theme.extend;
    expect(Object.keys(lifesmartTailwind3Preset.theme)).toEqual(["extend"]);
    expect(ext.colors.ink).toBe("#06081a");
    expect(ext.colors["ls-green"]).toBe("#1fcb6a");
    expect(ext.colors["ls-green-600"]).toBe("#27df79");
    expect(ext.colors["classroom-primary"]).toBe("#0e3a70");
    expect(ext.colors).not.toHaveProperty("primary");
    expect(ext.fontFamily.classroom).toEqual(["Outfit", "system-ui", "sans-serif"]);
    expect(ext.fontSize.hero?.[0]).toBe("clamp(2.75rem, 1.2rem + 5.2vw, 5rem)");
    expect(ext.transitionDuration).toEqual({ reveal: "650ms", leaderboard: "1800ms" });
  });

  it("never replaces a Tailwind default palette (blue, green, teal, violet, cyan, pink)", () => {
    const colors = lifesmartTailwind3Preset.theme.extend.colors;
    for (const family of ["blue", "green", "teal", "violet", "cyan", "pink"]) {
      expect(Object.keys(colors).filter((k) => k === family || k.startsWith(`${family}-`))).toEqual(
        [],
      );
      expect(colors).toHaveProperty(`ls-${family}`);
    }
  });

  it("does not override Tailwind's default sans stack", () => {
    expect(lifesmartTailwind3Preset.theme.extend.fontFamily).not.toHaveProperty("sans");
  });
});

describe("motion tokens", () => {
  it("exposes Marketing and suite spring presets", () => {
    expect(tokens.spring.soft).toEqual({ type: "spring", stiffness: 260, damping: 30, mass: 0.9 });
    expect(tokens.spring.snappy.stiffness).toBe(500);
    expect(tokens.spring.gentle.stiffness).toBe(180);
    expect(tokens.motion.enterOffsetPx).toBe(16);
    expect(tokens.motion.staggerChildren).toBe(0.07);
  });

  it("emits spring and motion CSS variables, and zeroes durations for reduced motion", () => {
    const css = tokensCss();
    expect(css).toContain("--ls-spring-soft-stiffness: 260;");
    expect(css).toContain("--ls-motion-enter-offset: 16px;");
    expect(css).toMatch(/prefers-reduced-motion: reduce[\s\S]*--ls-duration-base: 0ms;/);
  });
});

describe("motion.css utilities", () => {
  it("ships page-enter, interactive, card and skeleton classes that honour reduced motion", async () => {
    const { motionCss } = await import("./motion-css.js");
    const css = motionCss();
    for (const cls of [
      ".ls-page-enter",
      ".ls-interactive",
      ".ls-card-interactive",
      ".ls-skeleton",
      ".ls-fade-in",
    ]) {
      expect(css).toContain(cls);
    }
    expect(css).toContain("translateY(16px)");
    expect(css).toContain("prefers-reduced-motion: reduce");
    expect(css).toContain("transform");
    expect(css).not.toMatch(/\.ls-page-enter[^{]*\{[^}]*width\s*:/);
  });
});
