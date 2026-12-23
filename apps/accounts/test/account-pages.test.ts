import { describe, expect, it } from "vitest";
import { APP_REGISTRY } from "../src/apps";
import { cookieFrom, json, makeApp, makeEnv } from "./helpers";

const env = makeEnv();

async function signedIn() {
  const { app } = makeApp();
  const res = await app.request(
    "/api/auth/sign-up/email",
    json({ email: "pupil@example.com", password: "correct horse", name: "Test User" }),
    env,
  );
  expect(res.status).toBe(200);
  return { app, cookie: cookieFrom(res) };
}

describe("account home split into focused pages (ENG-32)", () => {
  it.each([
    ["/apps", "Search apps"],
    ["/security", "Where you're signed in"],
    ["/privacy", "Privacy and data"],
    ["/profile", "Profile"],
    ["/access", "What you can do"],
  ])("serves %s to a signed-in user", async (path, marker) => {
    const { app, cookie } = await signedIn();
    const res = await app.request(path, { headers: { cookie } }, env);
    expect(res.status).toBe(200);
    expect(await res.text()).toContain(marker);
  });

  it.each(["/apps", "/security", "/privacy", "/profile", "/access"])(
    "sends a signed-out visitor from %s to sign-in and back",
    async (path) => {
      const { app } = makeApp();
      const res = await app.request(path, {}, env);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(`/sign-in?redirect=${encodeURIComponent(path)}`);
    },
  );

  it("links the home page to every section", async () => {
    const { app, cookie } = await signedIn();
    const html = await (await app.request("/", { headers: { cookie } }, env)).text();
    for (const href of ["/apps", "/security", "/profile", "/privacy", "/access"]) {
      expect(html).toContain(`href="${href}"`);
    }
  });

  it("keeps old deep links working", async () => {
    const { app } = makeApp();
    const expected: Record<string, string> = {
      "/account": "/",
      "/security/2fa": "/security#2fa",
      "/security/password": "/security#password",
      "/privacy/delete": "/privacy#delete",
      "/permissions": "/access",
    };
    for (const [from, to] of Object.entries(expected)) {
      const res = await app.request(from, {}, env);
      expect(res.status).toBe(302);
      expect(res.headers.get("location")).toBe(to);
    }
  });
});

describe("app launcher (ENG-34)", () => {
  it("renders the searchable launcher with a recents section", async () => {
    const { app, cookie } = await signedIn();
    const html = await (await app.request("/apps", { headers: { cookie } }, env)).text();
    expect(html).toContain('id="app-search"');
    expect(html).toContain('id="apps-recent"');
    expect(html).toContain("Recently used");
  });

  it("loads the launcher list from /api/me/apps, for signed-in users only", async () => {
    const { app, cookie } = await signedIn();
    const anon = await app.request("/api/me/apps", {}, env);
    expect(anon.status).toBe(401);
    const res = await app.request("/api/me/apps", { headers: { cookie } }, env);
    expect(res.status).toBe(200);
    expect(Array.isArray(((await res.json()) as { apps: unknown[] }).apps)).toBe(true);
    const html = await (await app.request("/apps", { headers: { cookie } }, env)).text();
    expect(html).toContain('id="apps-grid"');
  });

  it("has a well-formed registry", () => {
    const ids = APP_REGISTRY.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const entry of APP_REGISTRY) {
      expect(entry.name).not.toBe("");
      expect(entry.description).not.toBe("");
      expect(entry.url).toMatch(/^https:\/\//);
      if (entry.stagingUrl) {
        expect(entry.stagingUrl).toMatch(/^https:\/\//);
        expect(entry.stagingUrl).not.toBe(entry.url);
      }
      expect(entry.hosts.length).toBeGreaterThan(0);
      expect(entry.hosts.some((re) => re.test(new URL(entry.url).hostname))).toBe(true);
    }
  });
});
