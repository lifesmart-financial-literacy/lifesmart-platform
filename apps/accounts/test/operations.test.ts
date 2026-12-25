import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app";
import { JOBS, jobStatus, runDueJobs, type Job } from "../src/jobs";
import { background, log, withRequestContext } from "../src/observability";
import { hitRateLimit, rateLimitSummary } from "../src/rate-limit";
import { getRetention, purgeExpiredData, setRetention } from "../src/retention";
import { ACCOUNTS, json, makeEnv } from "./helpers";
import { usePgApp } from "./pg";

const pg = usePgApp();
afterEach(() => vi.restoreAllMocks());

const jobContext = () => ({
  env: pg.env,
  sql: pg.sql,
  access: pg.access(),
  fetch: pg.fetch,
  auth: pg.auth(),
});

describe("readiness", () => {
  it("is ready when the database answers and every migration ran", async () => {
    const res = await pg.request("/api/health/ready");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ ok: true });
  });

  it("is not ready when the database is behind this build, and does not say why in public", async () => {
    const [latest] = await pg.sql.query(`DELETE FROM schema_migrations
      WHERE name = (SELECT max(name) FROM schema_migrations) RETURNING *`);
    try {
      const res = await pg.request("/api/health/ready");
      expect(res.status).toBe(503);
      const text = await res.text();
      expect(JSON.parse(text).checks).toContainEqual({ name: "schema", ok: false });
      expect(text).not.toContain(".sql");
    } finally {
      await pg.sql.query(`INSERT INTO schema_migrations (name, checksum) VALUES ($1, $2)`, [
        latest!.name,
        latest!.checksum,
      ]);
    }
  });

  it("is not ready when the database is down, while liveness still answers", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const app = createApp({
      sql: () => ({
        query: () => Promise.reject(new Error("connection refused at 10.0.0.1")),
        transaction: async () => [],
      }),
    });
    const ready = await app.request(`${ACCOUNTS}/api/health/ready`, {}, makeEnv());
    expect(ready.status).toBe(503);
    expect(await ready.text()).not.toContain("10.0.0.1");
    expect((await app.request(`${ACCOUNTS}/api/health`, {}, makeEnv())).status).toBe(200);
  });
});

describe("request ids and logs", () => {
  it("returns a request id, and stores the same one on the audit row", async () => {
    const res = await pg.request(
      "/api/auth/sign-up/email",
      json({ email: "a@example.com", password: "correct horse battery", name: "A" }),
    );
    const id = res.headers.get("x-request-id");
    expect(id).toBeTruthy();
    const [row] = await pg.sql.query(
      `SELECT request_id FROM audit_log WHERE action = 'account.created'`,
    );
    expect(row!.request_id).toBe(id);
  });

  it("uses the Cloudflare ray id, but never an arbitrary header value", async () => {
    const ray = "8f1c2d3e4a5b6c7d-LHR";
    const good = await pg.request("/api/health", { headers: { "cf-ray": ray } });
    expect(good.headers.get("x-request-id")).toBe(ray);
    const bad = await pg.request("/api/health", { headers: { "cf-ray": "x injected" } });
    expect(bad.headers.get("x-request-id")).not.toContain("injected");
  });

  it("logs the route pattern without the query string, and redacts secrets", async () => {
    const spy = vi.spyOn(console, "log").mockImplementation(() => {});
    await pg.request("/invite?token=super-secret-token");
    log("info", "x", { resetToken: "abc", nested: 1 });
    const lines = spy.mock.calls.map((c) => String(c[0]));
    expect(lines.some((l) => l.includes('"route":"/invite"'))).toBe(true);
    expect(lines.join("\n")).not.toContain("super-secret-token");
    expect(lines.join("\n")).not.toContain("abc");
  });

  it("hands background work to waitUntil, and survives its failure", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const waiting: Promise<unknown>[] = [];
    withRequestContext({ requestId: "r1", env: pg.env, waitUntil: (p) => waiting.push(p) }, () =>
      background("mail", Promise.reject(new Error("smtp down"))),
    );
    expect(waiting).toHaveLength(1);
    await Promise.all(waiting);
    expect(String(spy.mock.calls[0]![0])).toContain("smtp down");
  });
});

