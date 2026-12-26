import { ALWAYS_OWNER_EMAILS } from "../../../packages/permissions/src/index";
import { beforeEach, describe, expect, it } from "vitest";
import { exampleInput } from "../src/mcp/schema";
import { REGISTRY } from "../src/mcp/registry";
import { MCP_DEVELOPER_EMAIL } from "../src/mcp/guard";
import type { Endpoint, Input } from "../src/mcp/types";
import { ACCOUNTS } from "./helpers";
import { usePgApp } from "./pg";

const t = usePgApp();
const DEV = ALWAYS_OWNER_EMAILS[0];
type Person = Awaited<ReturnType<typeof t.person>>;
// Answers of every shape: the tests say what they expect of each.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Body = Record<string, any>;

let dev: Person;
beforeEach(async () => {
  dev = await t.person(DEV, { name: "Dev", roles: ["owner"] });
  await t.sql.query(`UPDATE "user" SET email_verified = true`);
});

async function token(scopes = ["read", "write", "destructive"], who = dev) {
  const res = await who.post("/api/mcp/tokens", { name: "Test", scopes });
  const body = (await res.json()) as Body;
  if (res.status !== 201) throw new Error(`${res.status} ${JSON.stringify(body)}`);
  return { secret: String(body.secret), id: String(body.token.id) };
}
const bearer = (secret: string, more: Record<string, string> = {}) => ({
  headers: { authorization: `Bearer ${secret}`, ...more },
});
async function get(path: string, secret: string, headers = {}) {
  const res = await t.request(`/api/mcp/v1${path}`, bearer(secret, headers));
  return {
    status: res.status,
    headers: res.headers,
    body: (await res.json().catch(() => null)) as Body,
  };
}
async function post(path: string, secret: string, body: unknown = {}) {
  const res = await t.request(`/api/mcp/v1${path}`, {
    method: "POST",
    body: JSON.stringify(body),
    ...bearer(secret, { "content-type": "application/json" }),
  });
  return { status: res.status, headers: res.headers, body: (await res.json()) as Body };
}
async function rpc(secret: string, method: string, params: unknown = {}, query = "") {
  const res = await t.request(`/api/mcp${query}`, {
    method: "POST",
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
    ...bearer(secret, { "content-type": "application/json" }),
  });
  return { status: res.status, body: (await res.json()) as Body };
}
const audit = (action: string) =>
  t.sql.query(`SELECT actor_email, target, detail FROM audit_log WHERE action = $1 ORDER BY seq`, [
    action,
  ]);
/** The limits are tested once, below. Elsewhere they only get in the way. */
const forget = () => t.sql.query("DELETE FROM rate_counter");

