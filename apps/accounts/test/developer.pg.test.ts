import { createHash, randomBytes } from "node:crypto";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createAccountsServer,
  type LogoutMessage,
  verifyWebhook,
} from "../../../packages/auth-server/src/index";
import { requireAccount } from "../../../packages/auth-server/src/hono";
import { warnKeysEnding } from "../src/developer/alerts";
import { deliverWebhooks, MAX_ATTEMPTS } from "../src/developer/webhooks";
import { hashClientSecret } from "../src/oidc";
import { purgeExpiredData } from "../src/retention";
import { ACCOUNTS, json } from "./helpers";
import { usePgApp } from "./pg";

const t = usePgApp({ KEYS_INTROSPECT_SECRET: "introspect-secret-value" });
const body = async <T = Record<string, never>>(res: Response) => (await res.json()) as T;
const deps = () => ({ sql: t.sql, env: t.env, access: t.access(), fetch: t.fetch });
/** The app under test, as a network the SDK can call. */
const viaApp = ((input: string | URL | Request, init?: RequestInit) => {
  const url = new URL(String(input instanceof Request ? input.url : input));
  return t.request(url.pathname + url.search, input instanceof Request ? input : init);
}) as typeof fetch;
const sdk = (clientId?: string) =>
  createAccountsServer({ accounts: ACCOUNTS, clientId, fetch: viaApp });
type Person = Awaited<ReturnType<typeof t.person>>;

// ---- Signing in to a connected app

const APP = "https://app.example";
async function addClient(id: string) {
  await t.sql.query(
    `INSERT INTO oauth_client (id, client_id, client_secret, name, redirect_uris, scopes,
       skip_consent, token_endpoint_auth_method, grant_types, response_types,
       backchannel_logout_uri, enable_end_session, created_at, updated_at)
     VALUES ($1, $1, $2, $1, $3::text[], $4::text[], true, 'client_secret_basic',
       ARRAY['authorization_code','refresh_token'], ARRAY['code'], $5, true, now(), now())`,
    [
      id,
      await hashClientSecret("secret"),
      [`${APP}/${id}/callback`],
      ["openid", "profile", "email", "permissions", "offline_access"],
      `${APP}/${id}/logout`,
    ],
  );
}
async function signInTo(id: string, person: Person) {
  const verifier = randomBytes(32).toString("base64url");
  const redirect_uri = `${APP}/${id}/callback`;
  const query = new URLSearchParams({
    response_type: "code",
    client_id: id,
    redirect_uri,
    scope: "openid profile email permissions",
    state: "s",
    nonce: "n-1",
    code_challenge: createHash("sha256").update(verifier).digest("base64url"),
    code_challenge_method: "S256",
  });
  const back = await person.get(`/api/auth/oauth2/authorize?${query}`);
  const code = new URL(back.headers.get("location")!).searchParams.get("code")!;
  const res = await t.request("/api/auth/oauth2/token", {
    method: "POST",
    headers: {
      "content-type": "application/x-www-form-urlencoded",
      authorization: `Basic ${btoa(`${id}:secret`)}`,
    },
    body: new URLSearchParams({
      grant_type: "authorization_code",
      code,
      redirect_uri,
      code_verifier: verifier,
    }),
  });
  expect(res.status).toBe(200);
  return (await res.json()) as { id_token: string };
}

/** Collects the sign-out messages accounts sends, checked the way an app would check them. */
function listen() {
  const heard: (LogoutMessage & { app: string })[] = [];
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const app = new URL(url).pathname.split("/")[1]!;
    const request = new Request(url, { method: "POST", body: String(init.body) });
    heard.push({ app, ...(await sdk(app).verifyLogout(request)) });
    return new Response(null, { status: 200 });
  });
  return heard;
}

