import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script without types
import { ship } from "../scripts/lib/ship.mjs";
// @ts-expect-error plain .mjs script without types
import { smoke } from "../scripts/lib/smoke.mjs";

const OLD = "1111111aaaa";
const NEW = "2222222bbbb";
const PRODUCTION = "https://accounts.lifesmartfinance.com";

/** Pretend sites, git and wrangler. `live` is the commit each site runs. */
function world(opts: { staging?: string; dirty?: boolean; broken?: string; challenge?: boolean }) {
  const live: Record<string, string> = {
    "staging-accounts.lifesmartfinance.com": opts.staging ?? NEW,
    "staging.workers.dev": OLD,
    "accounts.lifesmartfinance.com": OLD,
  };
  const ran: string[] = [];
  let notes = "";
  const run = (program: string, args: string[]) => {
    const line = [program, ...args].join(" ");
    ran.push(line);
    if (line.startsWith("git status")) return opts.dirty ? " M src/app.ts\n" : "";
    if (line.startsWith("git rev-parse")) return `${NEW}\n`;
    if (line.startsWith("git log")) return "- Add backups (2222222)\n";
    if (line.includes("deployments status"))
      return JSON.stringify({
        versions: [
          { version_id: "v-canary", percentage: 10 },
          { version_id: "v-old", percentage: 90 },
        ],
      });
    const site = line.includes("--env staging") ? "staging-accounts" : "accounts";
    if (line.includes("wrangler deploy")) {
      live[`${site}.lifesmartfinance.com`] = NEW;
      live["staging.workers.dev"] = NEW;
    }
    if (line.includes("wrangler rollback")) live[`${site}.lifesmartfinance.com`] = OLD;
    return "";
  };
  const ask = async (input: URL) => {
    const url = new URL(input);
    const commit = live[url.hostname]!;
    if (opts.challenge && commit === NEW && url.hostname.startsWith("accounts"))
      return new Response("", { status: 403, headers: { "cf-mitigated": "challenge" } });
    if (opts.broken === url.pathname && commit === NEW) return new Response("no", { status: 500 });
    switch (url.pathname) {
      case "/api/health":
        return Response.json({ ok: true, commit });
      case "/api/health/ready":
        return Response.json({ ok: true });
      case "/sign-in":
        return new Response(
          `<link href="/a.css"><input type="email"><script src="/a.js"></script>`,
          {
            headers: { "content-security-policy": "script-src 'self'" },
          },
        );
      case "/api/session":
        return Response.json({}, { status: 401 });
      case "/api/auth/.well-known/openid-configuration":
        return Response.json({
          issuer: url.origin.replace(
            "staging.workers.dev",
            "staging-accounts.lifesmartfinance.com",
          ),
          jwks_uri: `${url.origin}/jwks`,
        });
      case "/jwks":
        return Response.json({ keys: [{}] });
      case "/admin":
        return new Response("", { status: 302, headers: { location: "/sign-in?next=/admin" } });
      default:
        return new Response("ok");
    }
  };
  const go = (target: string, more: object = {}) =>
    ship(target, {
      run,
      ask,
      log: () => {},
      summary: (text: string) => (notes = text),
      tries: 2,
      waitMs: 0,
      ...more,
    }) as Promise<string>;
  return {
    go,
    ran,
    live,
    ask,
    notes: () => notes,
    did: (part: string) => ran.some((l) => l.includes(part)),
  };
}

describe("shipping a release", () => {
  it("migrates, checks, deploys, tests, and says what changed", async () => {
    const w = world({});
    expect(await w.go("production")).toBe("shipped");
    const order = ["db:migrate", "--check", "wrangler deploy --env"].map((part) =>
      w.ran.findIndex((l) => l.includes(part)),
    );
    expect(order).toEqual([...order].sort((a, b) => a - b));
    expect(w.did(`git log --format=- %s (%h) ${OLD}..${NEW}`)).toBe(true);
    expect(w.notes()).toContain("- Add backups (2222222)");
    expect(w.notes()).toContain("wrangler rollback v-old");
  });

  it("only ships to production what staging is running, unless told why", async () => {
    const w = world({ staging: OLD });
    await expect(w.go("production")).rejects.toThrow(/Ship this commit to staging first/);
    expect(w.did("wrangler")).toBe(false);
    expect(await w.go("production", { reason: "staging is down" })).toBe("shipped");
    expect(w.did("staging is down")).toBe(true);
    expect(w.notes()).toContain("staging is down");
  });

  it("can test staging through an address the bot check does not cover", async () => {
    const w = world({});
    const urls = { staging: "https://staging.workers.dev" };
    expect(await w.go("staging", { urls })).toBe("shipped");
  });

  it("refuses to ship what is not committed", async () => {
    const w = world({ dirty: true });
    await expect(w.go("staging")).rejects.toThrow(/not committed/);
    expect(w.did("deploy")).toBe(false);
  });

  it.each(["/api/health/ready", "/sign-in", "/a.css", "/api/session", "/admin", "/jwks"])(
    "puts the earlier version back when %s is broken",
    async (broken) => {
      const w = world({ broken });
      await expect(w.go("production")).rejects.toThrow(/earlier version is back and working/);
      expect(w.did("wrangler rollback v-old --env ")).toBe(true);
      expect(w.live["accounts.lifesmartfinance.com"]).toBe(OLD);
      expect(w.notes()).toContain("failed and was undone");
    },
  );

  it("does not undo a release because Cloudflare stopped the tests", async () => {
    const w = world({ challenge: true });
    expect(await w.go("production")).toBe("unsure");
    expect(w.did("rollback")).toBe(false);
    expect(w.notes()).toContain("not tested");
  });

  it("notices when the old version is still the one answering", async () => {
    const w = world({});
    const result = await smoke(PRODUCTION, { fetch: w.ask, commit: NEW, tries: 1 });
    expect(result.state).toBe("failed");
    expect(result.problems[0]).toContain(`still ${OLD}`);
  });
});