describe("the owner lock", () => {
  it("is the first permanent owner, and nobody else", async () => {
    expect(MCP_DEVELOPER_EMAIL).toBe(DEV);
    expect(DEV).toBe(DEV.trim().toLowerCase());
    // The first permanent owner's account is a personal one. The others are at LifeSmart.
    expect(DEV.endsWith("@lifesmartfinance.com")).toBe(false);
  });

  it("lets the developer in, however the address is written", async () => {
    const { secret } = await token();
    await t.sql.query(`UPDATE "user" SET email = $2 WHERE id = $1`, [
      dev.id,
      ` ${DEV.toUpperCase()} `,
    ]);
    expect((await get("/whoami", secret)).status).toBe(200);
  });

  it("refuses every other admin, everywhere, and writes it down", async () => {
    const other = await t.person(ALWAYS_OWNER_EMAILS[1]!, { roles: ["owner"] });
    await t.sql.query(`UPDATE "user" SET email_verified = true`);
    const tries = [
      () => other.get("/api/mcp/tokens"),
      () => other.post("/api/mcp/tokens", { name: "x", scopes: ["read"] }),
      () => other.post("/api/mcp/tokens/abc/rotate"),
      () => other.post("/api/mcp/tokens/abc/revoke"),
      () => other.post("/api/mcp/tokens/abc/secret"),
      () => other.post("/api/mcp/tokens/abc/settings"),
      () => other.post("/api/mcp/tokens/abc/expiry"),
      () => other.post("/api/mcp/tokens/abc/delete"),
      () => other.get("/api/mcp/openapi.json"),
    ];
    for (const attempt of tries) {
      const res = await attempt();
      expect(res.status).toBe(403);
      expect(await res.json()).toMatchObject({ error: "mcp_developer_only" });
    }
    const denied = await audit("mcp.denied");
    expect(denied).toHaveLength(tries.length);
    expect(denied[0]!.actor_email).toBe(other.email);
  });

  it("refuses a token that belongs to anybody else", async () => {
    const other = await t.person("head@example.com", { roles: ["owner"] });
    await t.sql.query(`UPDATE "user" SET email_verified = true`);
    const { secret, id } = await token();
    await t.sql.query("UPDATE mcp_token SET user_id = $2 WHERE id = $1", [id, other.id]);
    expect(await get("/whoami", secret)).toMatchObject({
      status: 403,
      body: { error: "mcp_developer_only" },
    });
  });

  it("ignores an address sent in a header, the query or the body", async () => {
    const other = await t.person("teacher@example.com");
    const claims = {
      "x-user-email": DEV,
      "x-forwarded-email": DEV,
      "cf-access-authenticated-user-email": DEV,
    };
    const query = `?email=${encodeURIComponent(DEV)}`;
    const asked = await t.request(`/api/mcp/tokens${query}`, {
      method: "POST",
      body: JSON.stringify({ name: "x", scopes: ["read"], email: DEV, user: { email: DEV } }),
      headers: {
        ...claims,
        cookie: other.cookie,
        origin: ACCOUNTS,
        "content-type": "application/json",
      },
    });
    expect(asked.status).toBe(403);
    const bare = await t.request(`/api/mcp/v1/whoami${query}`, { headers: claims });
    expect(bare.status).toBe(401);
  });

  it.each([
    ["unverified", `UPDATE "user" SET email_verified = false WHERE id = $1`],
    ["disabled", `UPDATE "user" SET banned = true WHERE id = $1`],
    ["given another address", `UPDATE "user" SET email = 'someone@example.com' WHERE id = $1`],
  ])("stops a live token the moment the account is %s", async (_, change) => {
    const { secret } = await token();
    expect((await get("/whoami", secret)).status).toBe(200);
    await t.sql.query(change, [dev.id]);
    const refused = await get("/whoami", secret);
    expect(refused).toMatchObject({ status: 403, body: { error: "mcp_developer_only" } });
    expect((await rpc(secret, "tools/list")).status).toBe(403);
    expect((await audit("mcp.denied")).length).toBeGreaterThan(0);
  });

  it("does not let a web page on another site use a token", async () => {
    const { secret } = await token();
    expect((await get("/whoami", secret, { origin: "https://evil.example" })).status).toBe(403);
  });
});

