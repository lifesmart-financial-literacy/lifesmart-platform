// The steps of replacing the main secret, kept apart from the programs they run so tests can run them.
import { randomBytes } from "node:crypto";
import { SITES, Stop } from "./ship.mjs";
import { liveCommit } from "./smoke.mjs";

const VERSION = /^BETTER_AUTH_SECRET_V(\d+)$/;

/**
 * Adds the next BETTER_AUTH_SECRET_V<n> to the live Worker. Never changes or removes an older one:
 * they still read what they encrypted. Without `yes` it only says what it would do.
 * `wrangler(args, input)` and `git(args)` return what they printed and throw when they fail.
 */
export async function rotateAuthSecret(target, opts) {
  const { wrangler, git, log, ask = fetch, yes = false } = opts;
  if (!SITES[target]) throw new Stop("Say staging or production");
  const url = opts.url ?? SITES[target];
  const env = ["--env", target === "staging" ? "staging" : ""];

  const names = JSON.parse(wrangler(["secret", "list", "--format", "json", ...env])).map(
    (s) => s.name,
  );
  const versions = names.flatMap((name) => VERSION.exec(name)?.[1] ?? []).map(Number);
  if (names.includes("BETTER_AUTH_SECRETS"))
    throw new Stop(
      "This Worker has BETTER_AUTH_SECRETS, whose numbers cannot be read back. Replace it by hand.",
    );
  if (!names.includes("BETTER_AUTH_SECRET") && !versions.length)
    throw new Stop("This Worker has no BETTER_AUTH_SECRET yet, so there is nothing to replace.");

  // An older release ignores the new secret, so it would look replaced while nothing had changed.
  const commit = (await liveCommit(url, ask)) ?? releaseTag(wrangler, env);
  if (!commit) {
    if (!versions.length)
      throw new Stop(`Cannot tell which release is live on ${target}. Ship this version first.`);
  } else if (!understands(git, commit))
    throw new Stop(
      `The release live on ${target} (${commit}) is too old. Ship this version first.`,
    );

  const name = `BETTER_AUTH_SECRET_V${Math.max(0, ...versions) + 1}`;
  if (!yes) {
    log(
      `Would add ${name} to ${target} and keep the older ones. Nothing changed. Add --yes to do it.`,
    );
    return { name, state: "looked" };
  }
  wrangler(["secret", "put", name, ...env], randomBytes(48).toString("base64url"));
  log(`Added ${name} to ${target}. The older ones still work, so nobody is signed out.`);

  const state = await ready(url, ask, opts);
  if (state === "failed")
    throw new Stop(
      `${name} was added, but ${url}/api/health/ready reports a problem. Look at it now. ` +
        `Do not delete the secret: something may already be encrypted with it.`,
    );
  log(
    state === "ok"
      ? "The site is healthy."
      : "The site could not be checked from here (a sign-in page or bot check answered). Open it yourself.",
  );
  log("Next: Admin, System shows how many stored values still need an older secret.");
  return { name, state };
}

/** The commit `ship` wrote on the version most people get. */
function releaseTag(wrangler, env) {
  const { versions } = JSON.parse(wrangler(["deployments", "status", "--json", ...env]));
  const live = versions?.toSorted((a, b) => b.percentage - a.percentage)[0]?.version_id;
  if (!live) return null;
  const version = JSON.parse(wrangler(["versions", "view", live, "--json", ...env]));
  return version.annotations?.["workers/tag"] ?? null;
}

function understands(git, commit) {
  try {
    return git(["show", `${commit}:apps/accounts/src/secrets.ts`]).includes("BETTER_AUTH_SECRET_V");
  } catch {
    return false;
  }
}

async function ready(url, ask, { tries = 6, waitMs = 5000 }) {
  let state = "unsure";
  for (let i = 0; i < tries; i++) {
    if (i) await new Promise((done) => setTimeout(done, waitMs));
    try {
      const res = await ask(new URL("/api/health/ready", url), {
        redirect: "manual",
        signal: AbortSignal.timeout(10_000),
      });
      const json = res.headers.get("content-type")?.includes("json");
      state = !json ? "unsure" : res.ok ? "ok" : "failed";
    } catch {
      state = "unsure";
    }
    if (state === "ok") return state;
  }
  return state;
}