describe("branded errors", () => {
  it("shows the site's own page for an unknown path, with a reference", async () => {
    const res = await pg.request("/nope", { headers: { accept: "text/html" } });
    expect(res.status).toBe(404);
    const html = await res.text();
    expect(html).toContain("Not found");
    expect(html).toContain(res.headers.get("x-request-id")!);
  });

  it("answers an unknown API path with JSON", async () => {
    const res = await pg.request("/api/nope");
    expect(res.status).toBe(404);
    expect(await res.json()).toEqual({ error: "NOT_FOUND" });
  });

  it("hides the cause of a crash, logs it, and alerts once per minute", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    const alerts: string[] = [];
    const app = createApp({
      auth: () => {
        throw new Error("kaboom detail");
      },
      fetch: (async (_url: string, init: RequestInit) => {
        alerts.push(String(init.body));
        return new Response("ok");
      }) as unknown as typeof fetch,
    });
    const env = makeEnv({ ERROR_WEBHOOK_URL: "https://alerts.example.com/hook" });
    const page = await app.request(`${ACCOUNTS}/security`, {}, env);
    expect(page.status).toBe(500);
    const html = await page.text();
    expect(html).not.toContain("kaboom");
    expect(html).toContain(page.headers.get("x-request-id")!);
    await app.request(`${ACCOUNTS}/security`, {}, env);
    expect(alerts).toHaveLength(1);
    expect(JSON.parse(alerts[0]!)).toMatchObject({ service: "accounts", route: "/security" });
    expect(spy.mock.calls.some((c) => String(c[0]).includes("kaboom detail"))).toBe(true);
  });
});

describe("rate limits", () => {
  it("counts per key and window, and stores no address", async () => {
    const limit = { scope: "t", max: 2, windowSec: 60 };
    const now = Date.UTC(2026, 11, 24, 12, 0, 5);
    expect((await hitRateLimit(pg.sql, limit, "1.2.3.4", now)).ok).toBe(true);
    expect((await hitRateLimit(pg.sql, limit, "1.2.3.4", now)).ok).toBe(true);
    const third = await hitRateLimit(pg.sql, limit, "1.2.3.4", now);
    expect(third).toMatchObject({ ok: false, count: 3, retryAfterSec: 55 });
    expect((await hitRateLimit(pg.sql, limit, "5.6.7.8", now)).ok).toBe(true);
    expect((await hitRateLimit(pg.sql, limit, "1.2.3.4", now + 60_000)).ok).toBe(true);
    const rows = await pg.sql.query(`SELECT * FROM rate_counter`);
    expect(JSON.stringify(rows)).not.toContain("1.2.3.4");
  });

  it("lets people through when the database is unavailable", async () => {
    vi.spyOn(console, "warn").mockImplementation(() => {});
    const broken = { query: () => Promise.reject(new Error("x")), transaction: async () => [] };
    expect((await hitRateLimit(broken, { scope: "t", max: 1, windowSec: 1 }, "k")).ok).toBe(true);
  });

  it("caps invite requests per address and reports what it blocked", async () => {
    const ask = (email: string) =>
      pg.request("/api/invite-request", {
        ...json({ email }),
        headers: {
          "content-type": "application/json",
          origin: ACCOUNTS,
          "cf-connecting-ip": "9.9.9.9",
        },
      });
    for (let i = 0; i < 5; i++) expect((await ask(`p${i}@example.com`)).status).toBe(200);
    const blocked = await ask("p6@example.com");
    expect(blocked.status).toBe(429);
    expect(Number(blocked.headers.get("retry-after"))).toBeGreaterThan(0);
    const summary = await rateLimitSummary(pg.sql);
    expect(summary.find((s) => s.scope === "invite-request:ip")).toMatchObject({
      blocked: 1,
      sources: 1,
    });
  });

  it("stops flooding admins even when every request comes from a new address", async () => {
    await pg.person("boss@lifesmartfinance.com", { roles: ["owner"] });
    pg.mails.length = 0;
    vi.spyOn(console, "warn").mockImplementation(() => {});
    for (let i = 0; i < 24; i++) {
      await pg.request("/api/invite-request", {
        ...json({ email: `q${i}@example.com` }),
        headers: {
          "content-type": "application/json",
          origin: ACCOUNTS,
          "cf-connecting-ip": `10.0.0.${i}`,
        },
      });
    }
    expect(pg.mails).toHaveLength(20);
  });

  it("does not reveal that a reset address hit its limit", async () => {
    await pg.person("r@example.com");
    pg.mails.length = 0;
    const statuses: number[] = [];
    for (let i = 0; i < 7; i++) {
      const res = await pg.request("/api/auth/request-password-reset", {
        ...json({ email: "r@example.com", redirectTo: `${ACCOUNTS}/reset-password` }),
        headers: {
          "content-type": "application/json",
          origin: ACCOUNTS,
          "cf-connecting-ip": `10.1.0.${i}`,
        },
      });
      statuses.push(res.status);
    }
    expect(new Set(statuses)).toEqual(new Set([200]));
    expect(pg.mails.filter((m) => /reset/i.test(m.subject))).toHaveLength(5);
  });
});