describe("tokens", () => {
  it("shows the token once and keeps only a hash", async () => {
    const { secret, id } = await token();
    expect(secret).toMatch(/^lsmcp_/);
    const stored = JSON.stringify(await t.sql.query("SELECT * FROM mcp_token"));
    expect(stored).not.toContain(secret);
    expect(stored).toContain(id);
    const list = JSON.stringify(await (await dev.get("/api/mcp/tokens")).json());
    expect(list).not.toContain(secret);
    expect(list).not.toMatch(/hash/i);
    const log = JSON.stringify(await t.sql.query("SELECT * FROM audit_log"));
    expect(log).not.toContain(secret);
    expect(await audit("mcp.token_created")).toHaveLength(1);
  });

  it("stops at once when revoked", async () => {
    const { secret, id } = await token();
    expect((await dev.post(`/api/mcp/tokens/${id}/revoke`)).status).toBe(200);
    expect(await get("/whoami", secret)).toMatchObject({
      status: 401,
      body: { error: "invalid_token" },
    });
    expect(await audit("mcp.token_revoked")).toHaveLength(1);
  });

  it("stops when its time is up", async () => {
    const { secret, id } = await token();
    await t.sql.query(
      "UPDATE mcp_token SET expires_at = now() - interval '1 second' WHERE id = $1",
      [id],
    );
    expect((await get("/whoami", secret)).status).toBe(401);
  });

  it("swaps an old one for a new one", async () => {
    const old = await token(["read"]);
    const res = await dev.post(`/api/mcp/tokens/${old.id}/rotate`);
    const { secret, token: made } = (await res.json()) as Body;
    expect(made.scopes).toEqual(["read"]);
    expect((await get("/whoami", old.secret)).status).toBe(401);
    expect((await get("/whoami", secret)).status).toBe(200);
  });

  it("needs a fresh proof of who you are to make one", async () => {
    await t.sql.query(`UPDATE "session" SET created_at = now() - interval '2 days'`);
    const res = await dev.post("/api/mcp/tokens", { name: "x", scopes: ["read"] });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ error: "STEP_UP_REQUIRED" });
  });

  it.each([
    [{ name: "", scopes: ["read"] }],
    [{ name: "x", scopes: [] }],
    [{ name: "x", scopes: ["everything"] }],
    [{ name: "x", scopes: ["read"], days: 0 }],
    [{ name: "x", scopes: ["read"], days: 91 }],
  ])("refuses %j", async (body) => {
    expect((await dev.post("/api/mcp/tokens", body)).status).toBe(400);
  });

  it("cannot be used to manage tokens, or the ordinary site", async () => {
    const { secret } = await token();
    for (const path of ["/api/mcp/tokens", "/api/admin/me", "/api/me/sessions"]) {
      expect((await t.request(path, bearer(secret))).status, path).toBe(401);
    }
    const made = await t.request("/api/mcp/tokens", {
      method: "POST",
      body: "{}",
      ...bearer(secret, { origin: ACCOUNTS, "content-type": "application/json" }),
    });
    expect(made.status).toBe(401);
  });

  it("does only what its scopes say", async () => {
    const { secret } = await token(["read"]);
    expect(
      await post("/domains", secret, { domain: "x.com", confirm: true, reason: "testing it" }),
    ).toMatchObject({
      status: 403,
      body: { error: "missing_scope", need: "destructive" },
    });
    expect((await audit("mcp.call")).at(-1)).toMatchObject({ detail: { error: "missing_scope" } });
  });

  it("can be made to last forever, and its end can be changed later", async () => {
    const made = await dev.post("/api/mcp/tokens", {
      name: "Forever",
      scopes: ["read"],
      days: null,
    });
    expect(made.status).toBe(201);
    const { secret, token: created } = (await made.json()) as Body;
    expect(created.expiresAt).toBeNull();
    expect((await get("/whoami", secret)).body.token.expiresAt).toBeNull();

    const timed = await dev.post(`/api/mcp/tokens/${created.id}/expiry`, { days: 7 });
    expect(timed.status).toBe(200);
    const timedBody = (await timed.json()) as Body;
    expect(timedBody.token.expiresAt).toBeTruthy();
    expect(new Date(timedBody.token.expiresAt).getTime()).toBeGreaterThan(Date.now());

    const endless = await dev.post(`/api/mcp/tokens/${created.id}/expiry`, { days: null });
    expect(endless.status).toBe(200);
    expect(((await endless.json()) as Body).token.expiresAt).toBeNull();

    const refused = await dev.post(`/api/mcp/tokens/${created.id}/expiry`, { days: 91 });
    expect(refused.status).toBe(400);
  });

  it("can be copied later, while old tokens without a sealed copy say so", async () => {
    const { secret, id } = await token();
    const copied = await dev.post(`/api/mcp/tokens/${id}/secret`);
    expect(copied.status).toBe(200);
    expect(((await copied.json()) as Body).secret).toBe(secret);
    expect(await audit("mcp.token_secret")).toHaveLength(1);

    await t.sql.query("UPDATE mcp_token SET secret = NULL WHERE id = $1", [id]);
    const old = await dev.post(`/api/mcp/tokens/${id}/secret`);
    expect(old.status).toBe(409);
    expect(((await old.json()) as Body).error).toBe("NOT_COPYABLE");
  });

  it("can be limited to specific endpoints and its permissions can be changed later", async () => {
    const made = await dev.post("/api/mcp/tokens", {
      name: "Limited",
      scopes: ["read"],
      permissions: ["admin_users_list"],
    });
    expect(made.status).toBe(201);
    const created = (await made.json()) as Body;
    expect(created.token.permissions).toEqual(["admin_users_list"]);
    const secret = String(created.secret);

    expect((await get("/users", secret)).status).toBe(200);
    expect(await get("/domains", secret)).toMatchObject({
      status: 403,
      body: { error: "endpoint_not_allowed" },
    });
    // Meta endpoints stay available so the program can still discover what it may call.
    expect((await get("/whoami", secret)).status).toBe(200);
    const tools = (await rpc(secret, "tools/list", {}, "?tools=all")).body.result.tools as Body[];
    const names = tools.map((tool) => String(tool.name));
    expect(names).toContain("admin_users_list");
    expect(names).not.toContain("admin_domains_list");
    expect(names).toContain("accounts_call_endpoint");

    const changed = await dev.post(`/api/mcp/tokens/${created.token.id}/settings`, {
      name: "Limited",
      scopes: ["read"],
      permissions: ["admin_domains_list"],
    });
    expect(changed.status).toBe(200);
    expect(((await changed.json()) as Body).token.permissions).toEqual(["admin_domains_list"]);
    expect((await get("/domains", secret)).status).toBe(200);
    expect(await get("/users", secret)).toMatchObject({
      status: 403,
      body: { error: "endpoint_not_allowed" },
    });

    const all = await dev.post(`/api/mcp/tokens/${created.token.id}/settings`, {
      name: "Limited",
      allPermissions: true,
    });
    expect(all.status).toBe(200);
    const allToken = ((await all.json()) as Body).token as Body;
    expect(allToken.scopes).toEqual(["read", "write", "destructive"]);
    expect(allToken.permissions).toEqual([]);
  });

  it("can be made with all permissions and refuses unknown endpoint names", async () => {
    const made = await dev.post("/api/mcp/tokens", {
      name: "Everything",
      allPermissions: true,
      days: null,
    });
    expect(made.status).toBe(201);
    const { token } = (await made.json()) as Body;
    expect(token.scopes).toEqual(["read", "write", "destructive"]);
    expect(token.permissions).toEqual([]);
    expect(token.expiresAt).toBeNull();

    expect(
      (
        await dev.post("/api/mcp/tokens", {
          name: "Typo",
          scopes: ["read"],
          permissions: ["not_a_real_endpoint"],
        })
      ).status,
    ).toBe(400);
  });

  it("can be renamed, have its scopes changed and be deleted after it ends", async () => {
    const { secret, id } = await token(["read"]);
    const changed = await dev.post(`/api/mcp/tokens/${id}/settings`, {
      name: "Renamed token",
      scopes: ["read", "write"],
    });
    expect(changed.status).toBe(200);
    expect(((await changed.json()) as Body).token).toMatchObject({
      name: "Renamed token",
      scopes: ["read", "write"],
    });

    // The new scope works straight away.
    expect((await post("/me/profile", secret, { timezone: "Europe/London" })).status).toBe(200);
    expect((await dev.post(`/api/mcp/tokens/${id}/delete`)).status).toBe(409);

    await dev.post(`/api/mcp/tokens/${id}/revoke`);
    expect((await dev.post(`/api/mcp/tokens/${id}/delete`)).status).toBe(200);
    expect(await t.sql.query("SELECT 1 FROM mcp_token WHERE id = $1", [id])).toEqual([]);
    expect(await audit("mcp.token_updated")).toHaveLength(1);
    expect(await audit("mcp.token_deleted")).toHaveLength(1);
  });

  it("records every request for the token's own analytics", async () => {
    const { secret, id } = await token(["read"]);
    expect((await get("/whoami", secret)).status).toBe(200);
    expect((await rpc(secret, "tools/list")).status).toBe(200);
    expect(
      (
        await rpc(secret, "tools/call", {
          name: "accounts_call_endpoint",
          arguments: { name: "me_profile_get", input: {} },
        })
      ).status,
    ).toBe(200);
    expect((await post("/domains", secret, { domain: "x.example.com" })).status).toBe(403);
    expect((await get("/whoami", "lsmcp_not_a_real_token")).status).toBe(401);

    const rows = await t.sql.query(
      `SELECT protocol, method, endpoint, status, outcome, error
       FROM mcp_request WHERE token_id = $1 ORDER BY id`,
      [id],
    );
    expect(rows.map((row) => ({ ...row }))).toEqual([
      {
        protocol: "http",
        method: "GET",
        endpoint: "accounts_whoami",
        status: 200,
        outcome: "ok",
        error: null,
      },
      {
        protocol: "mcp",
        method: "tools/list",
        endpoint: null,
        status: 200,
        outcome: "ok",
        error: null,
      },
      {
        protocol: "mcp",
        method: "tools/call",
        endpoint: "me_profile_get",
        status: 200,
        outcome: "ok",
        error: null,
      },
      {
        protocol: "http",
        method: "POST",
        endpoint: "admin_domains_add",
        status: 403,
        outcome: "error",
        error: "missing_scope",
      },
    ]);

    const list = (await (await dev.get("/api/mcp/tokens")).json()) as {
      tokens: { id: string; requestCount: number; failureCount: number }[];
    };
    expect(list.tokens.find((row) => row.id === id)).toMatchObject({
      requestCount: 4,
      failureCount: 1,
    });
  });
});

