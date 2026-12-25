import { inLanguage } from "../src/i18n";
import { describe, expect, it } from "vitest";
import { EMPTY_STAFF_PROFILE } from "../src/staff";
import {
  deviceKindFromUa,
  deviceLabelFromUa,
  deviceWords,
  formatLocation,
  sessionLifetimeCopy,
  signNotMeToken,
  usesAdminSessionPolicy,
  verifyNotMeToken,
} from "../src/sessions";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv, grantAdmin } from "./helpers";

const open = makeEnv({ SIGNUP_MODE: "open" });
const mailEnv = makeEnv({
  SIGNUP_MODE: "open",
  RESEND_API_KEY: "re_test",
  EMAIL_FROM: "LifeSmart <accounts@lifesmartfinance.com>",
});
const oidcMail = makeEnv({
  SIGNUP_MODE: "open",
  OIDC_PROVIDER_ENABLED: "true",
  RESEND_API_KEY: "re_test",
});

function mailbox() {
  const sent: { to: string[]; subject: string; text: string }[] = [];
  const fetchImpl = (async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input instanceof Request ? input.url : input);
    if (url === "https://api.resend.com/emails") {
      sent.push(JSON.parse(String(init?.body)));
      return new Response(JSON.stringify({ id: "re_" + String(sent.length) }), { status: 200 });
    }
    return new Response("not found", { status: 404 });
  }) as typeof fetch;
  return { sent, fetchImpl };
}

function authJson(body: unknown, extra: Record<string, string> = {}, cookie?: string): RequestInit {
  const init = json(body, ACCOUNTS, cookie);
  Object.assign(init.headers as Record<string, string>, extra);
  return init;
}

describe("session helpers", () => {
  it("says what a device is in the reader's language", () => {
    expect(deviceWords("Browser")).toBe("Browser");
    expect(deviceWords("Chrome on Windows")).toBe("Chrome on Windows");
    inLanguage("cy", () => {
      expect(deviceWords("Browser")).toBe("Porwr");
      expect(deviceWords("Browser on Linux")).toBe("Porwr ar Linux");
      expect(deviceWords("Chrome on Windows")).toBe("Chrome ar Windows");
      // Kept in English where it is stored and compared.
      expect(deviceLabelFromUa(null)).toBe("Browser");
    });
  });
  it("classifies devices and formats city and country without an IP", () => {
    expect(deviceKindFromUa("Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)")).toBe(
      "phone",
    );
    expect(deviceKindFromUa("Mozilla/5.0 (iPad; CPU OS 17_0 like Mac OS X)")).toBe("tablet");
    expect(deviceKindFromUa("Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120")).toBe("laptop");
    expect(deviceLabelFromUa("Mozilla/5.0 (Linux; Android 14) Chrome/120.0.0.0 Mobile")).toBe(
      "Chrome on Android",
    );
    expect(formatLocation("Manchester", "GB")).toMatch(/Manchester/);
    expect(formatLocation("Manchester", "GB")).not.toMatch(/\d+\.\d+\.\d+\.\d+/);
    expect(sessionLifetimeCopy(false)).toContain("30 days");
    expect(sessionLifetimeCopy(true)).toContain("12 hours");
    expect(usesAdminSessionPolicy({ permissions: ["*"] })).toBe(true);
    expect(usesAdminSessionPolicy({ permissions: ["accounts.users.view"] })).toBe(true);
    expect(usesAdminSessionPolicy({ permissions: ["buzzer.sessions.run"] })).toBe(false);
  });

  it("round-trips a This wasn't me token", async () => {
    const token = await signNotMeToken(
      "secret-secret-secret-secret-012345",
      "u1",
      "s1",
      1_700_000_000_000,
    );
    const parsed = await verifyNotMeToken(
      "secret-secret-secret-secret-012345",
      token,
      1_700_000_000_000,
    );
    expect(parsed).toEqual({ userId: "u1", sessionId: "s1" });
    expect(await verifyNotMeToken("wrong", token, 1_700_000_000_000)).toBeNull();
  });
});

