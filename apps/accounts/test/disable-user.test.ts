import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashClientSecret } from "../src/oidc";
import { createApiKey } from "../src/keys";
import { USERS_DISABLE_PERMISSION } from "../src/disable-user";
import { STAFF_PERMISSIONS } from "../../../packages/permissions/src/index";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";

const invite = makeEnv({ SIGNUP_MODE: undefined, RESEND_API_KEY: "re_test" });
const open = makeEnv({ SIGNUP_MODE: "open", RESEND_API_KEY: "re_test" });
const oidcEnv = makeEnv({ OIDC_PROVIDER_ENABLED: "true", SIGNUP_MODE: "open" });

const CLIENT_ID = "buzzer-test";
const CLIENT_SECRET = "buzzer-test-secret";
const REDIRECT = "https://lifesmart.live/api/auth/oauth2/callback/lifesmart";
const b64url = (b: Buffer) => b.toString("base64url");

type Users = { id: string; email: string; role?: string; banned?: boolean }[];

async function adminSetup(oidc = false) {
  const made = makeApp();
  if (oidc) {
    for (const t of [
      "jwks",
      "oauthClient",
      "oauthResource",
      "oauthClientResource",
      "oauthRefreshToken",
      "oauthAccessToken",
      "oauthConsent",
      "oauthClientAssertion",
    ]) {
      made.db[t] = [];
    }
    const now = new Date();
    (made.db.oauthClient as unknown[]).push({
      id: "c1",
      clientId: CLIENT_ID,
      clientSecret: await hashClientSecret(CLIENT_SECRET),
      name: "Buzzer (test)",
      redirectUris: [REDIRECT],
      skipConsent: true,
      disabled: false,
      tokenEndpointAuthMethod: "client_secret_basic",
      grantTypes: ["authorization_code", "refresh_token"],
      responseTypes: ["code"],
      createdAt: now,
      updatedAt: now,
    });
  }
  const res = await made.app.request(
    "/api/auth/sign-up/email",
    json({ email: "admin@lifesmartfinance.com", password: "correct horse battery", name: "Admin" }),
    open,
  );
  expect(res.status).toBe(200);
  for (const u of made.db.user as Users)
    if (u.email === "admin@lifesmartfinance.com") u.role = "admin";
  const signIn = await made.app.request(
    "/api/auth/sign-in/email",
    json({ email: "admin@lifesmartfinance.com", password: "correct horse battery" }),
    invite,
  );
  return { ...made, admin: cookieFrom(signIn), env: oidc ? oidcEnv : invite };
}

function pkce() {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
}

function authorizeUrl(challenge: string, state = "st-1") {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT,
    scope: "openid profile email offline_access",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `/api/auth/oauth2/authorize?${q}`;
}

function signedQuery(location: string) {
  const params = new URL(location, ACCOUNTS).searchParams;
  const names = params.getAll("ba_param");
  const out = new URLSearchParams();
  params.forEach((v, k) => {
    if (k === "sig" || k === "ba_param" || names.includes(k)) out.append(k, v);
  });
  return out.toString();
}