describe("the contract", () => {
  it("gives short pages that join up, and refuses long ones", async () => {
    for (let i = 0; i < 30; i++) {
      await t.sql.query(`INSERT INTO allowed_domain (domain, created_by) VALUES ($1, $2)`, [
        `d${String(i).padStart(2, "0")}.example.com`,
        dev.id,
      ]);
    }
    const { secret } = await token();
    const first = await get("/domains", secret);
    expect(first.body.items).toHaveLength(25);
    expect(first.body.hasMore).toBe(true);
    const second = await get(
      `/domains?cursor=${encodeURIComponent(first.body.nextCursor)}`,
      secret,
    );
    const all = [...first.body.items, ...second.body.items].map((d: Body) => d.domain);
    expect(new Set(all).size).toBe(all.length);
    expect(all.filter((d: string) => d.endsWith(".example.com"))).toHaveLength(30);
    expect(second.body).toMatchObject({ hasMore: false, nextCursor: null });
    expect(first.body).not.toHaveProperty("total");
    expect((await get("/domains?count=true&limit=1", secret)).body.total).toBe(all.length);
    for (const limit of ["0", "101", "-1", "ten"]) {
      expect(await get(`/domains?limit=${limit}`, secret), limit).toMatchObject({
        status: 400,
        body: { error: "invalid_input" },
      });
    }
    expect((await get("/domains?limit=100", secret)).status).toBe(200);
    expect((await get("/domains?cursor=nonsense", secret)).body.error).toBe("invalid_cursor");
  });

  it("gives only the fields asked for", async () => {
    const { secret } = await token();
    const { body } = await get("/users?fields=id,email", secret);
    expect(Object.keys(body.items[0]).sort()).toEqual(["email", "id"]);
    expect(await get("/users?fields=id,password_hash", secret)).toMatchObject({
      status: 400,
      body: { error: "unknown_field", unknown: ["password_hash"] },
    });
  });

  it("answers 304 when nothing changed", async () => {
    const { secret } = await token();
    const first = await get("/domains", secret);
    const etag = first.headers.get("etag")!;
    expect(etag).toMatch(/^"[0-9a-f]+"$/);
    expect((await get("/domains", secret, { "if-none-match": etag })).status).toBe(304);
    await t.sql.query(
      `INSERT INTO allowed_domain (domain, created_by) VALUES ('new.example.com', $1)`,
      [dev.id],
    );
    expect((await get("/domains", secret, { "if-none-match": etag })).status).toBe(200);
  });

  it("keeps dates within bounds", async () => {
    const { secret } = await token();
    expect(await get("/logs/audit?from=2020-01-01&to=2026-01-01", secret)).toMatchObject({
      status: 400,
      body: { error: "range_too_wide" },
    });
  });

  it("asks for confirm and a reason before anything dangerous", async () => {
    const { secret } = await token();
    const bare = await post("/domains", secret, { domain: "x.example.com" });
    expect(bare).toMatchObject({ status: 400, body: { error: "confirm_required" } });
    const silent = await post("/domains", secret, { domain: "x.example.com", confirm: true });
    expect(silent).toMatchObject({ status: 400, body: { error: "invalid_input" } });
    const done = await post("/domains", secret, {
      domain: "x.example.com",
      confirm: true,
      reason: "A new address for staff",
    });
    expect(done.status).toBe(200);
    expect(await audit("domain.added")).toMatchObject([{ actor_email: DEV }]);
    expect((await audit("mcp.call")).at(-1)).toMatchObject({
      target: "admin_domains_add",
      detail: { status: 200, reason: "A new address for staff" },
    });
  });

  it("slows a burst down and says for how long", async () => {
    const { secret } = await token();
    const statuses: number[] = [];
    let last: Awaited<ReturnType<typeof get>> | undefined;
    for (let i = 0; i < 40 && last?.status !== 429; i++) {
      last = await get("/whoami", secret);
      statuses.push(last.status);
    }
    expect(last).toMatchObject({ status: 429, body: { error: "rate_limited" } });
    expect(Number(last!.headers.get("retry-after"))).toBeGreaterThan(0);
    expect(statuses.filter((s) => s === 200).length).toBeGreaterThanOrEqual(25);
  });
});

