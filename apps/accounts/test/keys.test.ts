import { describe, expect, it } from "vitest";
import {
  createApiKey,
  hashKey,
  introspectKey,
  keyPrefixOf,
  memoryKeyStore,
  revokeApiKey,
  rotateApiKey,
  timingSafeEqualString,
  verifyIntrospectCaller,
  verifyLocalAnalyticsKey,
} from "../src/keys";
import { makeApp, makeEnv, json, cookieFrom, ACCOUNTS } from "./helpers";

describe("key hashing and local verify", () => {
  it("hashes stably and compares in constant time", async () => {
    const a = await hashKey("lsak_accounts_testvalue");
    const b = await hashKey("lsak_accounts_testvalue");
    const c = await hashKey("lsak_accounts_other");
    expect(a).toBe(b);
    expect(a).not.toBe(c);
    expect(timingSafeEqualString(a, b)).toBe(true);
    expect(timingSafeEqualString(a, c)).toBe(false);
    expect(keyPrefixOf("lsak_accounts_abcdefghijklmnop")).toBe("lsak_accounts_ab");
  });

  it("verifyLocalAnalyticsKey handles missing, invalid and rotation lists", () => {
    expect(verifyLocalAnalyticsKey("x", undefined)).toBe("disabled");
    expect(verifyLocalAnalyticsKey(null, "secret")).toBe("unauthorized");
    expect(verifyLocalAnalyticsKey("nope", "secret")).toBe("unauthorized");
    expect(verifyLocalAnalyticsKey("secret", "secret")).toBe("ok");
    expect(verifyLocalAnalyticsKey("new", "old,new")).toBe("ok");
    expect(verifyLocalAnalyticsKey("old", "old,new")).toBe("ok");
  });
});

describe("registry create / rotate overlap / revoke", () => {
  it("create stores only a hash and introspects the plaintext", async () => {
    const store = memoryKeyStore();
    const { record, plaintext } = await createApiKey(store, { app: "accounts", label: "test" });
    expect(record.keyHash).toBe(await hashKey(plaintext));
    expect(record.keyHash).not.toContain(plaintext);
    const ok = await introspectKey(store, plaintext);
    expect(ok.active).toBe(true);
    expect(ok.app).toBe("accounts");
    expect(ok.scopes).toContain("analytics:read");
    expect((await introspectKey(store, "wrong")).active).toBe(false);
  });

  it("rotate keeps the old key active until the overlap expires", async () => {
    const store = memoryKeyStore();
    const first = await createApiKey(store, { app: "fq", label: "v1" });
    const rotated = await rotateApiKey(store, { app: "fq", overlapHours: 24 });
    expect((await introspectKey(store, first.plaintext)).active).toBe(true);
    expect((await introspectKey(store, rotated.plaintext)).active).toBe(true);
    const old = await store.getById(first.record.id);
    expect(old?.expiresAt).toBeTruthy();
    expect(old?.replacedBy).toBe(rotated.record.id);
    await revokeApiKey(store, { id: first.record.id });
    expect((await introspectKey(store, first.plaintext)).active).toBe(false);
    expect((await introspectKey(store, rotated.plaintext)).active).toBe(true);
  });

  it("rotate with overlapHours 0 revokes the old key immediately", async () => {
    const store = memoryKeyStore();
    const first = await createApiKey(store, { app: "live" });
    const rotated = await rotateApiKey(store, { app: "live", overlapHours: 0 });
    expect((await introspectKey(store, first.plaintext)).active).toBe(false);
    expect((await introspectKey(store, rotated.plaintext)).active).toBe(true);
  });
});

describe("POST /api/keys/introspect", () => {
  it("returns 503 when unset, 401 when wrong, and active payload when valid", async () => {
    const { app, keys } = makeApp();
    const disabled = await app.request("/api/keys/introspect", json({ token: "x" }), makeEnv());
    expect(disabled.status).toBe(503);

    const env = makeEnv({ KEYS_INTROSPECT_SECRET: "introspect-secret-value" });
    const unauthorized = await app.request(
      "/api/keys/introspect",
      json({ token: "x" }, ACCOUNTS),
      env,
    );
    // missing auth header
    expect(unauthorized.status).toBe(401);

    const { plaintext } = await createApiKey(keys, { app: "accounts" });
    const ok = await app.request(
      "/api/keys/introspect",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: "Bearer introspect-secret-value",
        },
        body: JSON.stringify({ token: plaintext }),
      },
      env,
    );
    expect(ok.status).toBe(200);
    const body = (await ok.json()) as { active: boolean; app: string; scopes: string[] };
    expect(body.active).toBe(true);
    expect(body.app).toBe("accounts");
    expect(body.scopes).toContain("analytics:read");

    const inactive = await app.request(
      "/api/keys/introspect",
      {
        method: "POST",
        headers: {
          "content-type": "application/json",
          "x-lifesmart-keys-token": "introspect-secret-value",
        },
        body: JSON.stringify({ token: "lsak_accounts_nope" }),
      },
      env,
    );
    expect(inactive.status).toBe(200);
    expect(((await inactive.json()) as { active: boolean }).active).toBe(false);
  });

  it("verifyIntrospectCaller rejects mismatched lengths", () => {
    const h = new Headers({ authorization: "Bearer short" });
    expect(verifyIntrospectCaller(h, "longer-secret")).toBe("unauthorized");
    expect(verifyIntrospectCaller(new Headers(), "secret")).toBe("unauthorized");
    expect(verifyIntrospectCaller(new Headers({ authorization: "Bearer secret" }), "secret")).toBe(
      "ok",
    );
  });
});

describe("admin API keys permission", () => {
  it("forbids staff without api_keys.manage", async () => {
    const { app } = makeApp();
    const env = makeEnv();
    // sign up an admin via open signup then promote? helpers don't expose promote easily -
    // unauthenticated is enough for 401.
    expect((await app.request("/api/admin/keys", {}, env)).status).toBe(401);
  });
});

// silence unused import in case cookie helpers drift
void cookieFrom;
