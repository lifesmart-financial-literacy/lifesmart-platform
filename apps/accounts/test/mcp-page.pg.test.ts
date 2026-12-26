import { beforeEach, describe, expect, it } from "vitest";
import { REGISTRY } from "../src/mcp/registry";
import { CATEGORIES } from "../src/mcp/types";
import { examplesFor, filterEndpoints } from "../src/pages/admin/mcp";
import { ALWAYS_OWNER_EMAILS } from "../../../packages/permissions/src/index";
import { ACCOUNTS } from "./helpers";
import { usePgApp } from "./pg";

const t = usePgApp();
let dev: Awaited<ReturnType<typeof t.person>>;
beforeEach(async () => {
  dev = await t.person(ALWAYS_OWNER_EMAILS[0], { name: "Dev", roles: ["owner"] });
  await t.sql.query(`UPDATE "user" SET email_verified = true`);
});
const open = async (path: string, who = dev) => {
  const res = await who.get(path);
  return { status: res.status, html: await res.text() };
};

describe("/admin/mcp", () => {
  it("lists every endpoint in the registry, and links to it", async () => {
    const { status, html } = await open("/admin/mcp");
    expect(status).toBe(200);
    const missing = REGISTRY.filter((e) => !html.includes(`href="/admin/mcp/${e.name}"`));
    expect(missing.map((e) => e.name)).toEqual([]);
    expect(html).toContain(`${REGISTRY.length} of ${REGISTRY.length} endpoints`);
  });

  it("has a page for every endpoint, with both examples and every way it fails", async () => {
    // Five at a time: there are over two hundred.
    const queue = [...REGISTRY];
    const bad: string[] = [];
    await Promise.all(
      Array.from({ length: 5 }, async () => {
        for (let e = queue.pop(); e; e = queue.pop()) {
          const { status, html } = await open(`/admin/mcp/${e.name}`);
          const whole =
            status === 200 &&
            ["curl ", "tools/call"].every((x) => html.includes(x)) &&
            html.includes(`<code>${e.name}</code>`) &&
            html.includes("rate_limited");
          if (!whole) bad.push(`${e.name} ${status}`);
        }
      }),
    );
    expect(bad).toEqual([]);
    expect((await open("/admin/mcp/not_a_tool")).status).toBe(404);
  }, 60_000);

  it("is a plain 404 for every other owner, with no link to it", async () => {
    const other = await t.person(ALWAYS_OWNER_EMAILS[1]!, { roles: ["owner"] });
    await t.sql.query(`UPDATE "user" SET email_verified = true`);
    for (const path of ["/admin/mcp", "/admin/mcp?tab=tokens", "/admin/mcp/admin_users_list"]) {
      const { status, html } = await open(path, other);
      expect(status, path).toBe(404);
      expect(html).not.toMatch(/Developer MCP|lsmcp_|Copy tool name/);
    }
    const pupil = await t.person("pupil@example.com");
    for (const who of [other, pupil]) {
      // Apart from the support reference, the same page as for an address nobody ever made.
      const plain = (html: string, path: string) =>
        html
          .replaceAll(path, "")
          .replaceAll(encodeURIComponent(path), "")
          .replace(/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}/g, "");
      const [mine, wrong] = [await open("/admin/mcp", who), await open("/admin/mcq", who)];
      expect(mine.status).toBe(404);
      expect(plain(mine.html, "/admin/mcp")).toBe(plain(wrong.html, "/admin/mcq"));
    }
    const home = await open("/admin/keys", other);
    expect(home.status).toBe(200);
    expect(home.html).not.toContain("/admin/mcp");
    expect((await open("/admin/keys")).html).toContain('href="/admin/mcp"');
    const denied = await t.sql.query(`SELECT 1 FROM audit_log WHERE action = 'mcp.denied'`);
    expect(denied).toHaveLength(5);
  });

  it("closes the moment the address is unverified", async () => {
    await t.sql.query(`UPDATE "user" SET email_verified = false`);
    expect((await open("/admin/mcp")).status).toBe(404);
    expect((await open("/admin/keys")).html).not.toContain("/admin/mcp");
  });

  it("sends the signed-out to sign in", async () => {
    const res = await t.request("/admin/mcp");
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("/sign-in");
  });

  it("shows tokens without the secret", async () => {
    const made = (await (
      await dev.post("/api/mcp/tokens", { name: "My laptop", scopes: ["read"], days: "7" })
    ).json()) as { secret: string };
    const { html } = await open("/admin/mcp?tab=tokens");
    expect(html).toContain("My laptop");
    expect(html).toContain("Revoke");
    expect(html).toContain("Copy");
    expect(html).not.toContain(made.secret);
  });

  it("has a page for one token with its settings and request analytics", async () => {
    const made = (await (
      await dev.post("/api/mcp/tokens", { name: "Analytics token", scopes: ["read"], days: null })
    ).json()) as { secret: string; token: { id: string } };
    expect(
      (
        await t.request("/api/mcp/v1/whoami", {
          headers: { authorization: `Bearer ${made.secret}` },
        })
      ).status,
    ).toBe(200);
    const { status, html } = await open(`/admin/mcp/tokens/${made.token.id}`);
    expect(status).toBe(200);
    expect(html).toContain("Analytics token");
    expect(html).toContain("Requests in 30 days");
    expect(html).toContain("Request history");
    expect(html).toContain("whoami");
    expect(html).toContain("100%");
    expect(html).toContain("Never");
    expect(html).toContain("Copy token");
    expect(html).toContain("Save expiration");
    expect(html).toContain("All permissions");
    expect(html).toContain("Choose specific endpoints");
    expect(html).not.toContain(made.secret);
  });

  it("hides another person's token page and an unknown one", async () => {
    const other = await t.person(ALWAYS_OWNER_EMAILS[1]!, { roles: ["owner"] });
    await t.sql.query(`UPDATE "user" SET email_verified = true`);
    const made = (await (
      await dev.post("/api/mcp/tokens", { name: "Mine", scopes: ["read"] })
    ).json()) as { token: { id: string } };
    expect((await open(`/admin/mcp/tokens/${made.token.id}`, other)).status).toBe(404);
    expect((await open("/admin/mcp/tokens/not-a-token")).status).toBe(404);
  });
});

describe("the filters", () => {
  const names = (query: string) => filterEndpoints(new URLSearchParams(query)).map((e) => e.name);
  it("narrow by category, method, kind and words", () => {
    for (const category of Object.keys(CATEGORIES)) {
      expect(names(`category=${category}`).length, category).toBeGreaterThan(0);
    }
    expect(names("kind=read&method=POST")).toEqual([]);
    expect(names("q=DOMAIN+add")).toContain("admin_domains_add");
    expect(names("q=domain&kind=read")).not.toContain("admin_domains_add");
    expect(names("")).toHaveLength(REGISTRY.length);
  });
});

describe("the examples", () => {
  it("fill in the address and never hold a token", () => {
    for (const e of REGISTRY) {
      const { curl, mcp } = examplesFor(e, ACCOUNTS);
      expect(curl, e.name).not.toMatch(/\/:|undefined|lsmcp_/);
      expect(JSON.parse(mcp).params.name).toBe(e.name);
    }
  });
});
