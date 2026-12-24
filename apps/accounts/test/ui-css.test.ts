import { describe, expect, it } from "vitest";
import { CSS } from "../src/ui-css";

function rule(selector: string): string {
  const needle = `${selector}{`;
  const idx = CSS.indexOf(needle);
  expect(idx, `missing selector ${selector}`).toBeGreaterThan(-1);
  const start = idx + needle.length - 1;
  const end = CSS.indexOf("}", start);
  return CSS.slice(start + 1, end);
}

describe("accounts CSS tap targets and type floor (ENG-21)", () => {
  it("uses rem tap and dock tokens so Large text still fits", () => {
    expect(CSS).toContain("--tap:2.75rem");
    expect(CSS).toContain("--dock:3.5rem");
    expect(CSS).toContain("--bar:2.75rem");
    expect(rule(".dock")).toContain("min-height:calc(var(--dock) + var(--safe-bottom))");
    expect(CSS).not.toMatch(/\.dock\{[^}]*\bheight:\s*56px/);
  });

  it("keeps 14px-equivalent type on admin lists and 16px on auth and account pages", () => {
    expect(CSS).toContain("--text:.875rem");
    expect(rule("body.auth")).toContain("--text:1rem");
    expect(CSS).toMatch(/body\.account\{--text:1rem\}/);
  });

  it("sizes controls to at least 44px (48px for primary)", () => {
    expect(rule(".btn")).toContain("min-height:var(--tap)");
    expect(rule(".btn-primary")).toContain("min-height:3rem");
    expect(rule(".btn-small")).toContain("min-height:var(--tap)");
    expect(rule(".chip")).toContain("min-height:var(--tap)");
    expect(rule(".icon-btn")).toContain("min-width:var(--tap)");
    expect(rule(".icon-btn")).toContain("min-height:var(--tap)");
    expect(rule(".reveal")).toContain("min-height:var(--tap)");
    expect(rule(".reveal")).toContain("min-width:var(--tap)");
    expect(rule("footer a")).toContain("min-height:var(--tap)");
    expect(rule(".dock a,.dock button")).toContain("min-height:var(--tap)");
    expect(rule(".check input[type=checkbox]")).toContain("min-height:var(--tap)");
    expect(rule(".check input[type=checkbox]")).toContain("min-width:var(--tap)");
    expect(rule(".role-checks label,.role-chip")).toContain("min-height:var(--tap)");
  });

  it("gives inline sentence links a 24px WCAG 2.5.8 target", () => {
    const inline = rule(".switch a,.check label a,.hint a");
    expect(inline).toContain("min-height:24px");
  });

  it("keeps a 12px floor and 14px for copy that carries meaning", () => {
    expect(rule(".wordmark span")).toContain("font-size:.875rem");
    expect(rule(".hint")).toContain("font-size:.875rem");
    expect(rule(".tabs")).toContain("font-size:.875rem");
    expect(rule("th")).toContain("font-size:.875rem");
    expect(rule(".stat-card .stat-label")).toContain("font-size:.875rem");
    expect(CSS).toContain(
      ".log-time{flex:0 0 auto;margin-left:auto;color:var(--muted);font-size:.875rem",
    );
    expect(rule(".dock a,.dock button")).toMatch(/font:700 \.875rem/);
    expect(rule(".badge")).toMatch(/font:600 \.75rem/);
    expect(CSS).not.toMatch(/font-size:\.(6[0-9]|7[0-4])rem/);
  });

  it("keeps Allow and Cancel at least 12px apart", () => {
    expect(rule(".consent-actions")).toContain("gap:12px");
  });

  it("spaces adjacent footer and chip targets", () => {
    expect(rule("footer")).toContain("gap:8px");
    expect(CSS).toContain(".chips{display:flex;gap:8px;");
    expect(rule(".role-checks,.role-chips")).toContain("gap:8px");
  });
});

describe("mobile dock chrome (ENG-24)", () => {
  it("does not reserve footer space for a floating invite button", () => {
    expect(CSS).not.toContain("padding-right:calc(64px");
    expect(CSS).toContain(
      "@media (orientation:landscape) and (max-width:959px) and (max-height:500px)",
    );
    expect(CSS).toContain(".fab{display:none !important}");
  });
});
