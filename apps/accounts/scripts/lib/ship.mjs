// The steps of a release, kept apart from the programs they run so that tests can run them.
import { liveCommit, sameCommit, smoke } from "./smoke.mjs";

export const SITES = {
  staging: "https://staging-accounts.lifesmartfinance.com",
  production: "https://accounts.lifesmartfinance.com",
};

export class Stop extends Error {}

/**
 * `run(program, args)` returns what it printed and throws when it fails.
 * Resolves with "shipped" or "unsure"; throws Stop when nothing changed or it was put back.
 */
export async function ship(target, opts) {
  const { run, log, summary = () => {}, ask = fetch, reason, migrate = true, secretsFile } = opts;
  const urls = { ...SITES, ...opts.urls };
  const wait = { tries: opts.tries, waitMs: opts.waitMs, origin: SITES[target] };
  if (!SITES[target]) throw new Stop("Say staging or production");
  const env = ["--env", target === "staging" ? "staging" : ""];

  if (run("git", ["status", "--porcelain", "--", ":/", ":!src/app-version.ts"]).trim())
    throw new Stop("There are changes that are not committed. Commit or put them away first.");
  const commit = run("git", ["rev-parse", "HEAD"]).trim();

  if (target === "production") {
    const staging = await liveCommit(urls.staging, ask);
    if (sameCommit(staging, commit)) log(`Staging is already running ${commit.slice(0, 9)}`);
    else if (reason)
      log(`Staging is running ${staging ?? "something it will not say"}. Reason: ${reason}`);
    else
      throw new Stop(
        `Staging is running ${staging ?? "something it will not say"}, not ${commit.slice(0, 9)}. ` +
          `Ship this commit to staging first, or give a --reason.`,
      );
  }

  const before = await liveCommit(urls[target], ask);
  const versions = JSON.parse(
    run("npx", ["wrangler", "deployments", "status", "--json", ...env]),
  ).versions;
  // With traffic split between two versions, the one most people get.
  const previous = versions?.toSorted((a, b) => b.percentage - a.percentage)[0]?.version_id ?? null;
  log(`Live now: version ${previous ?? "none"}, commit ${before ?? "unknown"}`);

  if (migrate) run("npm", ["run", "db:migrate"]);
  // Never ship code that expects tables the database does not have.
  run("npm", ["run", "db:migrate", "--", "--check"]);

  run("node", ["scripts/write-app-version.mjs"]);
  run("node", ["scripts/build-client.mjs"]);
  run("npx", [
    "wrangler",
    "deploy",
    ...env,
    "--tag",
    commit.slice(0, 9),
    "--message",
    reason ? `${commit.slice(0, 9)}: ${reason}`.slice(0, 100) : commit.slice(0, 9),
    ...(secretsFile ? ["--secrets-file", secretsFile] : []),
  ]);

  log("Testing the live site");
  const result = await smoke(urls[target], { commit, fetch: ask, log, ...wait });
  if (result.state === "failed") {
    const why = result.problems.map((p) => `- ${p}`).join("\n");
    if (!previous) {
      summary(
        `## Release to ${target} failed\n\n${why}\n\nThere is no earlier version to go back to.`,
      );
      throw new Stop("The new version is failing and there is no earlier one to go back to.");
    }
    log(`Putting version ${previous} back`);
    run("npx", [
      "wrangler",
      "rollback",
      previous,
      ...env,
      "--yes",
      "--message",
      `Failed: ${commit.slice(0, 9)}`,
    ]);
    const after = await smoke(urls[target], { commit: before, fetch: ask, log, ...wait });
    const state =
      after.state === "ok"
        ? "The earlier version is back and working."
        : "The earlier version is back but could not be confirmed as working. Look at it now.";
    summary(
      `## Release to ${target} failed and was undone\n\n${why}\n\n${state} ` +
        `Database changes stay: they are written so that the earlier version still works.`,
    );
    throw new Stop(`The new version failed its tests. ${state}`);
  }

  const changes = releaseNotes(run, before, commit);
  const heading =
    result.state === "ok" ? `Released to ${target}` : `Released to ${target}, not tested`;
  const note =
    result.state === "ok"
      ? "Every test on the live site passed."
      : "Cloudflare's bot check answered instead of the site, so the tests could not run. " +
        "Open the site yourself.";
  summary(
    [
      `## ${heading}`,
      `Commit ${commit.slice(0, 9)}, was ${before ?? "unknown"}. ${note}`,
      reason ? `Reason: ${reason}` : null,
      changes,
      previous ? `To go back: \`npx wrangler rollback ${previous} --env "${env[1]}"\`` : null,
    ]
      .filter(Boolean)
      .join("\n\n"),
  );
  return result.state === "ok" ? "shipped" : "unsure";
}

/** What changed for people since the version that was live. */
function releaseNotes(run, before, commit) {
  if (!before)
    return "What changed is unknown: the earlier version did not say which commit it was.";
  if (sameCommit(before, commit)) return "The same commit as before.";
  try {
    const list = run("git", [
      "log",
      "--format=- %s (%h)",
      `${before}..${commit}`,
      "--",
      ".",
      "../../packages",
    ]);
    return list.trim() || "Nothing changed in the accounts app.";
  } catch {
    return `The commits since ${before} are not in this checkout.`;
  }
}
