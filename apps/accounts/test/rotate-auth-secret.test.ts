import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script without types
import { rotateAuthSecret } from "../scripts/lib/rotate-auth-secret.mjs";

function world(
  opts: {
    names?: string[];
    commit?: string | null;
    tag?: string;
    old?: boolean;
    ready?: number;
  } = {},
) {
  const put: { args: string[]; input?: string }[] = [];
  const said: string[] = [];
  const names = opts.names ?? ["BETTER_AUTH_SECRET", "DATABASE_URL"];
  return {
    put,
    said,
    run: (target: string, yes = true) =>
      rotateAuthSecret(target, {
        yes,
        tries: 1,
        log: (line: string) => said.push(line),
        git: () => (opts.old ? "BETTER_AUTH_SECRETS" : "BETTER_AUTH_SECRET_V"),
        wrangler: (args: string[], input?: string) => {
          if (args[1] === "list") return JSON.stringify(names.map((name) => ({ name })));
          if (args[1] === "status")
            return JSON.stringify({ versions: [{ version_id: "v", percentage: 100 }] });
          if (args[1] === "view")
            return JSON.stringify({ annotations: opts.tag ? { "workers/tag": opts.tag } : {} });
          put.push({ args, input });
          return "";
        },
        ask: async (input: URL) => {
          if (opts.commit === null) return new Response("", { status: 302 });
          return new URL(input).pathname === "/api/health"
            ? Response.json({ ok: true, commit: opts.commit ?? "2222222" })
            : Response.json({}, { status: opts.ready ?? 200 });
        },
      }),
  };
}

describe("replacing the main secret", () => {
  it("only looks until told --yes", async () => {
    const w = world();
    expect(await w.run("production", false)).toMatchObject({ name: "BETTER_AUTH_SECRET_V1" });
    expect(w.put).toEqual([]);
  });

  it("adds the next one, never touches the old one and never says the value", async () => {
    const w = world({
      names: ["BETTER_AUTH_SECRET", "BETTER_AUTH_SECRET_V9", "BETTER_AUTH_SECRET_V10"],
    });
    await w.run("staging");
    expect(w.put).toHaveLength(1);
    const [{ args, input }] = w.put as [{ args: string[]; input: string }];
    expect(args).toEqual(["secret", "put", "BETTER_AUTH_SECRET_V11", "--env", "staging"]);
    expect(input).toMatch(/^[\w-]{64}$/);
    expect([...w.said, ...args].join(" ")).not.toContain(input);
  });

  it("makes a different one each time", async () => {
    const [a, b] = [world(), world()];
    await a.run("staging");
    await b.run("staging");
    expect(a.put[0]!.input).not.toBe(b.put[0]!.input);
  });

  it.each([
    ["the live release is too old", { old: true }, /too old/],
    ["nobody can tell what is live", { commit: null }, /Cannot tell/],
    ["the numbers cannot be read", { names: ["BETTER_AUTH_SECRETS"] }, /by hand/],
    ["there is no secret yet", { names: [] }, /nothing to replace/],
  ])("changes nothing when %s", async (_, opts, message) => {
    const w = world(opts);
    await expect(w.run("production")).rejects.toThrow(message);
    expect(w.put).toEqual([]);
  });

  it("goes by the release's tag when a sign-in page hides the site", async () => {
    const w = world({ commit: null, tag: "2222222" });
    expect(await w.run("staging")).toMatchObject({ state: "unsure" });
    expect(w.put).toHaveLength(1);
  });

  it("says so when the site is unhealthy afterwards", async () => {
    await expect(world({ ready: 503 }).run("production")).rejects.toThrow(/Do not delete/);
  });
});
