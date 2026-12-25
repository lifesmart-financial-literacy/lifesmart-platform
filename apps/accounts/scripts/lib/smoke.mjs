// Asks a live accounts site the questions that matter most, from outside, changing nothing.

class Blocked extends Error {}

const expect = (ok, what) => {
  if (!ok) throw new Error(what);
};

/** `commit`: also wait for this version to be the one that answers. */
const checks = (commit) => [
  [
    "The new version is live",
    async (get) => {
      const res = await get("/api/health");
      const health = await res.json();
      expect(res.status === 200 && health.ok, `health answered ${res.status}`);
      expect(!commit || sameCommit(health.commit, commit), `it is still ${health.commit ?? "old"}`);
    },
  ],
  [
    "Database and settings",
    async (get) => {
      const res = await get("/api/health/ready");
      expect(res.status === 200, `answered ${res.status}: ${(await res.text()).slice(0, 300)}`);
    },
  ],
  [
    "Sign-in page, with its styles and scripts",
    async (get) => {
      const res = await get("/sign-in");
      const html = await res.text();
      expect(res.status === 200, `answered ${res.status}`);
      expect(/<input[^>]+type="email"/.test(html), "it has no email box");
      expect(
        /script-src[^;]*'self'/.test(res.headers.get("content-security-policy") ?? ""),
        "its security policy is missing",
      );
      const assets = [...html.matchAll(/(?:href|src)="(\/[^"]+\.(?:css|js)[^"]*)"/g)];
      expect(assets.length > 0, "it loads no styles or scripts");
      for (const [, path] of assets) {
        const asset = await get(path.replaceAll("&amp;", "&"));
        expect(asset.status === 200, `${path} answered ${asset.status}`);
      }
    },
  ],
  [
    "Apps are told when somebody is signed out",
    async (get) => {
      const res = await get("/api/session");
      expect(res.status === 401, `answered ${res.status}, not 401`);
      expect((res.headers.get("content-type") ?? "").includes("json"), "it did not answer in JSON");
    },
  ],
  [
    "Sign-in for connected apps",
    async (get, origin) => {
      const res = await get("/api/auth/.well-known/openid-configuration");
      expect(res.status === 200, `its description answered ${res.status}`);
      const about = await res.json();
      expect(new URL(about.issuer).origin === origin, `it says it is ${about.issuer}`);
      const keys = await get(new URL(about.jwks_uri).pathname);
      expect((await keys.json()).keys?.length > 0, "it has no signing keys");
    },
  ],
  [
    "Admin is closed to strangers",
    async (get) => {
      const res = await get("/admin");
      expect([302, 303].includes(res.status), `answered ${res.status}, not a redirect`);
      expect(res.headers.get("location")?.includes("/sign-in"), "it did not lead to sign-in");
    },
  ],
];

/** Short commit ids can have different lengths. */
export const sameCommit = (a, b) =>
  Boolean(a && b) && Math.min(a.length, b.length) >= 7 && (a.startsWith(b) || b.startsWith(a));

/**
 * "ok", "failed", or "blocked" when Cloudflare's bot check answered in place of the site, which
 * says nothing about the site either way. `origin`: what the site calls itself, when it is being
 * asked through another address.
 */
export async function smoke(base, opts = {}) {
  const {
    commit,
    origin = new URL(base).origin,
    tries = 6,
    waitMs = 5000,
    fetch: ask = fetch,
    log = () => {},
  } = opts;
  const get = async (path) => {
    const res = await ask(new URL(path, base), {
      redirect: "manual",
      headers: { "user-agent": "lifesmart-smoke-test" },
      signal: AbortSignal.timeout(15_000),
    });
    if (res.status === 403 && res.headers.get("cf-mitigated") === "challenge") throw new Blocked();
    return res;
  };
  const problems = [];
  for (const [name, check] of checks(commit)) {
    for (let attempt = 1; ; attempt += 1) {
      try {
        await check(get, origin);
        log(`  ok      ${name}`);
        break;
      } catch (error) {
        if (error instanceof Blocked) return { state: "blocked", problems: [] };
        if (attempt < tries) {
          await new Promise((resolve) => setTimeout(resolve, waitMs));
          continue;
        }
        log(`  FAILED  ${name}: ${error.message}`);
        problems.push(`${name}: ${error.message}`);
        break;
      }
    }
  }
  return { state: problems.length ? "failed" : "ok", problems };
}

/** The commit a site is running, or null when it does not say. */
export async function liveCommit(base, ask = fetch) {
  try {
    const res = await ask(new URL("/api/health", base), { signal: AbortSignal.timeout(15_000) });
    return (await res.json()).commit ?? null;
  } catch {
    return null;
  }
}