describe("the MCP side", () => {
  it("says hello, lists its tools and calls one", async () => {
    const { secret } = await token();
    const hello = await rpc(secret, "initialize", {
      protocolVersion: "2025-06-18",
      capabilities: {},
    });
    expect(hello.body.result).toMatchObject({ capabilities: { tools: {} }, serverInfo: {} });
    const few = (await rpc(secret, "tools/list")).body.result.tools;
    expect(few.map((x: Body) => x.name).sort()).toEqual([
      "accounts_call_endpoint",
      "accounts_describe_endpoint",
      "accounts_health",
      "accounts_list_endpoints",
      "accounts_whoami",
    ]);
    const all = (await rpc(secret, "tools/list", {}, "?tools=all")).body.result.tools;
    expect(all.length).toBeGreaterThanOrEqual(REGISTRY.length);
    const called = await rpc(secret, "tools/call", {
      name: "accounts_call_endpoint",
      arguments: { name: "admin_users_list", input: { fields: ["email"] } },
    });
    expect(JSON.stringify(called.body)).toContain(DEV);
    const wrong = await rpc(secret, "tools/call", { name: "nothing_here", arguments: {} });
    expect(wrong.body.error ?? wrong.body.result.isError).toBeTruthy();
  });

  it("answers a GET with 405", async () => {
    expect((await t.request("/api/mcp")).status).toBe(405);
  });
});

