#!/usr/bin/env node
// Releases the accounts app, from GitHub Actions or a desktop. See docs/infrastructure/releases.md.
//
//   npm run ship -- staging
//   npm run ship -- production [--reason "why staging was skipped"]
//
//   --no-migrate     only check that the database is up to date
//   --with-secrets   also set the Worker secrets that are in the environment, with the new version
//
// Needs DATABASE_URL for that environment, and to be signed in to Cloudflare.
import { spawnSync } from "node:child_process";
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ship } from "./lib/ship.mjs";

const SECRETS = [
  "DATABASE_URL",
  "BETTER_AUTH_SECRET",
  "BETTER_AUTH_SECRETS",
  "GOOGLE_CLIENT_ID",
  "GOOGLE_CLIENT_SECRET",
  "MICROSOFT_CLIENT_ID",
  "MICROSOFT_CLIENT_SECRET",
  "FIREBASE_SERVICE_ACCOUNTS",
];
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const [target, ...args] = process.argv.slice(2);
const work = mkdtempSync(path.join(tmpdir(), "accounts-ship-"));

const reading = (program, list) =>
  program === "git" || (list.includes("deployments") && list.includes("--json"));

function run(program, list) {
  const quiet = reading(program, list);
  if (!quiet) console.log(`\n> ${program} ${list.join(" ")}`);
  const done = spawnSync(program, list, {
    cwd: root,
    encoding: "utf8",
    stdio: ["inherit", quiet ? "pipe" : "inherit", "inherit"],
  });
  if (done.error) throw done.error;
  if (done.status !== 0) throw new Error(`${program} ${list.slice(0, 3).join(" ")} failed`);
  return done.stdout ?? "";
}

try {
  let secretsFile;
  if (args.includes("--with-secrets")) {
    const found = Object.fromEntries(
      SECRETS.filter((name) => process.env[name]).map((name) => [name, process.env[name]]),
    );
    secretsFile = path.join(work, "secrets.json");
    writeFileSync(secretsFile, JSON.stringify(found), { mode: 0o600 });
  }
  const at = args.indexOf("--reason");
  const state = await ship(target, {
    run,
    log: console.log,
    reason: at < 0 ? undefined : args[at + 1]?.trim() || undefined,
    migrate: !args.includes("--no-migrate"),
    secretsFile,
    urls: {
      // Addresses Cloudflare's bot check does not cover, when there are any.
      ...(process.env.STAGING_CHECK_URL ? { staging: process.env.STAGING_CHECK_URL } : {}),
    },
    summary: (text) => {
      console.log(`\n${text}`);
      if (process.env.GITHUB_STEP_SUMMARY)
        appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${text}\n`);
    },
  });
  if (state === "unsure" && process.env.GITHUB_ACTIONS)
    console.log("::warning::Released, but Cloudflare stopped the tests from reaching the site");
} catch (error) {
  console.error(`\n${error.message}`);
  if (process.env.GITHUB_ACTIONS) console.log(`::error::${error.message}`);
  process.exitCode = 1;
} finally {
  rmSync(work, { recursive: true, force: true });
}
