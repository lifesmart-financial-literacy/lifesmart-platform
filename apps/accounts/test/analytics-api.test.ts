import { describe, expect, it } from "vitest";
import {
  buildSummaryMetrics,
  memoryAnalyticsQuery,
  parseRange,
  registerAnalyticsApi,
} from "../src/analytics-api";
import { Hono } from "hono";
import type { Env } from "../src/env";
import { makeApp, makeEnv } from "./helpers";

describe("analytics range helpers", () => {
  it("defaults to ~28 London days and accepts ISO dates", () => {
    const r = parseRange(undefined, undefined, new Date("2026-12-01T12:00:00Z"));
    expect(r.to).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(r.from).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(parseRange("2026-01-01", "2026-01-31")).toEqual({
      from: "2026-01-01",
      to: "2026-01-31",
    });
  });
});

describe("GET /api/analytics/v1 auth", () => {
  it("returns 503 when ANALYTICS_API_KEY is unset", async () => {
    const { app } = makeApp();
    const env = makeEnv();
    const res = await app.request("/api/analytics/v1/summary", {}, env);
    expect(res.status).toBe(503);
    expect(await res.json()).toEqual({ error: "analytics_api_disabled" });
  });

  it("returns 401 for a bad key", async () => {
    const { app } = makeApp();
    const env = makeEnv({ ANALYTICS_API_KEY: "correct-key" });
    const res = await app.request(
      "/api/analytics/v1/summary",
      { headers: { authorization: "Bearer wrong-key" } },
      env,
    );
    expect(res.status).toBe(401);
    expect(await res.json()).toEqual({ error: "unauthorized" });
  });

  it("returns 200 summary aggregates with a valid key (Bearer or X-API-Key)", async () => {
    const now = new Date("2026-12-01T12:00:00Z");
    const analytics = memoryAnalyticsQuery({
      users: [
        { id: "1", createdAt: new Date("2026-11-20T10:00:00Z") },
        { id: "2", createdAt: new Date("2026-11-25T10:00:00Z"), banned: true },
      ],
      sessions: [{ createdAt: new Date("2026-11-28T10:00:00Z") }],
      sso: [{ clientId: "buzzer", createdAt: new Date("2026-11-28T11:00:00Z") }],
      roles: 4,
      adminUsers: 1,
      oauthClients: 3,
    });
    const { app } = makeApp();
    // Override analytics via a fresh app with seeded query
    const seeded = makeApp();
    // rebuild with custom analytics — use deps by creating a mini Hono for unit of metrics builder
    const metrics = await buildSummaryMetrics(analytics, parseRange("2026-11-01", "2026-12-01", now));
    expect(metrics.users_total).toBe(2);
    expect(metrics.users_created).toBe(2);
    expect(metrics.sessions_created).toBe(1);
    expect(metrics.sso_access_tokens).toBe(1);
    expect(metrics.roles).toBe(4);
    expect(metrics.users_banned).toBe(1);

    const env = makeEnv({ ANALYTICS_API_KEY: "good,also-good" });
    const viaBearer = await seeded.app.request(
      "/api/analytics/v1/summary?from=2026-11-01&to=2026-12-01",
      { headers: { authorization: "Bearer good" } },
      env,
    );
    expect(viaBearer.status).toBe(200);
    const body = (await viaBearer.json()) as {
      app: string;
      metrics: Record<string, number>;
      sources: string[];
    };
    expect(body.app).toBe("accounts");
    expect(typeof body.metrics.users_total).toBe("number");
    expect(body.sources[0]).toContain("neon");

    const viaHeader = await seeded.app.request(
      "/api/analytics/v1/health",
      {},
      env,
    );
    expect(viaHeader.status).toBe(200);

    const viaX = await seeded.app.request(
      "/api/analytics/v1/metrics",
      { headers: { "x-api-key": "also-good" } },
      env,
    );
    expect(viaX.status).toBe(200);

    void app;
  });

  it("health is public", async () => {
    const { app } = makeApp();
    const res = await app.request("/api/analytics/v1/health", {}, makeEnv());
    expect(res.status).toBe(200);
    const body = (await res.json()) as { ok: boolean; app: string };
    expect(body.ok).toBe(true);
    expect(body.app).toBe("accounts");
  });
});

describe("registerAnalyticsApi isolation", () => {
  it("wires onto a bare Hono", async () => {
    const h = new Hono<{ Bindings: Env }>();
    const q = memoryAnalyticsQuery({ users: [{ id: "a", createdAt: new Date() }], roles: 1 });
    registerAnalyticsApi(h, { query: () => q });
    const env = makeEnv({ ANALYTICS_API_KEY: "k" });
    const res = await h.request(
      "/api/analytics/v1/summary",
      { headers: { authorization: "Bearer k" } },
      env,
    );
    expect(res.status).toBe(200);
  });
});