describe("signing out of connected apps", () => {
  afterEach(() => vi.unstubAllGlobals());

  const setup = async () => {
    await addClient("quiz");
    await addClient("networth");
    const boss = await t.person("boss@example.com", { roles: ["owner"] });
    const sam = await t.person("sam@example.com");
    const quiz = await signInTo("quiz", sam);
    await signInTo("networth", sam);
    return { boss, sam, quiz, heard: listen() };
  };

  it("tells every app when the person signs out, naming the session they know", async () => {
    const { sam, quiz, heard } = await setup();
    const account = await sdk("quiz").verifyIdToken(quiz.id_token, { nonce: "n-1" });
    expect(account).toMatchObject({ id: sam.id, email: "sam@example.com", principal: "employee" });
    await sam.post("/api/auth/sign-out");
    await vi.waitFor(() => expect(heard).toHaveLength(2));
    expect(heard.map((h) => h.app).sort()).toEqual(["networth", "quiz"]);
    expect(heard.every((h) => h.accountId === sam.id)).toBe(true);
    expect(heard.every((h) => h.sessionId === account.sessionId)).toBe(true);
  });

  it("tells them when the account is disabled", async () => {
    const { boss, sam, heard } = await setup();
    const res = await boss.post(`/api/admin/users/${sam.id}/disable`, { reason: "Left" });
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(heard).toHaveLength(2));
  });

  it("tells them when staff sign someone out everywhere", async () => {
    const { boss, sam, heard } = await setup();
    const res = await boss.post(`/api/admin/users/${sam.id}/sessions/revoke-all`);
    expect(res.status).toBe(200);
    await vi.waitFor(() => expect(heard).toHaveLength(2));
  });

  it("tells them when the person signs out their other devices", async () => {
    const { sam, heard } = await setup();
    const again = await t.request(
      "/api/auth/sign-in/email",
      json({ email: sam.email, password: sam.password }),
    );
    const cookie = again.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");
    const res = await t.request("/api/me/sessions/revoke-others", json({}, ACCOUNTS, cookie));
    expect(await body(res)).toMatchObject({ count: 1 });
    await vi.waitFor(() => expect(heard).toHaveLength(2));
  });

  it("still knows which apps to tell after their tokens have run out", async () => {
    const { sam, heard } = await setup();
    await t.sql.query(`UPDATE oauth_access_token SET expires_at = now() - interval '20 days'`);
    await purgeExpiredData(t.sql);
    await sam.post("/api/auth/sign-out");
    await vi.waitFor(() => expect(heard).toHaveLength(2));
  });

  it("does not take an ID token, or another app's message, for a sign-out", async () => {
    await addClient("quiz");
    const sam = await t.person("sam@example.com");
    const { id_token } = await signInTo("quiz", sam);
    await expect(sdk("quiz").verifyLogout(id_token)).rejects.toMatchObject({ code: "BAD_TOKEN" });
    await expect(sdk("other").verifyIdToken(id_token)).rejects.toMatchObject({ status: 401 });
    await expect(sdk("quiz").verifyIdToken(id_token, { nonce: "x" })).rejects.toThrow("different");
  });
});

describe("the SDK in an app that shares the cookie", () => {
  it("returns the person, sends nothing else, and notices a sign-out at once", async () => {
    const sam = await t.person("sam@example.com", { roles: ["staff"] });
    const seen: string[] = [];
    const accounts = createAccountsServer({
      accounts: ACCOUNTS,
      fetch: ((url: string, init: RequestInit) => {
        seen.push(new Headers(init.headers).get("cookie")!);
        return viaApp(url, init);
      }) as typeof fetch,
    });
    const headers = new Headers({ cookie: `app_session=private; ${sam.cookie}` });
    expect(await accounts.getAccount(headers)).toMatchObject({ id: sam.id, name: "sam" });
    expect(seen[0]).not.toContain("private");
    await sam.post("/api/auth/sign-out");
    expect(await accounts.getAccount(headers)).toBeNull();
    expect(await accounts.getAccount(new Headers())).toBeNull();
    expect(seen).toHaveLength(2);
  });

  it("calls the rest of the API with types", async () => {
    const sam = await t.person("sam@example.com", { roles: ["staff"] });
    const { data } = await sdk().api.GET("/api/profile/me", { headers: { cookie: sam.cookie } });
    expect(data?.profile.display_name).toBe("sam");
    const { error, response } = await sdk().api.GET("/api/me/flags", {});
    expect([error?.error, response.status]).toEqual(["UNAUTHENTICATED", 401]);
  });

  it("guards routes: sign in for pages, 401 and 403 for APIs", async () => {
    const sam = await t.person("sam@example.com", { roles: ["staff"] });
    const call = async (need: Parameters<typeof requireAccount>[1], headers: HeadersInit) => {
      const raw = new Request("https://quiz.example/report", { headers });
      let account: unknown;
      const res = await requireAccount(sdk(), need)(
        {
          req: { raw, url: raw.url },
          set: (_key, value) => (account = value),
          json: (data, status) => Response.json(data, { status }),
          redirect: (url) => Response.redirect(url),
        },
        async () => {},
      );
      return { res: res as Response | undefined, account };
    };
    const cookie = sam.cookie;
    expect((await call({}, { cookie })).account).toMatchObject({ id: sam.id });
    expect((await call({}, {})).res!.status).toBe(401);
    expect((await call({}, { accept: "text/html" })).res!.headers.get("location")).toBe(
      `${ACCOUNTS}/sign-in?redirect=${encodeURIComponent("https://quiz.example/report")}`,
    );
    expect((await call({ permission: "accounts.roles.manage" }, { cookie })).res!.status).toBe(403);
  });
});

// ---- API keys

