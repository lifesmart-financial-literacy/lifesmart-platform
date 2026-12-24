import { createHash, randomBytes } from "node:crypto";
import { describe, expect, it } from "vitest";
import { hashClientSecret } from "../src/oidc";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";
import {
  PASSWORD,
  enrolPasskey,
  enrolTotp,
  makeAdmin,
  signIn,
  signUp,
  totpFromUri,
} from "./mfa-helpers";

// Downstream apps learn how someone signed in, and a required admin without a second step
// gets no roles or permissions in tokens once the grace period is over (ENG-35).
const env = makeEnv({ OIDC_PROVIDER_ENABLED: "true" });
const CLIENT_ID = "buzzer-test";
const CLIENT_SECRET = "buzzer-test-secret";
const REDIRECT = "https://lifesmart.live/api/auth/oauth2/callback/lifesmart";
const DAY = 24 * 60 * 60 * 1000;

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

function pkce() {
  const verifier = randomBytes(32).toString("base64url");
  return {
    verifier,
    challenge: createHash("sha256").update(verifier).digest().toString("base64url"),
  };
}

/** Starts an authorization request and returns the signed query the sign-in page keeps. */
async function startAuthorize(made: Awaited<ReturnType<typeof setup>>, challenge: string) {
  const q = new URLSearchParams({
    response_type: "code",
    client_id: CLIENT_ID,
    redirect_uri: REDIRECT,
    scope: "openid profile email permissions",
    state: "st-1",
    code_challenge: challenge,
    code_challenge_method: "S256",
  });
  const auth = await made.app.request(`/api/auth/oauth2/authorize?${q}`, {}, env);
  const login = auth.headers.get("location") ?? "";
  const params = new URL(login, ACCOUNTS).searchParams;
  const names = params.getAll("ba_param");
  const out = new URLSearchParams();
  params.forEach((v, k) => {
    if (k === "sig" || k === "ba_param" || names.includes(k)) out.append(k, v);
  });
  return out.toString();
}

async function claimsFromCode(
  made: Awaited<ReturnType<typeof setup>>,
  url: string,
  verifier: string,
) {
  const back = new URL(url);
  const res = await made.app.request(
    "/api/auth/oauth2/token",
    {
      method: "POST",
      headers: {
        "content-type": "application/x-www-form-urlencoded",
        authorization: "Basic " + btoa(`${CLIENT_ID}:${CLIENT_SECRET}`),
      },
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: back.searchParams.get("code") ?? "",
        redirect_uri: REDIRECT,
        code_verifier: verifier,
      }),
    },
    env,
  );
  expect(res.status).toBe(200);
  const tokens = (await res.json()) as { id_token: string };
  return JSON.parse(Buffer.from(tokens.id_token.split(".")[1] ?? "", "base64url").toString()) as {
    permissions: string[];
    roles?: string[];
    lifesmart_auth: { amr: string[]; acr: string; mfa: boolean };
  };
}