describe("devices and sessions API", () => {
  it("lists last active and approximate location, newest first, without an IP", async () => {
    const { app } = makeApp();
    const res = await app.request(
      "/api/auth/sign-up/email",
      authJson(
        { email: "geo@example.com", password: "correct horse", name: "Geo" },
        {
          "user-agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/120.0.0.0",
          "cf-ipcity": "Manchester",
          "cf-ipcountry": "GB",
        },
      ),
      open,
    );
    expect(res.status).toBe(200);
    const cookie = cookieFrom(res);
    const list = await app.request("/api/me/sessions", { headers: { cookie } }, open);
    expect(list.status).toBe(200);
    const body = (await list.json()) as {
      sessions: {
        location: string;
        lastActiveAt: string;
        current: boolean;
        ipAddress?: string;
        deviceKind: string;
      }[];
      policy: { copy: string };
    };
    expect(body.sessions).toHaveLength(1);
    expect(body.sessions[0]?.current).toBe(true);
    expect(body.sessions[0]?.deviceKind).toBe("laptop");
    expect(body.sessions[0]?.location).toMatch(/Manchester/);
    expect(body.sessions[0]?.lastActiveAt).toBeTruthy();
    expect(body.sessions[0]?.ipAddress).toBeUndefined();
    expect(JSON.stringify(body)).not.toMatch(/"ipAddress"/);
    expect(body.policy.copy).toContain("30 days");
  });

  it("revokes a session with success feedback and reports a missing session", async () => {
    const { app } = makeApp();
    const first = await app.request(
      "/api/auth/sign-up/email",
      authJson({ email: "two@example.com", password: "correct horse", name: "Two" }),
      open,
    );
    const cookieA = cookieFrom(first);
    const second = await app.request(
      "/api/auth/sign-in/email",
      authJson(
        { email: "two@example.com", password: "correct horse" },
        { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari/605" },
      ),
      open,
    );
    const cookieB = cookieFrom(second);
    const listed = (await (
      await app.request("/api/me/sessions", { headers: { cookie: cookieB } }, open)
    ).json()) as { sessions: { id: string; current: boolean }[] };
    expect(listed.sessions.length).toBeGreaterThanOrEqual(2);
    const other = listed.sessions.find((s) => !s.current);
    expect(other).toBeDefined();
    const ok = await app.request(
      "/api/me/sessions/revoke",
      json({ id: other!.id }, ACCOUNTS, cookieB),
      open,
    );
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, current: false });
    const missing = await app.request(
      "/api/me/sessions/revoke",
      json({ id: other!.id }, ACCOUNTS, cookieB),
      open,
    );
    expect(missing.status).toBe(404);
    const err = (await missing.json()) as { message?: string };
    expect(err.message).toMatch(/already signed out/i);
    const stillA = await app.request("/api/session", { headers: { cookie: cookieA } }, open);
    expect(stillA.status).toBe(401);
  });

  it("signs out every other device and keeps this one", async () => {
    const { app } = makeApp();
    await app.request(
      "/api/auth/sign-up/email",
      authJson({ email: "keep@example.com", password: "correct horse", name: "Keep" }),
      open,
    );
    const here = await app.request(
      "/api/auth/sign-in/email",
      authJson({ email: "keep@example.com", password: "correct horse" }),
      open,
    );
    const cookie = cookieFrom(here);
    const before = (await (
      await app.request("/api/me/sessions", { headers: { cookie } }, open)
    ).json()) as { sessions: unknown[] };
    expect(before.sessions.length).toBeGreaterThanOrEqual(2);
    const res = await app.request(
      "/api/me/sessions/revoke-others",
      json({}, ACCOUNTS, cookie),
      open,
    );
    expect(res.status).toBe(200);
    const after = (await (
      await app.request("/api/me/sessions", { headers: { cookie } }, open)
    ).json()) as { sessions: { current: boolean }[] };
    expect(after.sessions).toHaveLength(1);
    expect(after.sessions[0]?.current).toBe(true);
  });
});

