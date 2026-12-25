import { describe, expect, it } from "vitest";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";
import { parseFirstPartyEvent, authMethodFromPath } from "../src/first-party-analytics";

describe("parseFirstPartyEvent", () => {
  it("accepts catalogue events and rejects PII or unknown names", () => {
    expect(parseFirstPartyEvent("login", { method: "password" })).toEqual({
      name: "login",
      params: { method: "password" },
    });
    expect(
      parseFirstPartyEvent("sso_authorize", { client: "buzzer", outcome: "allow" })?.params,
    ).toEqual({
      client: "buzzer",
      outcome: "allow",
    });
    expect(parseFirstPartyEvent("permission_denied", { resource: "admin" })?.params).toEqual({
      resource: "admin",
    });
    expect(parseFirstPartyEvent("login", { method: "password", email: "a@b.c" })?.params).toEqual({
      method: "password",
    });
    expect(parseFirstPartyEvent("login", { method: "password", email: "a@b.c" })).not.toBeNull();
    expect(parseFirstPartyEvent("made_up", {})).toBeNull();
    expect(parseFirstPartyEvent("login", { method: "totp" })).toBeNull();
    expect(parseFirstPartyEvent("permission_denied", { resource: "jo@school.org" })).toBeNull();
  });

  it("redacts paths", () => {
    const ev = parseFirstPartyEvent("page_view", { path: "/u/123456" }, "/u/123456?token=abc");
    expect(ev?.params.path ?? ev?.path).toBeDefined();
    expect(JSON.stringify(ev)).not.toContain("123456");
    expect(JSON.stringify(ev)).not.toContain("token");
  });
});

describe("authMethodFromPath", () => {
  it("maps Better Auth paths to methods", () => {
    expect(authMethodFromPath("/api/auth/sign-in/email")).toBe("password");
    expect(authMethodFromPath("/api/auth/callback/google")).toBe("google");
    expect(authMethodFromPath("/api/auth/sign-up/email")).toBe("password");
    expect(authMethodFromPath("/api/auth/oauth2/authorize")).toBeNull();
    expect(authMethodFromPath("/api/health")).toBeNull();
  });
});

describe("POST /api/analytics", () => {
  it("rejects cross-origin and invalid events, accepts a valid login", async () => {
    const { app, analytics } = makeApp();
    const env = makeEnv();

    const cross = await app.request(
      "/api/analytics",
      json({ name: "login", params: { method: "password" } }, "https://evil.example"),
      env,
    );
    expect(cross.status).toBe(403);

    const bad = await app.request(
      "/api/analytics",
      json({ name: "login", params: { method: "nope" } }, ACCOUNTS),
      env,
    );
    expect(bad.status).toBe(400);

    const ok = await app.request(
      "/api/analytics",
      json({ name: "login", params: { method: "password" }, path: "/sign-in" }, ACCOUNTS),
      env,
    );
    expect(ok.status).toBe(200);
    expect(await analytics.countByName()).toMatchObject({ login: 1 });
    const rows = await analytics.list(5);
    expect(rows[0]?.params).toEqual({ method: "password" });
    expect(JSON.stringify(rows[0])).not.toMatch(/@/);
  });

  it("records sign_up from the auth hook", async () => {
    const { app, analytics } = makeApp();
    const env = makeEnv();
    const res = await app.request(
      "/api/auth/sign-up/email",
      json(
        { email: "new@example.com", password: "correct-horse-battery", name: "New User" },
        ACCOUNTS,
      ),
      env,
    );
    expect(res.status).toBe(200);
    const counts = await analytics.countByName();
    expect(counts.sign_up).toBeGreaterThanOrEqual(1);
  });

  it("records login from the session hook on email sign-in", async () => {
    const { app, analytics } = makeApp();
    const env = makeEnv();
    await app.request(
      "/api/auth/sign-up/email",
      json(
        { email: "login@example.com", password: "correct-horse-battery", name: "Login User" },
        ACCOUNTS,
      ),
      env,
    );
    const before = (await analytics.countByName()).login ?? 0;
    const signIn = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "login@example.com", password: "correct-horse-battery" }, ACCOUNTS),
      env,
    );
    expect(signIn.status).toBe(200);
    expect((await analytics.countByName()).login ?? 0).toBeGreaterThan(before);
  });

  it("records permission_denied for non-staff /admin", async () => {
    const { app, analytics } = makeApp();
    const env = makeEnv();
    const signed = await app.request(
      "/api/auth/sign-up/email",
      json(
        { email: "pupil@example.com", password: "correct-horse-battery", name: "Pupil" },
        ACCOUNTS,
      ),
      env,
    );
    const cookie = cookieFrom(signed);
    const denied = await app.request("/admin", { headers: { cookie } }, env);
    expect(denied.status).toBe(403);
    expect(await analytics.countByName()).toMatchObject({ permission_denied: 1 });
  });
});

describe("suite analytics page wiring", () => {
  const signIn = async (over: Record<string, string> = {}) => {
    const { app } = makeApp();
    const res = await app.request("/sign-in", {}, makeEnv(over));
    return { html: await res.text(), csp: res.headers.get("content-security-policy")! };
  };

  it("omits the boot script when no GA id is set", async () => {
    const { html, csp } = await signIn();
    expect(html).not.toContain("analytics-boot.js");
    expect(html).not.toContain("data-ga4=");
    expect(csp).not.toContain("googletagmanager");
  });

  it("includes consent-gated boot when a GA id is present", async () => {
    const { html, csp } = await signIn({
      GA_MEASUREMENT_ID: "G-TEST123456",
      COOKIE_DOMAIN: ".lifesmartfinance.com",
    });
    expect(html).toContain('data-ga4="G-TEST123456"');
    expect(html).toContain('data-consent-domain=".lifesmartfinance.com"');
    expect(html).toContain('type="module" src="/assets/analytics-boot.js"');
    expect(csp).toContain("https://www.googletagmanager.com");
  });

  it("serves the boot module and leaves room for the consent banner", async () => {
    const { app } = makeApp();
    const boot = await (await app.request("/assets/analytics-boot.js", {}, makeEnv())).text();
    expect(boot).toContain('from "/assets/lifesmart-analytics.js"');
    const css = await (await app.request("/assets/styles.css", {}, makeEnv())).text();
    expect(css).toContain("--ls-consent-reserve");
  });
});
