import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashClientSecret } from "../src/oidc";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";

const env = makeEnv({ OIDC_PROVIDER_ENABLED: "true" });
const CLIENT_ID = "buzzer-test";
const CLIENT_SECRET = "buzzer-test-secret";
const REDIRECT = "https://lifesmart.live/api/auth/oauth2/callback/lifesmart";
const b64url = (b: Buffer) => b.toString("base64url");

async function setup() {
  const made = makeApp();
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
  return made;
}

function authorizeUrl(challenge: string, state = "st-123") {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT,
    scope: "openid profile email",
    state,
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  return `/api/auth/oauth2/authorize?${q}`;
}

function pkce() {
  const verifier = b64url(randomBytes(32));
  return { verifier, challenge: b64url(createHash("sha256").update(verifier).digest()) };
}

/** The sign-in page's signedOAuthQuery(), on a server-side URL. */
function signedQuery(location: string) {
  const params = new URL(location, ACCOUNTS).searchParams;
  const names = params.getAll("ba_param");
  const out = new URLSearchParams();
  params.forEach((v, k) => {
    if (k === "sig" || k === "ba_param" || names.includes(k)) out.append(k, v);
  });
  return out.toString();
}

async function exchange(
  app: Awaited<ReturnType<typeof setup>>["app"],
  code: string,
  verifier: string,
) {
  return app.request(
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
}

describe("OIDC provider (OIDC_PROVIDER_ENABLED)", () => {
  it("is off by default: no discovery document", async () => {
    const { app } = await setup();
    const res = await app.request("/api/auth/.well-known/openid-configuration", {}, makeEnv());
    expect(res.status).toBe(404);
  });

  it("serves OpenID discovery with the accounts issuer", async () => {
    const { app } = await setup();
    const res = await app.request("/api/auth/.well-known/openid-configuration", {}, env);
    expect(res.status).toBe(200);
    const meta = (await res.json()) as Record<string, string>;
    expect(meta.issuer).toBe(`${ACCOUNTS}/api/auth`);
    expect(meta.authorization_endpoint).toBe(`${ACCOUNTS}/api/auth/oauth2/authorize`);
    expect(meta.token_endpoint).toBe(`${ACCOUNTS}/api/auth/oauth2/token`);
    expect(meta.userinfo_endpoint).toBe(`${ACCOUNTS}/api/auth/oauth2/userinfo`);
  });

  it("signs in through the accounts page and returns a code, tokens and userinfo", async () => {
    const { app } = await setup();
    const { verifier, challenge } = pkce();
    const auth = await app.request(authorizeUrl(challenge), {}, env);
    expect(auth.status).toBe(302);
    const login = auth.headers.get("location") ?? "";
    expect(login).toMatch(/^\/sign-in\?|\/sign-in\?/);
    const oauth_query = signedQuery(login);
    expect(oauth_query).toContain("sig=");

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
    const body = (await signUp.json()) as { url?: string };
    expect(body.url).toBeDefined();
    const back = new URL(body.url ?? "");
    expect(`${back.origin}${back.pathname}`).toBe(REDIRECT);
    expect(back.searchParams.get("state")).toBe("st-123");
    const code = back.searchParams.get("code") ?? "";
    expect(code).not.toBe("");

    const tok = await exchange(app, code, verifier);
    expect(tok.status).toBe(200);
    const tokens = (await tok.json()) as { id_token: string; access_token: string };
    expect(tokens.id_token).toBeDefined();
    const idClaims = JSON.parse(Buffer.from(tokens.id_token.split(".")[1], "base64url").toString());
    expect(idClaims.iss).toBe(`${ACCOUNTS}/api/auth`);
    expect(idClaims.aud).toBe(CLIENT_ID);
    expect(idClaims).toMatchObject({ email: "teacher@example.com", name: "Ms Teacher" });
    expect(idClaims.lifesmart_profile).toMatchObject({
      display_name: "Ms Teacher",
      job_title: null,
    });
    expect(idClaims.permissions).toEqual([]);

    const ui = await app.request(
      "/api/auth/oauth2/userinfo",
      { headers: { authorization: `Bearer ${tokens.access_token}` } },
      env,
    );
    expect(ui.status).toBe(200);
    expect(await ui.json()).toMatchObject({
      email: "teacher@example.com",
      name: "Ms Teacher",
      permissions: [],
      lifesmart_profile: { display_name: "Ms Teacher" },
    });

    // Already signed in: the next app gets a code straight away (single sign-on).
    const cookie = cookieFrom(signUp);
    const again = await app.request(
      authorizeUrl(pkce().challenge, "st-2"),
      { headers: { cookie } },
      env,
    );
    expect(again.status).toBe(302);
    const loc = new URL(again.headers.get("location") ?? "", ACCOUNTS);
    expect(`${loc.origin}${loc.pathname}`).toBe(REDIRECT);
    expect(loc.searchParams.get("code")).toBeTruthy();
  });

  it("rejects a wrong client secret and an unregistered redirect", async () => {
    const { app } = await setup();
    const bad = await app.request(
      authorizeUrl(pkce().challenge).replace(
        encodeURIComponent(REDIRECT),
        encodeURIComponent("https://evil.example/cb"),
      ),
      {},
      env,
    );
    // Never redirects to an unregistered URI (error goes to the provider's error page).
    expect(bad.headers.get("location") ?? "").not.toContain("evil.example");
    const tok = await app.request(
      "/api/auth/oauth2/token",
      {
        method: "POST",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          authorization: "Basic " + btoa(`${CLIENT_ID}:nope`),
        },
        body: new URLSearchParams({
          grant_type: "authorization_code",
          code: "x",
          redirect_uri: REDIRECT,
          code_verifier: "y",
        }),
      },
      env,
    );
    expect(tok.status).toBe(401);
  });

  it("serves the consent page only when the provider is on", async () => {
    const { app } = await setup();
    expect((await app.request("/consent?client_id=x", {}, makeEnv())).status).toBe(404);
    const res = await app.request("/consent?client_id=buzzer", {}, env);
    expect(res.status).toBe(200);
    const html = await res.text();
    // Nobody is signed in, so there is nothing to allow yet.
    expect(html).toContain("Sign in first");
    expect(html).not.toContain('data-consent="allow"');
    expect(html).toContain("Buzzer");
    expect(html).not.toContain("<strong>buzzer</strong>");
    expect(html).toContain("Your role");
  });

  it("looks up a registered SSO client on the consent page", async () => {
    const { app, access } = await setup();
    access.launcherClients.push({
      clientId: "ledger",
      name: "School Ledger",
      uri: "https://ledger.lifesmartfinance.com",
      icon: "L",
      metadata: { launcher: true },
    });
    const html = await (await app.request("/consent?client_id=ledger", {}, env)).text();
    expect(html).toContain("School Ledger");
    expect(html).not.toContain("<strong>ledger</strong>");
  });

  it("warns when the client is not in the registry", async () => {
    const { app } = await setup();
    const html = await (await app.request("/consent?client_id=test", {}, env)).text();
    expect(html).toContain("Unknown app");
    expect(html).not.toContain("<strong>test</strong>");
  });
});

describe("scripts/oidc-client.mjs", () => {
  it("hashes secrets exactly like the Worker", async () => {
    // @ts-expect-error plain .mjs script
    const script = (await import("../scripts/oidc-client.mjs")) as {
      hashClientSecret: (s: string) => string;
    };
    expect(script.hashClientSecret("abc-123")).toBe(await hashClientSecret("abc-123"));
  });
});
