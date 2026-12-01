import { describe, expect, it } from "vitest";

import { devBypass, safeNext, sessionFromClaims } from "../worker/auth";
import type { Env } from "../worker/env";

describe("devBypass", () => {
  const base = { AUTH_MODE: "dev", APP_ENV: "development" } as Env;
  it("allows wrangler custom-domain hosts when APP_ENV is development", () => {
    expect(devBypass(base, new URL("https://analytics.lifesmartfinance.com/"))).toBe(true);
    expect(devBypass(base, new URL("http://localhost:8787/"))).toBe(true);
    expect(
      devBypass(
        { ...base, APP_ENV: "production" } as Env,
        new URL("https://analytics.lifesmartfinance.com/"),
      ),
    ).toBe(false);
    expect(
      devBypass({ ...base, AUTH_MODE: "prod" } as Env, new URL("http://localhost:8787/")),
    ).toBe(false);
  });
});

describe("sessionFromClaims", () => {
  it("requires a verified email and the analytics permission", () => {
    expect(
      sessionFromClaims({
        sub: "u1",
        email: "lead@lifesmartfinance.com",
        email_verified: true,
        name: "Lead",
        permissions: ["analytics.view"],
      }),
    ).toEqual({
      sub: "u1",
      email: "lead@lifesmartfinance.com",
      name: "Lead",
      permissions: ["analytics.view"],
      allowed: true,
    });

    expect(
      sessionFromClaims({
        sub: "u1",
        email: "staff@lifesmartfinance.com",
        email_verified: true,
        permissions: ["accounts.users.read"],
      })?.allowed,
    ).toBe(false);

    expect(
      sessionFromClaims({
        sub: "u1",
        email: "owner@lifesmartfinance.com",
        email_verified: true,
        permissions: ["*"],
      })?.allowed,
    ).toBe(true);

    expect(
      sessionFromClaims({
        sub: "u1",
        email: "lead@lifesmartfinance.com",
        email_verified: false,
        permissions: ["analytics.view"],
      }),
    ).toBeNull();
  });
});

describe("safeNext", () => {
  it("only allows same-origin relative paths outside /api", () => {
    expect(safeNext("/apps/budget")).toBe("/apps/budget");
    expect(safeNext("//evil.example")).toBe("/");
    expect(safeNext("/api/me")).toBe("/");
    expect(safeNext("https://evil.example")).toBe("/");
    expect(safeNext(null)).toBe("/");
  });
});
