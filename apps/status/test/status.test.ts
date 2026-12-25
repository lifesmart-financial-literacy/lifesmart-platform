import type { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, expect, it } from "vitest";
import type { Settings } from "../src/app";
import { handle, round } from "../src/app";
import type { Status } from "../src/monitor";
import { DAYS_SHOWN, MonitorStore, STALE_AFTER, lasted } from "../src/monitor";
import { percent } from "../src/page";

const sqlite = process.getBuiltinModule("node:sqlite");
const BASE = "https://accounts.test";
const MINUTE = 60_000;
const START = Date.UTC(2027, 0, 11, 9, 0);

let now: number;
let store: MonitorStore;
let broken: Record<string, () => Response | Promise<Response>>;
let sent: { url: string; body: { subject?: string; text: string; to?: string[] }; key?: string }[];
let telling: number;
let beats: number;

const env: Settings = {
  ACCOUNTS_URL: BASE,
  STATUS_URL: "https://status.test",
  RESEND_API_KEY: "key",
  EMAIL_FROM: "Status <status@lifesmart.test>",
  ALERT_EMAILS: "a@lifesmart.test, b@lifesmart.test",
  ALERT_WEBHOOK_URL: "https://chat.test/hook",
  HEARTBEAT_URL: "https://beat.test/1",
  NOTICE_KEY: "n".repeat(32),
};

const healthy: Record<string, () => Response> = {
  "/sign-in": () => new Response("<form></form>"),
  "/api/health/ready": () => Response.json({ ok: true, checks: [] }),
  "/api/auth/get-session": () => Response.json(null),
  "/api/auth/.well-known/openid-configuration": () =>
    Response.json({ issuer: `${BASE}/api/auth`, jwks_uri: `${BASE}/api/auth/jwks` }),
  "/api/auth/jwks": () => Response.json({ keys: [{ kid: "1" }] }),
};

const world = async (url: string, init?: RequestInit) => {
  if (url === env.HEARTBEAT_URL) {
    beats++;
    return new Response("ok");
  }
  if (!url.startsWith(BASE)) {
    const headers = new Headers(init?.headers);
    sent.push({
      url,
      body: JSON.parse(String(init?.body)),
      key: headers.get("idempotency-key") ?? undefined,
    });
    return new Response("{}", { status: telling });
  }
  const path = url.slice(BASE.length);
  return (broken[path] ?? healthy[path]!)();
};

const db = (file: DatabaseSync) => ({
  exec: (query: string, ...params: (string | number | null)[]) => {
    const rows = file.prepare(query).all(...params);
    return { toArray: () => rows as Record<string, unknown>[] };
  },
});

async function minutes(n: number, settings = env) {
  for (let i = 0; i < n; i++) {
    await round(store, settings, world, () => now);
    now += MINUTE;
  }
}
const down =
  (status = 503) =>
  () =>
    new Response("no", { status });
const service = (id: string) => store.status(now - MINUTE).services.find((s) => s.id === id)!;
const subjects = () => sent.filter((s) => s.body.subject).map((s) => s.body.subject);
const ask = (path: string, init?: RequestInit, settings = env) =>
  handle(new Request(`https://status.test${path}`, init), store, settings, now);

beforeEach(() => {
  now = START;
  broken = {};
  sent = [];
  telling = 200;
  beats = 0;
  store = new MonitorStore(db(new sqlite.DatabaseSync(":memory:")), env.STATUS_URL);
});