describe("disable / enable accounts", () => {
  it("requires accounts.users.disable and exposes it on /api/admin/me", async () => {
    const { app, admin, db } = await adminSetup();
    const me = (await (
      await app.request("/api/admin/me", { headers: { cookie: admin } }, invite)
    ).json()) as { can: { usersDisable: boolean }; permissions: string[] };
    expect(me.can.usersDisable).toBe(true);
    expect(me.permissions).toContain(USERS_DISABLE_PERMISSION);
    expect(STAFF_PERMISSIONS).not.toContain(USERS_DISABLE_PERMISSION);

    await app.request(
      "/api/auth/sign-up/email",
      json({ email: "viewer@example.com", password: "correct horse battery", name: "Viewer" }),
      open,
    );
    const viewer = (db.user as Users).find((u) => u.email === "viewer@example.com")!;
    // Open /admin with view only - no disable permission.
    await app.request(
      `/api/admin/users/${viewer.id}/overrides`,
      json({ permission: "accounts.users.view", effect: "grant", reason: "test" }, ACCOUNTS, admin),
      invite,
    );
    await app.request(
      "/api/auth/sign-up/email",
      json({ email: "victim@example.com", password: "correct horse battery", name: "V" }),
      open,
    );
    const victim = (db.user as Users).find((u) => u.email === "victim@example.com")!;
    const viewerCookie = cookieFrom(
      await app.request(
        "/api/auth/sign-in/email",
        json({ email: "viewer@example.com", password: "correct horse battery" }),
        invite,
      ),
    );
    const forbidden = await app.request(
      `/api/admin/users/${victim.id}/disable`,
      json({ reason: "nope" }, ACCOUNTS, viewerCookie),
      invite,
    );
    expect(forbidden.status).toBe(403);
  });

  it("blocks self-disable and the last remaining admin", async () => {
    const { app, admin, db } = await adminSetup();
    const me = (db.user as Users).find((u) => u.email === "admin@lifesmartfinance.com")!;
    const self = await app.request(
      `/api/admin/users/${me.id}/disable`,
      json({}, ACCOUNTS, admin),
      invite,
    );
    expect(self.status).toBe(400);
    expect(await self.json()).toMatchObject({ error: "SELF" });

    await app.request(
      "/api/auth/sign-up/email",
      json({ email: "lead@example.com", password: "correct horse battery", name: "Lead" }),
      open,
    );
    const lead = (db.user as Users).find((u) => u.email === "lead@example.com")!;
    await app.request(
      `/api/admin/users/${lead.id}/roles`,
      json({ roleIds: ["leadership"] }, ACCOUNTS, admin),
      invite,
    );
    const leadCookie = cookieFrom(
      await app.request(
        "/api/auth/sign-in/email",
        json({ email: "lead@example.com", password: "correct horse battery" }),
        invite,
      ),
    );
    const refuse = await app.request(
      `/api/admin/users/${me.id}/disable`,
      json({ reason: "last" }, ACCOUNTS, leadCookie),
      invite,
    );
    expect(refuse.status).toBe(400);
    expect(await refuse.json()).toMatchObject({ error: "LAST_ADMIN" });
  });

  it("revokes sessions, blocks login, stores reason, and re-enables cleanly", async () => {
    const { app, admin, db, access, keys } = await adminSetup();
    await app.request(
      "/api/auth/sign-up/email",
      json({ email: "kid@school.org.uk", password: "correct horse battery", name: "Kid" }),
      open,
    );
    const kidUser = (db.user as Users).find((u) => u.email === "kid@school.org.uk")!;
    const kid = cookieFrom(
      await app.request(
        "/api/auth/sign-in/email",
        json({ email: "kid@school.org.uk", password: "correct horse battery" }),
        invite,
      ),
    );
    const created = await createApiKey(keys, {
      app: "accounts",
      label: "kid key",
      createdBy: "kid@school.org.uk",
    });
    expect(created.record.revokedAt).toBeNull();

    const disable = await app.request(
      `/api/admin/users/${kidUser.id}/disable`,
      json({ reason: "Left the programme" }, ACCOUNTS, admin),
      invite,
    );
    expect(disable.status).toBe(200);

    const session = await app.request(
      "/api/auth/get-session?disableCookieCache=true",
      { headers: { cookie: kid } },
      invite,
    );
    expect(await session.json()).toBeNull();

    const blocked = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "kid@school.org.uk", password: "correct horse battery" }),
      invite,
    );
    expect(blocked.status).toBe(403);
    expect(await blocked.json()).toMatchObject({ code: "BANNED_USER" });

    const banned = (db.user as Users).find((u) => u.id === kidUser.id) as Users[number] & {
      banReason?: string;
    };
    expect(banned.banned).toBe(true);
    expect(banned.banReason).toBe("Left the programme");

    const keyRow = await keys.getById(created.record.id);
    expect(keyRow?.revokedAt).toBeTruthy();

    expect(access.auditRows.find((a) => a.action === "user.disabled")).toMatchObject({
      action: "user.disabled",
      target: "kid@school.org.uk",
      detail: expect.objectContaining({ reason: "Left the programme", userId: kidUser.id }),
    });

    expect(
      (
        await app.request(
          `/api/admin/users/${kidUser.id}/enable`,
          json({}, ACCOUNTS, admin),
          invite,
        )
      ).status,
    ).toBe(200);
    const again = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "kid@school.org.uk", password: "correct horse battery" }),
      invite,
    );
    expect(again.status).toBe(200);
    // Old session cookie still dead; new sign-in works.
    expect(
      await (
        await app.request(
          "/api/auth/get-session?disableCookieCache=true",
          { headers: { cookie: kid } },
          invite,
        )
      ).json(),
    ).toBeNull();
  });

  it("revokes OIDC tokens so userinfo and introspection fail after disable", async () => {
    const { app, admin, db, env } = await adminSetup(true);
    const { verifier, challenge } = pkce();
    const auth = await app.request(authorizeUrl(challenge), {}, env);
    expect(auth.status).toBe(302);
    const oauth_query = signedQuery(auth.headers.get("location") ?? "");
    const signUp = await app.request(
      "/api/auth/sign-up/email",
      json({
        email: "teacher@example.com",
        password: "correct horse",
        name: "Ms Teacher",
        oauth_query,
      }),
      env,
    );
    expect(signUp.status).toBe(200);
    const code =
      new URL(((await signUp.json()) as { url: string }).url).searchParams.get("code") ?? "";
    const tok = await app.request(
      "/api/auth/oauth2/token",
      {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: "Basic " + btoa(`${CLIENT_ID}:${CLIENT_SECRET}`),
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code,
          redirect_uri: REDIRECT,
          code_verifier: verifier,
        }),
      },
      env,
    );
    expect(tok.status).toBe(200);
    const tokens = (await tok.json()) as {
      access_token: string;
      refresh_token: string;
    };
    expect(tokens.access_token).toBeTruthy();
    expect(tokens.refresh_token).toBeTruthy();

    const uiOk = await app.request(
      "/api/auth/oauth2/userinfo",
      { headers: { authorization: `Bearer ${tokens.access_token}` } },
      env,
    );
    expect(uiOk.status).toBe(200);

    const teacher = (db.user as Users).find((u) => u.email === "teacher@example.com")!;
    expect(
      (
        await app.request(
          `/api/admin/users/${teacher.id}/disable`,
          json({ reason: "SSO lockout test" }, ACCOUNTS, admin),
          env,
        )
      ).status,
    ).toBe(200);

    const accessRows = (db.oauthAccessToken as { userId: string; revoked?: Date | null }[]).filter(
      (t) => t.userId === teacher.id,
    );
    const refreshRows = (
      db.oauthRefreshToken as { userId: string; revoked?: Date | null }[]
    ).filter((t) => t.userId === teacher.id);
    expect(accessRows.length).toBeGreaterThan(0);
    expect(refreshRows.length).toBeGreaterThan(0);
    expect(accessRows.every((t) => t.revoked)).toBe(true);
    expect(refreshRows.every((t) => t.revoked)).toBe(true);

    const ui = await app.request(
      "/api/auth/oauth2/userinfo",
      { headers: { authorization: `Bearer ${tokens.access_token}` } },
      env,
    );
    expect(ui.status).not.toBe(200);

    const introspect = await app.request(
      "/api/auth/oauth2/introspect",
      {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: "Basic " + btoa(`${CLIENT_ID}:${CLIENT_SECRET}`),
        },
        body: new URLSearchParams({ token: tokens.access_token }),
      },
      env,
    );
    expect(introspect.status).toBe(200);
    expect(await introspect.json()).toMatchObject({ active: false });

    const refresh = await app.request(
      "/api/auth/oauth2/token",
      {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: "Basic " + btoa(`${CLIENT_ID}:${CLIENT_SECRET}`),
        },
        body: new URLSearchParams({
          grant_type: "refresh_token",
          refresh_token: tokens.refresh_token,
        }),
      },
      env,
    );
    expect(refresh.status).not.toBe(200);

    const login = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "teacher@example.com", password: "correct horse" }),
      env,
    );
    expect(login.status).toBe(403);
    expect(await login.json()).toMatchObject({ code: "BANNED_USER" });
  });
});