describe("OIDC tokens and strong sign-in", () => {
  it("carries lifesmart_auth for a password sign-in (basic)", async () => {
    const made = await setup();
    await signUp(made, "teacher@example.com");
    const { verifier, challenge } = pkce();
    const oauth_query = await startAuthorize(made, challenge);
    const res = await made.app.request(
      "/api/auth/sign-in/email",
      json({ email: "teacher@example.com", password: PASSWORD, oauth_query }),
      env,
    );
    const body = (await res.json()) as { url: string };
    const claims = await claimsFromCode(made, body.url, verifier);
    expect(claims.lifesmart_auth).toEqual({
      amr: ["pwd"],
      acr: "urn:lifesmart:acr:basic",
      mfa: false,
    });
  });

  it("finishes an authorization with a passkey and reports strong authentication", async () => {
    const made = await setup();
    const { cookie } = await signUp(made, "teacher@example.com");
    const { authenticator } = await enrolPasskey(made, cookie);
    const { verifier, challenge } = pkce();
    const oauth_query = await startAuthorize(made, challenge);
    const opts = await made.app.request("/api/auth/passkey/generate-authenticate-options", {}, env);
    const options = (await opts.json()) as { challenge: string };
    const res = await made.app.request(
      "/api/auth/passkey/verify-authentication",
      json({ response: authenticator.assert(options), oauth_query }, ACCOUNTS, cookieFrom(opts)),
      env,
    );
    expect(res.status).toBe(200);
    const body = (await res.json()) as { url: string };
    expect(body.url).toContain(REDIRECT);
    const claims = await claimsFromCode(made, body.url, verifier);
    expect(claims.lifesmart_auth).toMatchObject({ mfa: true, acr: "urn:lifesmart:acr:mfa" });
    expect(claims.lifesmart_auth.amr).toEqual(expect.arrayContaining(["hwk", "mfa"]));
  });

  it("finishes an authorization after the authenticator code step", async () => {
    const made = await setup();
    const { cookie } = await signUp(made, "teacher@example.com");
    const { totpURI } = await enrolTotp(made, cookie);
    const { verifier, challenge } = pkce();
    const oauth_query = await startAuthorize(made, challenge);
    const first = await made.app.request(
      "/api/auth/sign-in/email",
      json({ email: "teacher@example.com", password: PASSWORD, oauth_query }),
      env,
    );
    expect(await first.json()).toMatchObject({ twoFactorRedirect: true });
    const second = await made.app.request(
      "/api/auth/two-factor/verify-totp",
      json({ code: await totpFromUri(totpURI), oauth_query }, ACCOUNTS, cookieFrom(first)),
      env,
    );
    expect(second.status).toBe(200);
    const body = (await second.json()) as { url: string };
    const claims = await claimsFromCode(made, body.url, verifier);
    expect(claims.lifesmart_auth).toMatchObject({ mfa: true, amr: ["pwd", "otp", "mfa"] });
  });

  it("withholds permissions and roles from a blocked admin's tokens", async () => {
    const made = await setup();
    const { user } = await signUp(made, "boss@example.com");
    await makeAdmin(made, user);
    const cookie = cookieFrom(await signIn(made, "boss@example.com"));
    // Starts the grace clock, then pretend it ran out.
    await made.app.request("/api/session", { headers: { cookie } }, env);
    made.mfa.graces.set(user.id, new Date(Date.now() - 15 * DAY));

    const { verifier, challenge } = pkce();
    const oauth_query = await startAuthorize(made, challenge);
    const res = await made.app.request(
      "/api/auth/sign-in/email",
      json({ email: "boss@example.com", password: PASSWORD, oauth_query }),
      env,
    );
    const body = (await res.json()) as { url: string };
    const blocked = await claimsFromCode(made, body.url, verifier);
    expect(blocked.permissions).toEqual([]);
    expect(blocked.roles ?? []).toEqual([]);

    // Once they enrol, the same sign-in carries their permissions again.
    const enrolled = await enrolTotp(made, cookie);
    expect(enrolled.totpURI).toBeTruthy();
    const next = pkce();
    const q2 = await startAuthorize(made, next.challenge);
    const first = await made.app.request(
      "/api/auth/sign-in/email",
      json({ email: "boss@example.com", password: PASSWORD, oauth_query: q2 }),
      env,
    );
    const second = await made.app.request(
      "/api/auth/two-factor/verify-totp",
      json(
        { code: await totpFromUri(enrolled.totpURI), oauth_query: q2 },
        ACCOUNTS,
        cookieFrom(first),
      ),
      env,
    );
    const back = (await second.json()) as { url: string };
    const ok = await claimsFromCode(made, back.url, next.verifier);
    expect(ok.permissions.length).toBeGreaterThan(0);
    expect(ok.lifesmart_auth.mfa).toBe(true);
  });
});
