import { importSPKI, jwtVerify } from "jose";
import { describe, expect, it, vi } from "vitest";
import {
  createCustomToken,
  serviceAccounts,
  setCustomUserClaims,
} from "../src/firebase/serviceAccount";
import { HOME, cookieFrom, json, makeApp, makeEnv, testKeys } from "./helpers";

const keys = testKeys();
const SA = {
  project_id: "lifesmart-home",
  client_email: "firebase-adminsdk-test@lifesmart-home.iam.gserviceaccount.com",
  private_key: keys.privatePem,
};
const AUD =
  "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit";

async function verify(token: string) {
  const pub = await importSPKI(
    keys.publicKey.export({ type: "spki", format: "pem" }).toString(),
    "RS256",
  );
  return jwtVerify(token, pub, { audience: AUD, issuer: SA.client_email });
}

describe("createCustomToken", () => {
  it("produces a Firebase custom token signed by the service account", async () => {
    const token = await createCustomToken(SA, "uid-1", { lifesmart_user_id: "u1" });
    const { payload } = await verify(token);
    expect(payload).toMatchObject({
      uid: "uid-1",
      sub: SA.client_email,
      claims: { lifesmart_user_id: "u1" },
    });
    expect(payload.exp! - payload.iat!).toBe(3600);
  });
  it("rejects empty and over-long uids", async () => {
    await expect(createCustomToken(SA, "")).rejects.toThrow();
    await expect(createCustomToken(SA, "x".repeat(129))).rejects.toThrow();
  });
});

describe("setCustomUserClaims", () => {
  it("writes customAttributes on the Firebase user", async () => {
    const calls: { url: string; body: Record<string, unknown>; auth?: string }[] = [];
    const fetchImpl = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.startsWith("https://oauth2.googleapis.com/token")) {
        return Response.json({ access_token: "at", expires_in: 3600 });
      }
      calls.push({
        url,
        body: init?.body ? JSON.parse(String(init.body)) : {},
        auth: new Headers(init?.headers).get("authorization") ?? undefined,
      });
      return Response.json({ localId: "uid-1" });
    });
    await setCustomUserClaims(
      SA,
      "uid-1",
      { lifesmart_user_id: "u1", permissions: ["fq.admin"] },
      fetchImpl as unknown as typeof fetch,
    );
    expect(calls).toHaveLength(1);
    const call = calls[0]!;
    expect(call.url).toMatch(/accounts:update$/);
    expect(call.auth).toBe("Bearer at");
    expect(call.body).toEqual({
      localId: "uid-1",
      customAttributes: JSON.stringify({ lifesmart_user_id: "u1", permissions: ["fq.admin"] }),
    });
  });
});

describe("serviceAccounts", () => {
  it("accepts objects or JSON strings per project and ignores incomplete entries", () => {
    const env = makeEnv({
      FIREBASE_SERVICE_ACCOUNTS: JSON.stringify({
        "lifesmart-home": SA,
        "lifesmart-investing-staging": JSON.stringify({
          ...SA,
          project_id: "lifesmart-investing-staging",
        }),
        broken: { client_email: "x" },
      }),
    });
    expect([...serviceAccounts(env).keys()]).toEqual([
      "lifesmart-home",
      "lifesmart-investing-staging",
    ]);
  });
  it("throws a value-free error on bad JSON", () => {
    expect(() => serviceAccounts(makeEnv({ FIREBASE_SERVICE_ACCOUNTS: "{nope" }))).toThrow(
      "FIREBASE_SERVICE_ACCOUNTS is not valid JSON",
    );
  });
});

