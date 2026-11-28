import { describe, expect, it } from "vitest";
import { betterAuthTrustedOrigins, isTrustedOrigin, safeRedirect } from "../src/origins";
import { makeEnv } from "./helpers";

const env = makeEnv();

describe("isTrustedOrigin", () => {
  it.each([
    "https://home.lifesmartfinance.com",
    "https://lifesmartfinance.com",
    "https://staging-home.lifesmartfinance.com",
    "https://accounts.lifesmartfinance.com",
    "http://localhost:3000",
  ])("trusts %s", (o) => expect(isTrustedOrigin(env, o)).toBe(true));

  it.each([
    null,
    "",
    "null",
    "http://home.lifesmartfinance.com",
    "https://evil-lifesmartfinance.com",
    "https://lifesmartfinance.com.evil.com",
    "https://home.lifesmartfinance.com:8443",
    "https://lifesmart.live",
    "http://localhost:5173",
    "https://home.lifesmartfinance.com/path",
  ])("rejects %s", (o) => expect(isTrustedOrigin(env, o)).toBe(false));
});

describe("safeRedirect", () => {
  const fb = "https://accounts.lifesmartfinance.com/";
  it("keeps trusted absolute URLs", () => {
    expect(safeRedirect(env, "https://home.lifesmartfinance.com/profile?x=1", fb)).toBe(
      "https://home.lifesmartfinance.com/profile?x=1",
    );
  });
  it("resolves relative paths on the accounts origin", () => {
    expect(safeRedirect(env, "/sign-in", fb)).toBe("https://accounts.lifesmartfinance.com/sign-in");
  });
  it.each([
    "//evil.com",
    "/\\evil.com",
    "https://evil.com",
    "javascript:alert(1)",
    "ftp://home.lifesmartfinance.com",
  ])("falls back for %s", (t) => expect(safeRedirect(env, t, fb)).toBe(fb));
});

it("gives Better Auth a wildcard for the cookie domain", () => {
  expect(betterAuthTrustedOrigins(env)).toEqual(
    expect.arrayContaining(["https://*.lifesmartfinance.com", "http://localhost:3000"]),
  );
});
