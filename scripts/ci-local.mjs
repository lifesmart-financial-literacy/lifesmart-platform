#!/usr/bin/env node
// Runs the same checks as GitHub on this computer, on a clean copy of the last commit.
//
//   npm run ci:local              everything: CI, Accounts, Analytics and Status
//   npm run ci:local -- --quick   only whether `npm ci` will work, which takes seconds
//
// Left out: the page pictures (taken on Linux), the backup test against a real Postgres, the phone
// speed report and actionlint. GitHub still runs those.
import { spawn, spawnSync } from "node:child_process";
import { createWriteStream, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

// The npm that comes with Node 22, which .nvmrc gives GitHub. Newer ones accept lock files it refuses.
const NPM = "npx --yes npm@10";
const PROJECTS = [".", "apps/accounts", "apps/analytics", "apps/status"];

const quick = process.argv.includes("--quick");
const wrong = process.argv.slice(2).filter((a) => a !== "--quick");
if (wrong.length) {
  console.error(`Unknown option ${wrong.join(" ")}`);
  process.exit(2);
}

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const work = mkdtempSync(path.join(tmpdir(), "lifesmart-ci-"));
const copy = path.join(work, "repo");

function git(args) {
  const done = spawnSync("git", args, { cwd: root, encoding: "utf8" });
  if (done.status !== 0) throw new Error(done.stderr?.trim() || `git ${args[0]} failed`);
  return done.stdout.trim();
}

// As on GitHub, nothing here can reach a real account or database.
const env = { ...process.env, CI: "true" };
for (const name of Object.keys(env))
  if (/^(CLOUDFLARE_|DATABASE_URL|DIRECT_DATABASE_URL|BETTER_AUTH_|STRIPE_|NEON_)/i.test(name))
    delete env[name];

const failed = [];
let count = 0;

/** Runs one command in the copy. Its output goes to a file, and is shown only when it fails. */
function step(name, dir, command) {
  const file = path.join(work, `${++count}.log`);
  const started = Date.now();
  return new Promise((done) => {
    const log = createWriteStream(file);
    const child = spawn(command, { cwd: path.join(copy, dir), env, shell: true });
    child.stdout.pipe(log, { end: false });
    child.stderr.pipe(log, { end: false });
    child.on("close", (code) =>
      log.end(() => {
        const seconds = Math.round((Date.now() - started) / 1000);
        console.log(`${code === 0 ? "pass" : "FAIL"}  ${name} (${seconds}s)`);
        if (code !== 0) failed.push({ name, file });
        done(code === 0);
      }),
    );
  });
}

/** One after another. A failed check does not hide the next one, as an install would. */
async function lane(steps) {
  for (const [name, dir, command] of steps) await step(name, dir, command);
}

async function main() {
  const label = (dir) => (dir === "." ? "root" : dir);
  console.log(`Checking ${git(["log", "-1", "--format=%h %s"])}`);
  if (git(["status", "--porcelain"]))
    console.log("Changes that are not committed are left out. Commit them to check them.");
  // With the line endings GitHub gets, whatever this computer does to them.
  git(["clone", "--quiet", "--no-hardlinks", "-c", "core.autocrlf=false", root, copy]);

  const dry = "ci --dry-run --ignore-scripts --no-audit --no-fund";
  // One first, so that four do not download npm at the same moment.
  await step("lock file: root", ".", `${NPM} ${dry}`);
  await Promise.all(
    PROJECTS.slice(1).map((dir) => step(`lock file: ${dir}`, dir, `${NPM} ${dry}`)),
  );
  if (failed.length || quick) return;

  const install = "ci --no-audit --no-fund";
  if (!(await step("install: root", ".", `${NPM} ${install} --ignore-scripts`))) return;
  const apps = await Promise.all(
    PROJECTS.slice(1).map((dir) => step(`install: ${dir}`, dir, `${NPM} ${install}`)),
  );
  if (apps.includes(false)) return;
  if (!(await step("install: browser", "apps/accounts", "npx playwright install chromium"))) return;

  const vendor = "node packages/tokens/scripts/vendor.mjs";
  const checks = (dir) =>
    ["typecheck", "test", "build"].map((name) => [
      `${label(dir)}: ${name}`,
      dir,
      `npm run ${name}`,
    ]);
  // Two at a time: more makes the database tests run out of time on a laptop.
  await Promise.all([
    lane([
      ["root: format", ".", "npm run format:check"],
      ["root: lint", ".", "npm run lint"],
      ...checks("."),
      [
        "tokens: accounts",
        ".",
        `${vendor} apps/accounts/client/styles/vendor --vars --motion --check`,
      ],
      ["tokens: status", ".", `${vendor} apps/status/public --vars --check`],
      ...checks("apps/analytics"),
      ...checks("apps/status"),
    ]),
    lane([
      ["apps/accounts: typecheck", "apps/accounts", "npm run typecheck"],
      ["apps/accounts: test", "apps/accounts", "npm run test -- --maxWorkers=3"],
      ["apps/accounts: build", "apps/accounts", "npm run build"],
      ["apps/accounts: browser", "apps/accounts", "npm run test:e2e -- --trace off"],
    ]),
  ]);
}

try {
  await main();
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
for (const { name, file } of failed) {
  const lines = readFileSync(file, "utf8").trimEnd().split("\n");
  console.log(`\n--- ${name}\n${lines.slice(-60).join("\n")}`);
}
if (failed.length) {
  console.log(`\n${failed.length} failed: ${failed.map((f) => f.name).join(", ")}`);
  process.exitCode = 1;
} else if (!process.exitCode) console.log("\nEverything passed.");
rmSync(work, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