describe("POST /api/firebase-token", () => {
  const env = makeEnv({ FIREBASE_SERVICE_ACCOUNTS: JSON.stringify({ "lifesmart-home": SA }) });

  async function signedIn(app: ReturnType<typeof makeApp>["app"]) {
    const res = await app.request(
      "/api/auth/sign-up/email",
      json({ email: "t@example.com", password: "correct horse", name: "T" }),
      env,
    );
    return cookieFrom(res);
  }

  it("needs a session", async () => {
    const { app } = makeApp();
    const res = await app.request(
      "/api/firebase-token",
      json({ projectId: "lifesmart-home" }, HOME),
      env,
    );
    expect(res.status).toBe(401);
  });

  it("404s for projects without a configured service account", async () => {
    const { app } = makeApp();
    const cookie = await signedIn(app);
    const res = await app.request(
      "/api/firebase-token",
      json({ projectId: "other" }, HOME, cookie),
      env,
    );
    expect(res.status).toBe(404);
  });

  it("mints a token for the account's own id when there is no legacy link (unverified email)", async () => {
    const fetchSpy = vi.fn();
    const { app, links } = makeApp(fetchSpy as unknown as typeof fetch);
    const cookie = await signedIn(app);
    const res = await app.request(
      "/api/firebase-token",
      json({ projectId: "lifesmart-home" }, HOME, cookie),
      env,
    );
    expect(res.status).toBe(200);
    expect(res.headers.get("access-control-allow-origin")).toBe(HOME);
    const body = (await res.json()) as { token: string; uid: string };
    const { payload } = await verify(body.token);
    expect(payload.uid).toBe(body.uid);
    expect(payload.claims).toMatchObject({ lifesmart_user_id: body.uid, permissions: [] });
    expect([...links.rows.values()]).toEqual([body.uid]);
    // Unverified email: never looked up in Firebase by email. Best-effort
    // custom-claims persist may still call Google (and is allowed to fail).
    expect(fetchSpy.mock.calls.every((call) => !String(call[0]).endsWith(":lookup"))).toBe(true);
  });

  it("uses the linked Firebase uid after a legacy migration", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({ localId: "fb-legacy-uid", email: "old@example.com", displayName: "Old" }),
    );
    const { app } = makeApp(fetchImpl as unknown as typeof fetch);
    const legacyEnv = makeEnv({
      FIREBASE_SERVICE_ACCOUNTS: JSON.stringify({ "lifesmart-home": SA }),
      LEGACY_FIREBASE_PROJECT_ID: "lifesmart-home",
      LEGACY_FIREBASE_WEB_API_KEY: "public-web-key",
    });
    const signIn = await app.request(
      "/api/auth/sign-in/email",
      json({ email: "old@example.com", password: "legacy pass" }),
      legacyEnv,
    );
    expect(signIn.status).toBe(200);
    const res = await app.request(
      "/api/firebase-token",
      json({ projectId: "lifesmart-home" }, HOME, cookieFrom(signIn)),
      legacyEnv,
    );
    const body = (await res.json()) as { uid: string };
    expect(body.uid).toBe("fb-legacy-uid");
  });

  describe("verified email", () => {
    async function verifiedSession(
      app: ReturnType<typeof makeApp>["app"],
      db: Record<string, unknown[]>,
    ) {
      await app.request(
        "/api/auth/sign-up/email",
        json({ email: "v@example.com", password: "correct horse", name: "Vee" }),
        env,
      );
      for (const u of db.user ?? []) (u as { emailVerified: boolean }).emailVerified = true;
      // Sign in again so the session reflects the verified email.
      const res = await app.request(
        "/api/auth/sign-in/email",
        json({ email: "v@example.com", password: "correct horse" }),
        env,
      );
      return cookieFrom(res);
    }
    function google(handler: (url: string, body: Record<string, unknown>) => Response) {
      return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.startsWith("https://oauth2.googleapis.com/token")) {
          return Response.json({ access_token: "at", expires_in: 3600 });
        }
        return handler(url, init?.body ? JSON.parse(String(init.body)) : {});
      });
    }

    it("creates a Firebase user carrying the verified email when none exists", async () => {
      const calls: { url: string; body: Record<string, unknown> }[] = [];
      const fetchImpl = google((url, body) => {
        calls.push({ url, body });
        return url.endsWith(":lookup")
          ? Response.json({})
          : Response.json({ localId: body.localId });
      });
      const { app, db } = makeApp(fetchImpl as unknown as typeof fetch);
      const cookie = await verifiedSession(app, db);
      const res = await app.request(
        "/api/firebase-token",
        json({ projectId: "lifesmart-home" }, HOME, cookie),
        env,
      );
      expect(res.status).toBe(200);
      const body = (await res.json()) as { uid: string };
      const create = calls.find((c) => c.url.endsWith("/accounts"));
      expect(create?.body).toEqual({
        localId: body.uid,
        email: "v@example.com",
        emailVerified: true,
        displayName: "Vee",
      });
    });

    it("adopts the existing Firebase user for the email and creates nothing", async () => {
      const calls: string[] = [];
      const fetchImpl = google((url) => {
        calls.push(url);
        return Response.json({ users: [{ localId: "fb-existing" }] });
      });
      const { app, db } = makeApp(fetchImpl as unknown as typeof fetch);
      const cookie = await verifiedSession(app, db);
      const res = await app.request(
        "/api/firebase-token",
        json({ projectId: "lifesmart-home" }, HOME, cookie),
        env,
      );
      expect(((await res.json()) as { uid: string }).uid).toBe("fb-existing");
      expect(calls.some((u) => u.endsWith("/accounts"))).toBe(false);
    });

    it("still mints a token when creating the Firebase user fails", async () => {
      const fetchImpl = google((url) =>
        url.endsWith(":lookup")
          ? Response.json({})
          : Response.json({ error: { message: "PERMISSION_DENIED" } }, { status: 403 }),
      );
      const { app, db } = makeApp(fetchImpl as unknown as typeof fetch);
      const cookie = await verifiedSession(app, db);
      const res = await app.request(
        "/api/firebase-token",
        json({ projectId: "lifesmart-home" }, HOME, cookie),
        env,
      );
      expect(res.status).toBe(200);
    });
  });
});
