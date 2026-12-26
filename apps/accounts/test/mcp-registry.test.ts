import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app";
import { fieldsOf } from "../src/mcp/call";
import { faultsOf, mcpOpenApi } from "../src/mcp/openapi";
import { REGISTRY } from "../src/mcp/registry";
import { exampleInput, inputSchema, itemSchema, type JsonSchema } from "../src/mcp/schema";
import { CATEGORIES, PAGE } from "../src/mcp/types";
import { matches, WITHHELD, withheldFor } from "../src/mcp/withheld";

/** What the app really serves, without what only wraps other routes. */
const ROUTES = [
  ...new Set(
    createApp()
      .routes.filter((r) => r.path.startsWith("/api/") && r.method !== "ALL")
      .map((r) => `${r.method} ${r.path}`),
  ),
];
const covered = new Set(REGISTRY.flatMap((e) => e.covers));

function files(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );
}

describe("every part of the site is offered or explained", () => {
  it("has an endpoint or a written reason for each route", () => {
    expect(ROUTES.length).toBeGreaterThan(150);
    expect(ROUTES.filter((r) => !covered.has(r) && !withheldFor(r))).toEqual([]);
  });
  it("covers only routes that exist", () => {
    expect([...covered].filter((r) => !ROUTES.includes(r))).toEqual([]);
  });
  it("never offers a route it says it withholds", () => {
    expect([...covered].filter((r) => withheldFor(r))).toEqual([]);
  });
  it("withholds only routes that exist", () => {
    const real = WITHHELD.flatMap((w) => w.routes.map((r) => ({ ...w, routes: [r] })));
    expect(
      real.filter((w) => !ROUTES.some((r) => matches(w.routes[0]!, r))).map((w) => w.routes[0]),
    ).toEqual([]);
  });
  it("gives a reason for each", () => {
    for (const w of WITHHELD) expect(w.why.length, w.routes[0]).toBeGreaterThan(20);
  });
});

describe("every endpoint is fully described", () => {
  const names = new Set(REGISTRY.map((e) => e.name));

  it("has one name and one address each", () => {
    expect(names.size).toBe(REGISTRY.length);
    expect(new Set(REGISTRY.map((e) => `${e.method} ${e.path}`)).size).toBe(REGISTRY.length);
    for (const e of REGISTRY) expect(e.name).toMatch(/^[a-z][a-z_]{2,63}$/);
  });

  it.each(REGISTRY.map((e) => [e.name, e] as const))("%s", (_, e) => {
    for (const words of [e.summary, e.description, e.when, e.not, e.omits, e.effects]) {
      expect(words.trim()).not.toBe("");
    }
    expect(e.summary.length).toBeLessThanOrEqual(80);
    expect(CATEGORIES).toHaveProperty(e.category);
    expect(e.cost.columns && e.cost.rows).toBeTruthy();
    expect(e.cost.columns).not.toMatch(/\*/);
    // Whatever the words send people to must exist.
    const mentioned = [
      e.description,
      e.when,
      e.not,
      e.omits,
      e.effects,
      ...e.errors.map((x) => x.why),
    ]
      .join(" ")
      .match(
        /\b(?:accounts|me|admin|orgs|invites|rbac|billing|governance|analytics|logs|developer|site)_[a-z_]+\b/g,
      );
    const known = [...names, "billing_off"];
    expect(
      (mentioned ?? []).filter((m) => !known.includes(m) && !names.has(m) && !/_$/.test(m)),
    ).toEqual([]);

    const input = inputSchema(e);
    for (const [key, schema] of Object.entries(input.properties ?? {})) {
      expect(schema.description, `${e.name} ${key}`).toBeTruthy();
    }
    for (const [key, schema] of Object.entries(itemSchema(e).properties ?? {})) {
      expect((schema as JsonSchema).description, `${e.name} ${key}`).toBeTruthy();
    }
    expect(input.additionalProperties).toBe(false);
    for (const [, param] of e.path.matchAll(/:(\w+)/g)) expect(input.required).toContain(param);

    const statuses = faultsOf(e).map((x) => x.status);
    for (const status of [400, 401, 403, 429, 500]) expect(statuses).toContain(status);
    if (e.path.includes(":")) expect(statuses).toContain(404);
    for (const fault of faultsOf(e)) expect(fault.why).toBeTruthy();

    const example = e.input.safeParse(exampleInput(e));
    expect(example.error?.issues ?? []).toEqual([]);

    if (e.kind === "read") expect(e.method).toBe("GET");
    else expect(e.method).toBe("POST");
    if (e.kind === "destructive") {
      expect(input.required).toEqual(expect.arrayContaining(["confirm", "reason"]));
    }
    if (e.list) {
      expect(input.properties!.limit).toMatchObject({ maximum: PAGE.max });
      expect(input.properties).toHaveProperty("cursor");
      expect(input.properties).toHaveProperty("fields");
    }
  });
});

describe("safe by design", () => {
  it("never declares a secret in an answer", () => {
    const risky = /secret|password|token|hash|private|credential/i;
    const allowed = new Set([
      // Which token is asking, by name. Not the token.
      "accounts_whoami.token",
      // Whether they have one.
      "me_security_get.password",
      "admin_users_security_get.password",
    ]);
    const found = REGISTRY.flatMap((e) =>
      fieldsOf(e)
        .filter((k) => risky.test(k))
        .map((k) => `${e.name}.${k}`),
    );
    expect(found.filter((k) => !allowed.has(k))).toEqual([]);
  });

  it("never selects everything", () => {
    for (const file of files("src/mcp")) {
      expect(readFileSync(file, "utf8"), file).not.toMatch(/SELECT\s+(\w+\.)?\*/i);
    }
  });

  it("names activity the site really writes", () => {
    const source = files("src")
      .filter((f) => !f.includes("mcp"))
      .map((f) => readFileSync(f, "utf8"))
      .join("\n");
    // Built from two parts in the source: `client.${action}d`, `support.${status}`.
    const built = /^(client\.(en|dis)abled|support\.(open|closed)|webhook\.(en|dis)abled)$/;
    const missing = REGISTRY.flatMap((e) => e.audit).filter(
      (name) =>
        !built.test(name) && !source.includes(`"${name}"`) && !source.includes(`\`${name}\``),
    );
    expect([...new Set(missing)]).toEqual([]);
  });

  it("keeps answers to a known shape", () => {
    const shapes = Object.fromEntries(REGISTRY.map((e) => [e.name, fieldsOf(e).join(", ")]));
    expect(shapes).toMatchSnapshot();
  });
});

describe("the OpenAPI document", () => {
  const doc = mcpOpenApi();
  const operations = Object.values(doc.paths).flatMap((p) => Object.values(p)) as {
    operationId: string;
    parameters: { description?: string }[];
  }[];

  it("has every endpoint", () => {
    expect(operations.map((o) => o.operationId).sort()).toEqual(REGISTRY.map((e) => e.name).sort());
  });
  it("describes every parameter", () => {
    for (const o of operations) for (const p of o.parameters) expect(p.description).toBeTruthy();
  });
  it("matches the copy in docs", async () => {
    await expect(`${JSON.stringify(doc, null, 2)}\n`).toMatchFileSnapshot(
      "../../../docs/developers/mcp-openapi.json",
    );
  });
});