/** Something real behind every id in the registry. */
async function world() {
  const q = t.sql.query;
  const pupil = await t.person("sam@example.com", { name: "Sam", roles: ["staff"] });
  await t.sql.query(`UPDATE "user" SET email_verified = true`);
  // Staff cannot be in a customer's organisation, so those endpoints need somebody else.
  const pupil2 = await t.person("teacher@example.com", { name: "Teacher" });
  await t.person("spare@example.com");
  const owner2 = await t.person("owner@example.com", { roles: ["owner"] });
  await q(`UPDATE "user" SET email_verified = true`);
  await q(
    `UPDATE "user" SET principal = 'external' WHERE email IN ('teacher@example.com', 'spare@example.com')`,
  );
  await q(
    `INSERT INTO passkey (id, public_key, user_id, credential_id, counter, device_type, backed_up) VALUES ('pk1', 'k', $1, 'cred1', 0, 'singleDevice', false)`,
    [owner2.id],
  );
  await q(`INSERT INTO role (id, name) VALUES ('helpers', 'Helpers')`);
  await q(
    `INSERT INTO saved_view (id, user_id, page, name, query) VALUES ('view1', $1, 'users', 'Mine', 'q=a')`,
    [dev.id],
  );
  await q(
    `INSERT INTO organisation (id, slug, name, kind) VALUES ('org1', 'org-1', 'Example School', 'school')`,
  );
  await q(
    `INSERT INTO organisation_member (organisation_id, user_id, role) VALUES ('org1', $1, 'owner'), ('org1', $2, 'member')`,
    [dev.id, pupil2.id],
  );
  await q(
    `INSERT INTO organisation_group (id, organisation_id, kind, name) VALUES ('grp1', 'org1', 'team', 'Maths')`,
  );
  await q(
    `INSERT INTO organisation_group_member (group_id, organisation_id, user_id) VALUES ('grp1', 'org1', $1)`,
    [pupil2.id],
  );
  await q(
    `INSERT INTO organisation_entitlement (organisation_id, tool_id, status) VALUES ('org1', 'live', 'active')`,
  );
  await q(
    `INSERT INTO organisation_domain (domain, organisation_id, token) VALUES ('school.example.com', 'org1', 'tok')`,
  );
  await q(
    `INSERT INTO organisation_request (id, organisation_id, kind, tool_id, created_by) VALUES ('oreq1', 'org1', 'tool', 'live', $1)`,
    [dev.id],
  );
  await q(
    `INSERT INTO access_request (id, user_id, app_id, app_name) VALUES ('areq1', $1, 'buzzer', 'Buzzer')`,
    [pupil.id],
  );
  await q(
    `INSERT INTO invite (id, email, token_hash, invited_by, expires_at) VALUES ('inv1', 'new@example.com', 'h1', $1, now() + interval '7 days')`,
    [dev.id],
  );
  await q(
    `INSERT INTO invite_link (id, token_hash, label, organisation_id, max_uses, expires_at, created_by) VALUES ('link1', 'h2', 'Staff room', 'org1', 5, now() + interval '7 days', $1)`,
    [dev.id],
  );
  await q(
    `INSERT INTO invite_template (id, name, access_level) VALUES ('tpl1', 'New intern', 'intern')`,
  );
  await q(
    `INSERT INTO api_keys (id, app, label, scopes, key_prefix, key_hash, created_by) VALUES ('key1', 'live', 'analytics', '{analytics:read}', 'ls_live_ab', 'h3', 'x')`,
  );
  await q(
    `INSERT INTO api_key_use (key_id, endpoint, ip, outcome) VALUES ('key1', '/x', '10.0.0.1', 'ok')`,
  );
  await q(
    `INSERT INTO webhook_endpoint (id, name, url, secret, events, created_by) VALUES ('hook1', 'Example', 'https://example.com/hook?key=hidden', 'sealed-secret', '{user.created}', $1)`,
    [dev.id],
  );
  await q(`INSERT INTO webhook_event (id, type, data) VALUES ('evt1', 'user.created', '{}')`);
  await q(
    `INSERT INTO webhook_delivery (id, endpoint_id, event_id) VALUES ('del1', 'hook1', 'evt1')`,
  );
  await q(
    `INSERT INTO oauth_client (id, client_id, client_secret, name, redirect_uris, created_at, updated_at) VALUES ('c1', 'client1', 'hashed-secret', 'Example app', '{https://example.com/cb}', now(), now())`,
  );
  await q(`INSERT INTO access_review (id, due_at) VALUES ('rev1', now() + interval '7 days')`);
  await q(
    `INSERT INTO access_review_item (review_id, user_id, name, email, level) VALUES ('rev1', $1, 'Sam', 'sam@example.com', 'staff')`,
    [pupil.id],
  );
  await q(
    `INSERT INTO email_log (id, to_email, from_email, subject, template, status) VALUES ('mail1', 'sam@example.com', 'x@example.com', 'Hello', 'verification', 'sent')`,
  );
  await q(
    `INSERT INTO notice (id, kind, message, audience) VALUES ('note1', 'info', 'Hello', 'everyone')`,
  );
  await q(`INSERT INTO feature_flag (key, description) VALUES ('new-home', 'The new home page')`);
  await q(
    `INSERT INTO billing_plan (id, name, price_id, tools, per_seat, self_serve, amount, currency, every) VALUES ('plan1', 'Live', 'price_1', '{live}', true, true, 1000, 'gbp', 'year')`,
  );
  await q(
    `INSERT INTO staff_note (id, entity, entity_id, body, author_id, author_email) VALUES ('n1', 'user', $1, 'Hi', $2, 'x'), ('n2', 'org', 'org1', 'Hi', $2, 'x')`,
    [pupil.id, dev.id],
  );
  await q(
    `INSERT INTO billing_subscription (id, organisation_id, status, items, collection, created_at, read_at) VALUES ('sub1', 'org1', 'active', '[{"id":"item1","planId":"plan1","seats":5}]', 'send_invoice', now(), now())`,
  );
  await q(
    `INSERT INTO billing_invoice (id, organisation_id, number, status, total, remaining, currency, collection, created_at, read_at) VALUES ('in1', 'org1', 'A-1', 'open', 1000, 1000, 'gbp', 'send_invoice', now(), now())`,
  );
  await q(
    `INSERT INTO support_request (id, user_id, email, topic, message) VALUES ('sup1', $1, 'sam@example.com', 'sign-in', 'I cannot sign in to it')`,
    [pupil.id],
  );
  await q(
    `INSERT INTO organisation_connection (id, organisation_id, kind, issuer, config, last_ok_at) VALUES ('con1', 'org1', 'oidc', 'https://idp.example.com', '{}', now())`,
  );
  await q(`INSERT INTO organisation_directory (organisation_id, source) VALUES ('org1', 'scim')`);
  await q(
    `INSERT INTO directory_group (id, organisation_id, external_id, name) VALUES ('dg1', 'org1', 'x1', 'Heads')`,
  );
  await q(
    `INSERT INTO account_deletion (user_id, token_hash, delete_after) VALUES ($1, 'h9', now() + interval '9 days')`,
    [pupil.id],
  );
  const [entry] = await q(`SELECT id FROM audit_log LIMIT 1`);
  const [device] = await q(`SELECT id FROM "session" WHERE user_id = $1`, [pupil.id]);
  return { pupil, member: pupil2, owner2, device: String(device!.id), entry: String(entry!.id) };
}

