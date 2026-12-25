#!/usr/bin/env node
// Replaces the secret that signs cookies and encrypts what we store, without signing anyone out.
// See docs/infrastructure/secret-rotation.md.
//
//   npm run rotate-auth-secret -- staging          only look
//   npm run rotate-auth-secret -- staging --yes
//
// Needs to be signed in to Cloudflare. The new secret is never shown or written to a file.
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { rotateAuthSecret } from "./lib/rotate-auth-secret.mjs";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const bin = path.join(root, "node_modules", "wrangler", "bin", "wrangler.js");

function run(program, args, input) {
  const done = spawnSync(program, args, {
    cwd: root,
    encoding: "utf8",
    input: input ?? "",
    env: { ...process.env, WRANGLER_HIDE_BANNER: "true" },
  });
  if (done.error) throw done.error;
  if (done.status !== 0) throw new Error(done.stderr.trim() || done.stdout.trim() || "It failed");
  return done.stdout;
}

const [target, ...args] = process.argv.slice(2);
const wrong = args.filter((a) => a !== "--yes");
try {
  if (wrong.length) throw new Error(`Unknown option ${wrong.join(" ")}`);
  await rotateAuthSecret(target, {
    wrangler: (list, input) => run(process.execPath, [bin, ...list], input),
    git: (list) => run("git", list),
    log: console.log,
    yes: args.includes("--yes"),
    url: (target === "staging" && process.env.STAGING_CHECK_URL) || undefined,
  });
} catch (error) {
  console.error(`\n${error.message}`);
  process.exitCode = 1;
}
