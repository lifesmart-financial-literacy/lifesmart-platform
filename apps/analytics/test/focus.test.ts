import { describe, expect, it } from "vitest";

import { APPS } from "../worker/config";
import { appFocus } from "../worker/data";
import type { Env } from "../worker/env";

const env = {
  DEMO_MODE: "on",
  APP_URL: "http://127.0.0.1:8787",
  APP_ENV: "development",
  LIFESMART_SSO_ISSUER: "https://example.com",
} as Env;

describe("appFocus", () => {
  it("scales demo events to the page instead of repeating the whole app", async () => {
    const quiz = APPS.find((app) => app.id === "quiz")!;
    const deps = { env, apps: APPS, now: new Date("2026-12-05T12:00:00Z") };
    const quizPage = await appFocus(quiz, 28, "page", "/quiz", deps);
    const results = await appFocus(quiz, 28, "page", "/results", deps);
    expect(quizPage.total).toBeGreaterThan(0);
    expect(results.total).toBeGreaterThan(0);
    expect(quizPage.total).not.toBe(results.total);
    expect(quizPage.related[0]?.count).not.toBe(results.related[0]?.count);
    expect(quizPage.related.some((row) => row.name === "page_view")).toBe(false);
  });
});