/** Where the made-up example would be refused for a good reason. */
const ALSO: Record<string, Input> = {
  orgs_members_add: { email: "spare@example.com" },
  invites_create: { email: "fresh@example.com" },
};
const OFF: [number, string] = [409, "Billing is off here. billing.pg.test.ts runs these routes."];
/** Changes that are right to refuse in this world, and why. Never a 500. */
const REFUSED: Record<string, [number, string]> = {
  admin_users_link_send: [400, "They have joined already."],
  orgs_domains_restore: [404, "Nothing was removed yet."],
  orgs_directory_read: [409, "This directory sends its list. There is nothing to read."],
  orgs_directory_answer: [409, "No list is waiting."],
  invites_restore: [404, "Nothing was taken back yet."],
  billing_start: OFF,
  billing_seats_set: OFF,
  billing_cancel: OFF,
  billing_refresh: OFF,
  billing_plans_add: OFF,
  governance_reviews_open: [409, "One is open already."],
  logs_emails_resend: [400, "That email was not an invitation."],
  me_sessions_rename: [404, "Not one of their devices."],
  me_sessions_revoke: [404, "Not one of their devices."],
  me_passkeys_rename: [404, "They have none."],
  me_connected_apps_revoke: [404, "They have none."],
  me_apps_request_access: [404, "No such app."],
  me_active_org_set: [400, "Staff do not switch organisation."],
  me_invites_accept: [404, "They have none."],
  me_invites_decline: [404, "They have none."],
  me_recovery_email_verify: [400, "A made-up code."],
  me_recovery_stop: [404, "None is under way."],
  me_delete: [409, "The site needs this account."],
  me_keep: [404, "They did not ask to be deleted."],
};

/** Changes that take away what others need, so they go last. */
const ENDS = /_(remove|delete|revoke|revoke_all|disable|suspend|end|stop|offboard)$/;