describe("API key limits", () => {
  const make = async (boss: Person, more: object = {}) =>
    body<{ key: { id: string }; secret: string }>(
      await boss.post("/api/admin/keys", { app: "accounts", label: "Report", ...more }),
    );
  const check = (secret: string, more: object = {}) =>
    sdk().checkApiKey(secret, { secret: "introspect-secret-value", app: "accounts", ...more });

  it("refuses a key from the wrong network, and one that does not say where it is", async () => {
    const boss = await t.person("boss@example.com", { roles: ["owner"] });
    const { key, secret } = await make(boss, { networks: "203.0.113.0/24" });
    expect(await check(secret, { ip: "203.0.113.9" })).toMatchObject({ active: true });
    expect(await check(secret, { ip: "198.51.100.1" })).toMatchObject({ reason: "network" });
    expect(await check(secret)).toMatchObject({ active: false, reason: "network" });
    const seen = await body<{ uses: { outcome: string }[] }>(
      await boss.get(`/api/admin/keys/${key.id}`),
    );
    expect(seen.uses.map((u) => u.outcome)).toEqual(["network", "network", "ok"]);
  });

  it("stops at the limit for a minute, and records the path without its query", async () => {
    const boss = await t.person("boss@example.com", { roles: ["owner"] });
    const { key, secret } = await make(boss, { maxPerMinute: 2 });
    const results = [];
    for (let i = 0; i < 3; i++) {
      results.push(await check(secret, { endpoint: "GET /summary?email=a" }));
    }
    expect(results.map((r) => r.active)).toEqual([true, true, false]);
    expect(results[2]).toMatchObject({ reason: "rate", retry_after: expect.any(Number) });
    const [use] = await t.sql.query(`SELECT endpoint FROM api_key_use WHERE key_id = $1`, [key.id]);
    expect(use!.endpoint).toBe("GET /summary");
  });

  it("keeps limits when a key is replaced, and will not stretch the old one's end", async () => {
    const boss = await t.person("boss@example.com", { roles: ["owner"] });
    const { key } = await make(boss, { networks: "203.0.113.9", maxPerMinute: 5 });
    const next = await body<{ key: { maxPerMinute: number; allowedNetworks: string[] } }>(
      await boss.post(`/api/admin/keys/${key.id}/rotate`),
    );
    expect(next.key).toMatchObject({ maxPerMinute: 5, allowedNetworks: ["203.0.113.9"] });
    await boss.post(`/api/admin/keys/${key.id}/limits`, { expiresAt: "2099-01-01" });
    const [old] = await t.sql.query(
      `SELECT expires_at < now() + interval '25 hours' AS soon FROM api_keys WHERE id = $1`,
      [key.id],
    );
    expect(old!.soon).toBe(true);
  });

  it("refuses limits that make no sense", async () => {
    const boss = await t.person("boss@example.com", { roles: ["owner"] });
    for (const [field, value] of [
      ["networks", "0.0.0.0/0"],
      ["maxPerMinute", "0"],
      ["expiresAt", "2020-01-01"],
    ]) {
      const res = await boss.post("/api/admin/keys", {
        ...{ app: "accounts", label: "x" },
        [field!]: value,
      });
      expect(await body(res)).toMatchObject({ field });
    }
  });

  it("warns owners 14 and 3 days before a key ends, once each", async () => {
    const boss = await t.person("boss@example.com", { roles: ["owner"] });
    const { key } = await make(boss);
    t.mails.length = 0;
    const end = (days: number) =>
      t.sql.query(
        `UPDATE api_keys SET expires_at = date_trunc('day', now()) + $2::interval
        WHERE id = $1`,
        [key.id, `${days} days`],
      );
    await end(20);
    expect(await warnKeysEnding(deps())).toEqual({ sent: 0 });
    await end(10);
    expect(await warnKeysEnding(deps())).toEqual({ sent: 1 });
    expect(await warnKeysEnding(deps())).toEqual({ sent: 0 });
    await end(2);
    expect(await warnKeysEnding(deps())).toEqual({ sent: 1 });
    expect(t.mails.map((m) => m.to)).toEqual([boss.email, boss.email]);
  });
});

// ---- Webhooks