describe("scheduled jobs", () => {
  it("run once per interval however often the cron fires", async () => {
    const run = vi.fn(async () => ({ done: 1 }));
    const jobs: Job[] = [{ name: "t", title: "T", everyHours: 6, run }];
    expect(await runDueJobs(jobContext(), { jobs })).toEqual([{ name: "t", outcome: "ok" }]);
    expect(await runDueJobs(jobContext(), { jobs })).toEqual([{ name: "t", outcome: "not-due" }]);
    await pg.sql.query(`UPDATE job_state SET last_ok_at = now() - interval '6 hours'`);
    await runDueJobs(jobContext(), { jobs });
    expect(run).toHaveBeenCalledTimes(2);
  });

  it("do not run twice when two crons overlap", async () => {
    const run = vi.fn(
      () => new Promise<Record<string, unknown>>((r) => setTimeout(() => r({}), 50)),
    );
    const jobs: Job[] = [{ name: "t", title: "T", everyHours: 1, run }];
    await Promise.all([runDueJobs(jobContext(), { jobs }), runDueJobs(jobContext(), { jobs })]);
    expect(run).toHaveBeenCalledTimes(1);
  });

  it("record a failure, keep going, and retry on the next cron", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const bad: Job = {
      name: "bad",
      title: "Bad",
      everyHours: 24,
      run: () => Promise.reject(new Error("no")),
    };
    const good: Job = { name: "good", title: "Good", everyHours: 24, run: async () => ({}) };
    const jobs = [bad, good];
    expect((await runDueJobs(jobContext(), { jobs })).map((r) => r.outcome)).toEqual([
      "failed",
      "ok",
    ]);
    expect((await runDueJobs(jobContext(), { jobs })).map((r) => r.outcome)).toEqual([
      "failed",
      "not-due",
    ]);
    expect((await jobStatus(pg.sql, jobs))[0]).toMatchObject({ lastError: "no", lastOkAt: null });
  });

  it("send an invite reminder without anyone opening admin", async () => {
    const admin = await pg.person("boss@lifesmartfinance.com", { roles: ["owner"] });
    await pg.access().createInvite({
      email: "new@example.com",
      name: "New",
      invitedBy: admin.id,
      tokenHash: "h",
      expiresAt: new Date(Date.now() + 2 * 86_400_000),
    });
    await pg.sql.query(`UPDATE invite SET created_at = now() - interval '5 days'`);
    pg.mails.length = 0;
    const results = await runDueJobs(jobContext());
    expect(results.map((r) => r.outcome)).toEqual(JOBS.map(() => "ok"));
    // The other one is the first access review, to the owner.
    expect(pg.mails.map((m) => m.to).sort()).toEqual([
      "boss@lifesmartfinance.com",
      "new@example.com",
    ]);
    expect(pg.mails.find((m) => m.to === "new@example.com")!.subject).toMatch(/^Reminder/);
  });
});

describe("data retention", () => {
  it("removes what expired, keeps what is live, and keeps analytics until told otherwise", async () => {
    const p = await pg.person("a@example.com");
    await pg.sql.query(
      `INSERT INTO session (id, token, user_id, expires_at) VALUES
         ('old', 'old', $1, now() - interval '31 days'),
         ('recent', 'recent', $1, now() - interval '5 days')`,
      [p.id],
    );
    await pg.sql.query(`INSERT INTO verification (id, identifier, value, expires_at) VALUES
      ('v-old', 'x', 'x', now() - interval '8 days'), ('v-new', 'x', 'x', now())`);
    await pg.sql.query(`DELETE FROM analytics_event`);
    await pg.sql.query(`INSERT INTO analytics_event (id, name, created_at)
      VALUES ('e-old', 'login', now() - interval '400 days'), ('e-new', 'login', now())`);

    const first = await purgeExpiredData(pg.sql);
    expect(first).toMatchObject({ session: 1, verification: 1 });
    expect(first).not.toHaveProperty("analytics_event");
    expect((await p.get("/api/session")).status).toBe(200);

    await setRetention(pg.sql, { analyticsDays: 365 }, p.id);
    expect(await purgeExpiredData(pg.sql)).toMatchObject({ analytics_event: 1 });
  });

  it("can be changed by an admin, with an audit row, within limits", async () => {
    const admin = await pg.person("boss@lifesmartfinance.com", { roles: ["owner"] });
    expect((await admin.post("/api/admin/system/retention", { tokenDays: 0 })).status).toBe(400);
    expect((await admin.post("/api/admin/system/retention", { tokenDays: 14 })).status).toBe(200);
    expect(await getRetention(pg.sql)).toMatchObject({ tokenDays: 14, sessionDays: 30 });
    const [row] = await pg.sql.query(
      `SELECT 1 FROM audit_log WHERE action = 'data.retention_updated'`,
    );
    expect(row).toBeTruthy();
  });

  it("system details need staff permission", async () => {
    const admin = await pg.person("boss@lifesmartfinance.com", { roles: ["owner"] });
    const outsider = await pg.person("x@example.com");
    expect((await outsider.get("/api/admin/system")).status).toBe(403);
    const body = (await (await admin.get("/api/admin/system")).json()) as {
      health: { ok: boolean };
      jobs: unknown[];
    };
    expect(body.health.ok).toBe(true);
    expect(body.jobs).toHaveLength(JOBS.length);
  });
});
