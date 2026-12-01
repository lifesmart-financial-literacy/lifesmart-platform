import { describe, expect, it } from "vitest";
import {
  appApiSecretName,
  fetchAppApis,
  keyRegistryId,
  readAppApiKey,
} from "../worker/app-apis";
import { APPS } from "../worker/config";
import type { Env } from "../worker/env";

function env(partial: Partial<Env> = {}): Env {
  return {
    ASSETS: {} as Fetcher,
    APP_URL: "https://analytics.lifesmartfinance.com",
    APP_ENV: "test",
    LIFESMART_SSO_ISSUER: "https://accounts.lifesmartfinance.com/api/auth",
    ...partial,
  };
}

describe("app API key bindings", () => {
  it("maps dashboard ids to registry secret names", () => {
    expect(appApiSecretName("accounts")).toBe("ANALYTICS_APP_KEY_ACCOUNTS");
    expect(appApiSecretName("fq")).toBe("ANALYTICS_APP_KEY_FQ");
    const quiz = APPS.find((a) => a.id === "quiz")!;
    expect(keyRegistryId(quiz)).toBe("fq");
    const buzzer = APPS.find((a) => a.id === "buzzer")!;
    expect(keyRegistryId(buzzer)).toBe("live");
  });

  it("reads per-binding and JSON map keys without exposing values in errors", () => {
    const e = env({
      ANALYTICS_APP_KEY_ACCOUNTS: "secret-a",
      ANALYTICS_APP_KEYS_JSON: JSON.stringify({ fq: "secret-f" }),
    });
    expect(readAppApiKey(e, { id: "accounts" })).toBe("secret-a");
    expect(readAppApiKey(e, { id: "quiz", keyAppId: "fq" })).toBe("secret-f");
    expect(readAppApiKey(e, { id: "budget" })).toBeUndefined();
  });
});

describe("fetchAppApis", () => {
  it("reports missing_key when no secrets and stays off", async () => {
    const result = await fetchAppApis(env(), APPS.slice(0, 2), 28);
    expect(result.state).toBe("off");
    expect(result.apps.every((a) => a.status === "missing_key")).toBe(true);
  });

  it("treats failures gracefully and keeps ok apps", async () => {
    const e = env({
      ANALYTICS_APP_KEY_ACCOUNTS: "good",
      ANALYTICS_APP_KEY_MARKETING: "bad",
    });
    const apps = APPS.filter((a) => a.id === "accounts" || a.id === "marketing");
    const fetchImpl: typeof fetch = async (input) => {
      const url = String(input);
      if (url.includes("accounts")) {
        return new Response(
          JSON.stringify({
            app: "accounts",
            metrics: { users_total: 12 },
            range: { from: "2026-11-01", to: "2026-12-01" },
          }),
          { status: 200 },
        );
      }
      return new Response(JSON.stringify({ error: "unauthorized" }), { status: 401 });
    };
    const result = await fetchAppApis(e, apps, 28, { fetchImpl });
    expect(result.state).toBe("live");
    const accounts = result.apps.find((a) => a.app === "accounts")!;
    const marketing = result.apps.find((a) => a.app === "marketing")!;
    expect(accounts.status).toBe("ok");
    expect(accounts.metrics?.users_total).toBe(12);
    expect(marketing.status).toBe("error");
  });
});