describe("noticing", () => {
  it("says all is well when it is, and tells nobody", async () => {
    await minutes(3);
    expect(store.status(now).state).toBe("up");
    expect(sent).toEqual([]);
    expect(beats).toBe(3);
  });

  it("does not make a fuss about one lost request", async () => {
    await minutes(2);
    broken["/sign-in"] = down();
    await minutes(1);
    broken = {};
    await minutes(5);
    expect(store.status(now).incidents).toEqual([]);
    expect(sent).toEqual([]);
    expect(service("sign-in").uptime).toBeCloseTo(7 / 8);
  });

  it("tells everybody within two checks, once, and again when it is over", async () => {
    await minutes(2);
    const began = now;
    broken["/sign-in"] = down();
    await minutes(2);
    expect(now - began).toBeLessThanOrEqual(2 * MINUTE);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.body.to).toEqual(["a@lifesmart.test", "b@lifesmart.test"]);
    expect(sent[0]!.body.text).toContain("/sign-in answered 503");
    expect(sent[1]!.body.text).toContain("Down: Signing in");
    expect(service("sign-in").state).toBe("down");
    expect(service("session").state).toBe("up");
    await minutes(8);
    expect(sent).toHaveLength(2);
    broken = {};
    await minutes(1);
    expect(service("sign-in").state).toBe("down");
    await minutes(1);
    expect(subjects()).toEqual(["Down: Signing in", "Working again: Signing in"]);
    const [incident, ...more] = store.status(now).incidents;
    expect(more).toEqual([]);
    expect(incident).toMatchObject({ startedAt: began, endedAt: began + 10 * MINUTE });
  });

  it("sends one message when everything goes at once", async () => {
    for (const path of Object.keys(healthy)) broken[path] = down(500);
    await minutes(2);
    expect(subjects()).toEqual(["Down: Signing in, Staying signed in, Opening LifeSmart apps"]);
  });

  it("reminds people every hour while it is down", async () => {
    broken["/sign-in"] = down();
    await minutes(130);
    expect(subjects()).toEqual([
      "Down: Signing in",
      "Still down: Signing in",
      "Still down: Signing in",
    ]);
    expect(sent.at(-1)!.body.text).toContain("down for 2 hours");
  });

  it.each([
    ["sign-in", "/sign-in", () => new Response("Under construction"), "no form"],
    [
      "sign-in",
      "/api/health/ready",
      () => Response.json({ checks: [{ name: "database", ok: false }] }, { status: 503 }),
      "503: database",
    ],
    ["session", "/api/auth/get-session", () => new Response("<html>"), "JSON"],
    ["session", "/api/auth/get-session", () => Response.json({ user: {} }), "signed in"],
    ["session", "/api/auth/get-session", () => Response.redirect("https://x.test"), "302"],
    [
      "apps",
      "/api/auth/.well-known/openid-configuration",
      () => Response.json({ issuer: "https://old.test/api/auth", jwks_uri: "x" }),
      "wrong issuer",
    ],
    ["apps", "/api/auth/jwks", () => Response.json({ keys: [] }), "no keys"],
    [
      "apps",
      "/api/auth/jwks",
      () => Promise.reject(new DOMException("late", "TimeoutError")),
      "No answer in 10 seconds",
    ],
  ])("knows %s is down from %s", async (id, path, answer, reason) => {
    broken[path] = answer;
    await minutes(2);
    expect(service(id).state).toBe("down");
    expect(store.status(now).services.filter((s) => s.state === "down")).toHaveLength(1);
    expect(sent[0]!.body.text).toContain(reason);
  });
});

describe("being taken for a robot", () => {
  const challenge = () =>
    new Response("Just a moment", { status: 403, headers: { "cf-mitigated": "challenge" } });

  it("is not an outage: the page says it does not know, and we are told once", async () => {
    await minutes(2);
    broken["/sign-in"] = challenge;
    await minutes(4);
    expect(service("sign-in").state).toBe("up");
    expect(sent).toEqual([]);
    await minutes(20);
    expect(service("sign-in").state).toBe("unknown");
    expect(service("session").state).toBe("up");
    expect(store.status(now).state).toBe("unknown");
    expect(store.status(now).incidents).toEqual([]);
    expect(service("sign-in").uptime).toBe(1);
    expect(subjects()).toEqual(["Cannot check LifeSmart Accounts"]);
    broken = {};
    await minutes(1);
    expect(store.status(now).state).toBe("up");
  });
});

describe("telling", () => {
  it("tries again until it gets through, without repeating what did", async () => {
    broken["/sign-in"] = down();
    telling = 500;
    await minutes(3);
    expect(sent).toHaveLength(4);
    expect(new Set(sent.map((s) => s.key).filter(Boolean)).size).toBe(1);
    telling = 200;
    await minutes(3);
    expect(sent).toHaveLength(6);
  });

  it("still tells one way when the other does not work", async () => {
    const world2 = env.ALERT_WEBHOOK_URL!;
    broken["/sign-in"] = down();
    const flaky = (url: string, init?: RequestInit) =>
      url === world2 ? Promise.reject(new Error("no route")) : world(url, init);
    for (let i = 0; i < 4; i++) {
      await round(store, env, flaky, () => now);
      now += MINUTE;
    }
    expect(subjects()).toEqual(["Down: Signing in"]);
  });

  it("gives up on old news after a day", async () => {
    broken["/sign-in"] = down();
    telling = 500;
    await minutes(2);
    now += 25 * 60 * MINUTE;
    expect(store.waiting(now)).toEqual([]);
  });

  it("works with nobody to tell", async () => {
    broken["/sign-in"] = down();
    await minutes(3, { ACCOUNTS_URL: BASE, STATUS_URL: env.STATUS_URL });
    expect(sent).toEqual([]);
    expect(service("sign-in").state).toBe("down");
  });
});

