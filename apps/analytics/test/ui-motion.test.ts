import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

function css() {
  return ["src/index.css", "src/vendor/lifesmart-motion.css"]
    .map((file) => readFileSync(file, "utf8"))
    .join("\n");
}

describe("analytics UI motion", () => {
  it("only animates compositor properties in keyframes", () => {
    const steps = [...css().matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n\}/g)].map((x) => x[1]!);
    expect(steps.length).toBeGreaterThan(0);
    for (const body of steps) {
      expect(body).not.toMatch(/filter:|clip-path:|width:|height:|top:|left:|background-position:/);
    }
  });

  it("tells the browser to stop moving when reduced motion is on", () => {
    const sheet = readFileSync("src/index.css", "utf8");
    expect(sheet).toContain("@media (prefers-reduced-motion: reduce)");
    expect(sheet).toContain("::view-transition-old(ls-main)");
    expect(sheet).toContain("view-transition-name: ls-main");
  });

  it("uses the vendored LifeSmart tokens instead of one-off values", () => {
    const sheet = readFileSync("src/index.css", "utf8");
    expect(sheet).toContain('@import "./vendor/lifesmart-tokens.css"');
    expect(sheet).toContain('@import "./vendor/lifesmart-motion.css"');
  });
});
