import { describe, expect, it, vi } from "vitest";
import { ACCOUNTS, HOME, cookieFrom, json, makeApp, makeEnv } from "./helpers";

const env = makeEnv();

async function signUp(app: ReturnType<typeof makeApp>["app"], email = "pupil@example.com") {
  const res = await app.request(
    "/api/auth/sign-up/email",
    json({ email, password: "correct horse", name: "Test User" }),
    env,
  );
  expect(res.status).toBe(200);
  return cookieFrom(res);
}

describe("sign-up, session, sign-out", () => {
  it("sets a session cookie shared across lifesmartfinance.com", async () => {
    const { app } = makeApp();
    const res = await app.request(
      "/api/auth/sign-up/email",
      json({ email: "a@example.com", password: "correct horse", name: "A" }),
      env,
    );
    expect(res.status).toBe(200);
    const cookie = res.headers.getSetCookie().find((c) => c.includes("lifesmart.session_token"));
    expect(cookie).toBeDefined();
    expect(cookie).toMatch(/Domain=lifesmartfinance\.com/i);
    expect(cookie).toMatch(/HttpOnly/i);
    expect(cookie).toMatch(/Secure/i);
    expect(cookie).toMatch(/SameSite=Lax/i);
  });

  it("returns the user from /api/session with credentialed CORS for Home", async () => {
    const { app } = makeApp();
    const cookie = await signUp(app);
    const res = await app.request("/api/session", { headers: { cookie, origin: HOME } }, env);
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe(HOME);
    expect(res.headers.get("access-control-allow-credentials")).toBe("true");
    const body = (await res.json()) as { permissions?: unknown };
    expect(body).toMatchObject({
      authenticated: true,
      user: { email: "pupil@example.com", name: "Test User" },
      permissions: [],
      roles: [],
    });
    expect(Array.isArray(body.permissions)).toBe(true);
  });

  it("returns 401 and no CORS grant for untrusted origins", async () => {
    const { app } = makeApp();
    const res = await app.request("/api/session", { headers: { origin: "https://evil.com" } }, env);
    expect(res.status).toBe(401);
    expect(res.headers.get("access-control-allow-origin")).toBeNull();
  });

  it("signs in and out with Better Auth", async () => {
    const { app } = makeApp();
    await signUp(app);
    const res = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "Pupil@Example.com", password: "correct horse" }),
      env,
    );
    expect(res.status).toBe(200);
    const cookie = cookieFrom(res);
    const out = await app.request("/api/auth/sign-out", json({}, ACCOUNTS, cookie), env);
    expect(out.status).toBe(200);
    const after = await app.request("/api/session", { headers: { cookie: cookieFrom(out) } }, env);
    expect(after.status).toBe(401);
  });

  it("rejects a wrong password without calling Firebase when no legacy project is set", async () => {
    const fetchSpy = vi.fn();
    const { app } = makeApp(fetchSpy as unknown as typeof fetch);
    await signUp(app);
    const res = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "pupil@example.com", password: "nope nope" }),
      env,
    );
    expect(res.status).toBe(401);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("refuses cookie-authenticated calls from an untrusted origin (CSRF guard)", async () => {
    const { app } = makeApp();
    const cookie = await signUp(app);
    const out = await app.request("/api/auth/sign-out", json({}, "https://evil.com", cookie), env);
    expect(out.status).toBe(403);
    const token = await app.request(
      "/api/firebase-token",
      json({ projectId: "lifesmart-home" }, "https://evil.com", cookie),
      env,
    );
    expect(token.status).toBe(403);
  });
});

describe("lazy migration from Firebase", () => {
  const legacyEnv = makeEnv({
    LEGACY_FIREBASE_PROJECT_ID: "lifesmart-home",
    LEGACY_FIREBASE_WEB_API_KEY: "public-web-key",
  });

  function firebase(ok: boolean) {
    return vi.fn(async (input: RequestInfo | URL) => {
      expect(String(input)).toContain("accounts:signInWithPassword");
      return ok
        ? Response.json({
            localId: "fb-uid-123",
            email: "old@example.com",
            displayName: "Old User",
          })
        : Response.json({ error: { message: "INVALID_LOGIN_CREDENTIALS" } }, { status: 400 });
    });
  }

  it("creates the account and links the Firebase uid when Firebase accepts the password", async () => {
    const fetchImpl = firebase(true);
    const { app, links, db } = makeApp(fetchImpl as unknown as typeof fetch);
    const res = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "old@example.com", password: "legacy pass" }),
      legacyEnv,
    );
    expect(res.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(db.user).toHaveLength(1);
    expect([...links.rows.values()]).toEqual(["fb-uid-123"]);

    // Second sign-in is local: Firebase is not asked again.
    const again = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "old@example.com", password: "legacy pass" }),
      legacyEnv,
    );
    expect(again.status).toBe(200);
    expect(fetchImpl).toHaveBeenCalledTimes(1);
  });

  it("stays 401 when Firebase rejects the password", async () => {
    const { app, db } = makeApp(firebase(false) as unknown as typeof fetch);
    const res = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "old@example.com", password: "wrong pass" }),
      legacyEnv,
    );
    expect(res.status).toBe(401);
    expect(db.user).toHaveLength(0);
  });

  it("never adds a password to an account that already exists", async () => {
    const fetchImpl = firebase(true);
    const { app } = makeApp(fetchImpl as unknown as typeof fetch);
    await signUp(app, "old@example.com");
    const res = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "old@example.com", password: "legacy pass" }),
      legacyEnv,
    );
    expect(res.status).toBe(401);
    expect(fetchImpl).not.toHaveBeenCalled();
  });
});

describe("account home split (ENG-32)", () => {
  it("lets a signed-in pupil open each focused page without seeing raw keys", async () => {
    const { app } = makeApp();
    const cookie = await signUp(app);
    const home = await (await app.request("/", { headers: { cookie } }, env)).text();
    expect(home).toContain("Hi, Test");
    expect(home).toContain('id="apps-grid"');
    expect(home).toContain('href="/access"');
    expect(home).not.toContain("accounts.users.view");

    const security = await app.request("/security", { headers: { cookie } }, env);
    expect(security.status).toBe(200);
    expect(await security.text()).toContain('id="password"');

    const profile = await app.request("/profile", { headers: { cookie } }, env);
    expect(profile.status).toBe(200);
    expect(await profile.text()).toContain('id="sign-out-here"');

    const privacy = await app.request("/privacy", { headers: { cookie } }, env);
    expect(privacy.status).toBe(200);
    expect(await privacy.text()).toContain('id="delete"');

    const access = await (await app.request("/access", { headers: { cookie } }, env)).text();
    expect(access).toContain("What you can do");
    expect(access).not.toContain("<code>accounts.users.view</code>");
  });

  it("redirects old email deep links to the new hashes", async () => {
    const { app } = makeApp();
    const twoFa = await app.request("/security/2fa", {}, env);
    expect(twoFa.status).toBe(302);
    expect(twoFa.headers.get("location")).toBe("/security#2fa");
    const del = await app.request("/privacy/delete", {}, env);
    expect(del.status).toBe(302);
    expect(del.headers.get("location")).toBe("/privacy#delete");
  });
});