describe("the page", () => {
  const page = async () => (await ask("/")).text();

  it("says so when it is down, without the reason", async () => {
    broken["/api/health/ready"] = () =>
      Response.json({ checks: [{ name: "database", ok: false }] }, { status: 503 });
    await minutes(2);
    const html = await page();
    expect(html).toContain("<h1>Something is not working</h1>");
    expect(html).toContain("Not working since Mon 11 Jan at 09:00");
    expect(html).toContain("still going on");
    const data = await (await ask("/status.json")).text();
    for (const text of [html, data]) {
      expect(text).not.toContain("503");
      expect(text).not.toContain("health/ready");
      expect(text).not.toContain("lifesmart.test");
    }
  });

  it("never says all is well when it has stopped looking", async () => {
    expect(await page()).toContain("The first check has not run yet.");
    await minutes(2);
    expect(await page()).toContain("<h1>Everything is working</h1>");
    now += STALE_AFTER;
    expect(await page()).toContain("<h1>We cannot tell right now</h1>");
    expect(await page()).not.toContain(">Working<");
  });

  it("has nothing in it the security policy would block", async () => {
    const res = await ask("/");
    expect(res.headers.get("content-security-policy")).toContain("default-src 'none'");
    const html = await res.text();
    expect(html).not.toMatch(/<script|<style|\sstyle=|\son\w+=/);
  });

  it("remembers 90 days and no more", async () => {
    broken["/sign-in"] = down();
    await minutes(2);
    broken = {};
    await minutes(2);
    const day = 24 * 60 * MINUTE;
    now = START + (DAYS_SHOWN - 1) * day;
    await minutes(1);
    expect(service("sign-in").days).toHaveLength(DAYS_SHOWN);
    expect(service("sign-in").days[0]!.failures).toBe(2);
    expect(await page()).toContain("Problems on 1 day.");
    now += day;
    await minutes(1);
    expect(service("sign-in").uptime).toBe(1);
  });

  it("does not round a bad day up to a perfect one", () => {
    expect(percent(1)).toBe("100%");
    expect(percent(0.999999)).toBe("99.99%");
  });

  it("puts times in words", () => {
    expect([10_000, 90 * MINUTE, 120 * MINUTE, 72 * 60 * MINUTE].map(lasted)).toEqual([
      "1 minute",
      "1 hour 30 min",
      "2 hours",
      "3 days",
    ]);
  });
});

describe("notices", () => {
  const post = (body: unknown, key = env.NOTICE_KEY, settings = env) =>
    ask(
      "/notices",
      {
        method: "POST",
        headers: { authorization: `Bearer ${key}` },
        body: JSON.stringify(body),
      },
      settings,
    );
  const body = { title: "Work <tonight>", text: "From 8pm" };

  it("need the key, and one that is long enough", async () => {
    expect((await post(body, "wrong")).status).toBe(401);
    expect((await ask("/notices", { method: "POST" })).status).toBe(401);
    expect((await post(body, "", { ...env, NOTICE_KEY: "" })).status).toBe(401);
    expect((await post(body, "short", { ...env, NOTICE_KEY: "short" })).status).toBe(401);
    expect(((await (await ask("/status.json")).json()) as Status).notices).toEqual([]);
  });

  it("are shown until they are taken down", async () => {
    expect((await post({ title: "x" })).status).toBe(400);
    const made = await post(body);
    expect(made.status).toBe(201);
    const { id } = (await made.json()) as { id: number };
    const html = await (await ask("/")).text();
    expect(html).toContain("Work &lt;tonight&gt;");
    const headers = { authorization: `Bearer ${env.NOTICE_KEY}` };
    expect((await ask(`/notices/${id}`, { method: "DELETE", headers })).status).toBe(200);
    expect((await ask(`/notices/${id}`, { method: "DELETE", headers })).status).toBe(404);
    expect(await (await ask("/")).text()).not.toContain("tonight");
  });

  it("anything else is not there", async () => {
    expect((await ask("/admin")).status).toBe(404);
    expect((await ask("/", { method: "POST" })).status).toBe(404);
  });
});