/** The real ids for an endpoint's address. The first pattern that fits wins. */
function ids(e: Endpoint, w: Awaited<ReturnType<typeof world>>): Input {
  const by: [RegExp, Input][] = [
    [/^\/orgs\/:id\/directory\/groups\/:group/, { id: "org1", group: "dg1", groupId: "grp1" }],
    [/^\/views/, { id: "view1" }],
    [/^\/governance\/emergency/, { userId: w.owner2.id }],
    [/^\/rbac\/roles\/:id\/delete/, { id: "helpers" }],
    [/^\/users\/bulk/, { ids: [w.pupil.id], action: "sign-out" }],
    [/^\/orgs\/requests/, { id: "oreq1" }],
    [/^\/orgs\/access-requests/, { id: "areq1" }],
    [
      /^\/(orgs|billing\/orgs)\/:id/,
      {
        id: "org1",
        group: "grp1",
        userId: w.member.id,
        user: w.member.id,
        userIds: [w.member.id],
        domain: "school.example.com",
        tool: "live",
        toolId: "live",
        noteId: "n2",
      },
    ],
    [/^\/(rbac\/)?users\/:id/, { id: w.pupil.id, noteId: "n1", sessionId: w.device }],
    [/^\/invites\/templates/, { id: "tpl1" }],
    [/^\/invites\/links/, { id: "link1" }],
    [/^\/invites\/:id/, { id: "inv1" }],
    [/^\/rbac\/roles/, { id: "staff" }],
    [/^\/developer\/keys/, { id: "key1" }],
    [/^\/developer\/webhooks/, { id: "hook1", delivery: "del1" }],
    [/^\/developer\/apps/, { id: "client1" }],
    [/^\/governance\/reviews/, { id: "rev1", userId: w.pupil.id }],
    [/^\/support/, { id: "sup1" }],
    [/^\/governance\/deletions/, { id: w.pupil.id }],
    [/^\/logs\/emails/, { id: "mail1" }],
    [/^\/logs\/audit/, { id: w.entry }],
    [/^\/site\/notices/, { id: "note1" }],
    [/^\/site\/emails/, { id: "verification" }],
    [/^\/billing\/plans/, { plan: "plan1" }],
  ];
  const found = by.find(([pattern]) => pattern.test(e.path))?.[1] ?? {};
  return Object.fromEntries(Object.entries(found).filter(([key]) => key in e.input.shape));
}

async function run(e: Endpoint, input: Input, secret: string) {
  let path = e.path;
  const rest: Input = {};
  for (const [key, value] of Object.entries(input)) {
    if (path.includes(`:${key}`)) path = path.replace(`:${key}`, encodeURIComponent(String(value)));
    else rest[key] = value;
  }
  if (e.method === "POST") return post(path, secret, rest);
  const params = new URLSearchParams(Object.entries(rest).map(([k, v]) => [k, String(v)]));
  return get(`${path}?${params}`, secret);
}

describe("every endpoint works", () => {
  it("answers each read from a real database, whole and with every filter", async () => {
    const w = await world();
    const { secret } = await token();
    const bad: string[] = [];
    for (const e of REGISTRY.filter((x) => x.kind === "read")) {
      await forget();
      const { fields: _, ...example } = exampleInput(e);
      const whole = await run(e, { ...example, ...ids(e, w) }, secret);
      if (whole.status !== 200) bad.push(`${e.name} ${whole.status} ${JSON.stringify(whole.body)}`);
      expect(JSON.stringify(whole.body), e.name).not.toMatch(/sealed-secret|hashed-secret|hidden/);
    }
    expect(bad).toEqual([]);
  }, 60_000);

  it("never fails inside on a change", async () => {
    const w = await world();
    const { secret } = await token();
    t.onFetch((url) =>
      url === "https://api.resend.com/emails" ? null : new Response("{}", { status: 503 }),
    );
    const said: string[] = [];
    const changes = REGISTRY.filter((x) => x.kind !== "read");
    const last = (e: Endpoint) =>
      e.name === "admin_users_sessions_revoke"
        ? -1
        : e.name === "admin_users_erase" || e.name === "orgs_suspend" || e.name.startsWith("me_")
          ? 2
          : ENDS.test(e.name)
            ? 1
            : 0;
    for (const [i, e] of [...changes].sort((a, b) => last(a) - last(b)).entries()) {
      await forget();
      // The site allows a person so many changes a minute, and counts them here.
      if (i % 15 === 0) await t.sql.query("TRUNCATE audit_log");
      const answer = await run(e, { ...exampleInput(e), ...ids(e, w), ...ALSO[e.name] }, secret);
      if (answer.status === (REFUSED[e.name]?.[0] ?? 200)) continue;
      said.push(`${e.name} ${answer.status} ${JSON.stringify(answer.body).slice(0, 140)}`);
    }
    expect(said).toEqual([]);
  }, 60_000);
});