describe("new device email", () => {
  it("sends a New sign-in email with a working This wasn't me link", async () => {
    const box = mailbox();
    const { app } = makeApp(box.fetchImpl);
    await app.request(
      "/api/auth/sign-up/email",
      authJson({ email: "alert@example.com", password: "correct horse", name: "Alert" }),
      mailEnv,
    );
    const signIn = await app.request(
      "/api/auth/sign-in/email",
      authJson(
        { email: "alert@example.com", password: "correct horse" },
        {
          "user-agent": "Mozilla/5.0 (Linux; Android 14) Chrome/120.0.0.0 Mobile",
          "cf-ipcity": "Leeds",
          "cf-ipcountry": "GB",
        },
      ),
      mailEnv,
    );
    expect(signIn.status).toBe(200);
    const alert = box.sent.find((m) => m.subject.startsWith("New sign-in on"));
    expect(alert).toBeDefined();
    expect(alert?.to).toEqual(["alert@example.com"]);
    expect(alert?.text).toMatch(/This wasn't me/);
    const link = /https?:\/\/\S+/.exec(alert?.text ?? "")?.[0] ?? "";
    expect(link).toContain("/security/not-me?token=");
    const page = await app.request(new URL(link).pathname + new URL(link).search, {}, mailEnv);
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("That device was signed out");
    const cookie = cookieFrom(signIn);
    const session = await app.request("/api/session", { headers: { cookie } }, mailEnv);
    expect(session.status).toBe(401);
    expect(box.sent.some((m) => m.subject === "Reset your LifeSmart password")).toBe(true);
  });

  it("does not email when security notifications are off", async () => {
    const box = mailbox();
    const { app, access, db } = makeApp(box.fetchImpl);
    await app.request(
      "/api/auth/sign-up/email",
      authJson({ email: "quiet@example.com", password: "correct horse", name: "Quiet" }),
      mailEnv,
    );
    const user = (db.user as { id: string; email: string }[]).find(
      (u) => u.email === "quiet@example.com",
    );
    expect(user).toBeDefined();
    await access.setStaffProfile(user!.id, { ...EMPTY_STAFF_PROFILE, notifyEmailSecurity: false });
    await app.request(
      "/api/auth/sign-in/email",
      authJson(
        { email: "quiet@example.com", password: "correct horse" },
        { "user-agent": "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" },
      ),
      mailEnv,
    );
    expect(box.sent.filter((m) => m.subject.startsWith("New sign-in on"))).toHaveLength(0);
  });
});

describe("connected OIDC apps", () => {
  it("lists consents and revokes one app", async () => {
    const { app, db } = makeApp();
    for (const t of ["oauthClient", "oauthConsent", "oauthAccessToken", "oauthRefreshToken"]) {
      db[t] = db[t] ?? [];
    }
    const now = new Date();
    (db.oauthClient as unknown[]).push({
      id: "c1",
      clientId: "buzzer-test",
      name: "Buzzer (test)",
      redirectUris: ["https://example.com/cb"],
      createdAt: now,
      updatedAt: now,
    });
    const signUp = await app.request(
      "/api/auth/sign-up/email",
      authJson({ email: "oidc@example.com", password: "correct horse", name: "Oidc" }),
      oidcMail,
    );
    const cookie = cookieFrom(signUp);
    const user = (db.user as { id: string; email: string }[]).find(
      (u) => u.email === "oidc@example.com",
    );
    (db.oauthConsent as unknown[]).push({
      id: "consent-1",
      clientId: "buzzer-test",
      userId: user!.id,
      scopes: ["openid", "profile"],
      createdAt: now,
      updatedAt: now,
    });
    const listed = await app.request("/api/me/connected-apps", { headers: { cookie } }, oidcMail);
    expect(listed.status).toBe(200);
    const apps = (await listed.json()) as { apps: { clientId: string; name: string }[] };
    expect(apps.apps).toEqual([
      expect.objectContaining({ clientId: "buzzer-test", name: "Buzzer (test)" }),
    ]);
    const revoke = await app.request(
      "/api/me/connected-apps/revoke",
      json({ clientId: "buzzer-test" }, ACCOUNTS, cookie),
      oidcMail,
    );
    expect(revoke.status).toBe(200);
    const after = await app.request("/api/me/connected-apps", { headers: { cookie } }, oidcMail);
    expect(((await after.json()) as { apps: unknown[] }).apps).toEqual([]);
  });
});

describe("admin session revoke", () => {
  it("lets an admin list and revoke a person's session, then writes the audit log", async () => {
    const { app, db, access } = makeApp();
    const adminRes = await app.request(
      "/api/auth/sign-up/email",
      authJson({
        email: "admin@lifesmartfinance.com",
        password: "correct horse battery",
        name: "Admin",
      }),
      open,
    );
    expect(adminRes.status).toBe(200);
    await grantAdmin({ db, access }, "admin@lifesmartfinance.com");
    const adminIn = await app.request(
      "/api/auth/sign-in/email",
      authJson({ email: "admin@lifesmartfinance.com", password: "correct horse battery" }),
      open,
    );
    const admin = cookieFrom(adminIn);
    const pupilRes = await app.request(
      "/api/auth/sign-up/email",
      authJson({ email: "pupil@example.com", password: "correct horse", name: "Pupil" }),
      open,
    );
    const pupilCookie = cookieFrom(pupilRes);
    const pupil = (db.user as { id: string; email: string }[]).find(
      (u) => u.email === "pupil@example.com",
    );
    const listed = await app.request(
      `/api/admin/users/${pupil!.id}/sessions`,
      { headers: { cookie: admin } },
      open,
    );
    expect(listed.status).toBe(200);
    const sessions = (await listed.json()) as {
      sessions: { id: string; location: string; lastActiveAt: string }[];
    };
    expect(sessions.sessions.length).toBeGreaterThanOrEqual(1);
    expect(sessions.sessions[0]?.lastActiveAt).toBeTruthy();
    const revoke = await app.request(
      `/api/admin/users/${pupil!.id}/sessions/revoke`,
      json({ id: sessions.sessions[0]!.id }, ACCOUNTS, admin),
      open,
    );
    expect(revoke.status).toBe(200);
    const gone = await app.request("/api/session", { headers: { cookie: pupilCookie } }, open);
    expect(gone.status).toBe(401);
    const audit = await app.request("/api/admin/audit", { headers: { cookie: admin } }, open);
    const entries = (await audit.json()) as { entries: { action: string; target: string }[] };
    expect(entries.entries).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ action: "session.revoked", target: "pupil@example.com" }),
      ]),
    );
  });
});