describe("webhooks", () => {
  const HOOK = "https://app.example/hooks";
  const listenFor = async (events: string[]) => {
    const boss = await t.person("boss@example.com", { roles: ["owner"] });
    const res = await boss.post("/api/admin/webhooks", { name: "App", url: HOOK, events });
    const made = await body<{ id: string; secret: string }>(res);
    const got: { type: string; id: string; data: Record<string, string> }[] = [];
    let status = 200;
    t.onFetch((url, init) => (url === HOOK ? receive(url, init) : null));
    const receive = async (url: string, init?: RequestInit) => {
      const request = new Request(url, init);
      if (status === 200) got.push(await verifyWebhook(request, made.secret));
      return new Response(null, { status });
    };
    const answer = (n: number) => (status = n);
    return { boss, got, answer, ...made };
  };
  const waitingNow = () => t.sql.query(`UPDATE webhook_delivery SET next_at = now()`);

  it("sends signed messages as things happen, with ids and no personal data", async () => {
    const { boss, got } = await listenFor(["user.created", "user.roles_changed", "user.disabled"]);
    const sam = await t.person("sam@example.com");
    await vi.waitFor(() => expect(got).toHaveLength(1));
    expect(got[0]).toMatchObject({ type: "user.created", data: { userId: sam.id } });
    await boss.post(`/api/admin/users/${sam.id}/roles`, { accessLevel: "staff" });
    await boss.post(`/api/admin/users/${sam.id}/disable`, { reason: "Left" });
    await vi.waitFor(() =>
      expect(new Set(got.map((g) => g.type))).toEqual(
        new Set(["user.created", "user.roles_changed", "user.disabled"]),
      ),
    );
    expect(JSON.stringify(got)).not.toContain("sam@");
  });

  it("notices a change made straight in the database, and only what was asked for", async () => {
    const { got } = await listenFor(["organisation.tool_changed"]);
    await t.sql.query(
      `INSERT INTO organisation_entitlement (organisation_id, tool_id) VALUES ('org_lifesmart', 'live')`,
    );
    await t.sql.query(`UPDATE organisation_entitlement SET updated_at = now()`);
    await deliverWebhooks(deps());
    expect(got.map((g) => g.data)).toEqual([
      { organisationId: "org_lifesmart", toolId: "live", status: "active" },
    ]);
  });

  it("writes nothing when nobody is listening", async () => {
    await t.person("sam@example.com");
    expect(await t.sql.query(`SELECT 1 FROM webhook_event`)).toEqual([]);
  });

  it("tries again with the same id, gives up, tells owners, and can be sent again", async () => {
    const { boss, got, answer, id } = await listenFor(["user.enabled"]);
    answer(500);
    await boss.post(`/api/admin/webhooks/${id}/test`);
    for (let i = 1; i < MAX_ATTEMPTS; i++) {
      await waitingNow();
      await deliverWebhooks(deps());
    }
    const [row] = await t.sql.query(`SELECT id, status, attempts, error FROM webhook_delivery`);
    expect(row).toMatchObject({
      status: "failed",
      attempts: MAX_ATTEMPTS,
      error: "Answered 500",
    });
    expect(t.mails.filter((m) => /not getting our updates/.test(m.subject))).toHaveLength(1);
    answer(200);
    const again = await boss.post(`/api/admin/webhooks/${id}/deliveries/${String(row!.id)}/replay`);
    expect(await body(again)).toMatchObject({ said: "Delivered." });
    expect(got).toHaveLength(1);
  });

  it("does not send one delivery twice when two workers run at once", async () => {
    const { got } = await listenFor(["user.deleted"]);
    await t.sql.query(`SELECT webhook_emit('user.deleted', '{"userId": "gone"}')`);
    await Promise.all([deliverWebhooks(deps()), deliverWebhooks(deps())]);
    expect(got).toHaveLength(1);
  });

  it("refuses a changed body, an old message and a wrong secret", async () => {
    const { got, secret, boss, id } = await listenFor(["user.deleted"]);
    await boss.post(`/api/admin/webhooks/${id}/test`);
    expect(got).toHaveLength(1);
    const sent = t.requests.find((r) => r.url === HOOK)!.init!;
    const make = (text = String(sent.body)) =>
      new Request(HOOK, { method: "POST", headers: sent.headers, body: text });
    await expect(verifyWebhook(make(), secret)).resolves.toMatchObject({ type: "test" });
    await expect(verifyWebhook(make('{"type":"x"}'), secret)).rejects.toThrow("does not match");
    await expect(verifyWebhook(make(), secret, Date.now() + 600_000)).rejects.toThrow("too old");
    await expect(verifyWebhook(make(), `whsec_${btoa("other")}`)).rejects.toThrow("not match");
    const [stored] = await t.sql.query(`SELECT secret FROM webhook_endpoint`);
    expect(String(stored!.secret)).not.toContain(secret.slice(6));
  });

  it("needs https and at least one event", async () => {
    const boss = await t.person("boss@example.com", { roles: ["owner"] });
    const make = (more: object) =>
      boss.post("/api/admin/webhooks", { name: "a", url: HOOK, events: ["user.created"], ...more });
    expect(await body(await make({ url: "http://app.example" }))).toMatchObject({ field: "url" });
    expect(await body(await make({ events: ["nope"] }))).toMatchObject({ field: "events" });
    const sam = await t.person("sam@example.com", { roles: ["staff"] });
    expect((await sam.get("/api/admin/webhooks")).status).toBe(403);
  });
});
