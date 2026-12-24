#!/usr/bin/env node
/**
 * Cross-platform new-developer setup. Idempotent and safe to re-run.
 * Never prints or overwrites real secrets.
 *
 * Usage: npm run setup
 */
import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const SCRIPT_DIR = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(SCRIPT_DIR, "..");

// --- repo config is injected below this line ---
const CONFIG = {
  title: "LifeSmart Platform (packages + Accounts + Analytics)",
  packageJson: "package.json",
  nvmrcCandidates: [".nvmrc", "apps/accounts/.nvmrc", "apps/analytics/.nvmrc"],
  installs: [".", "apps/accounts", "apps/analytics", "apps/status"],
  envFiles: [
    {
      from: "apps/accounts/.dev.vars.example",
      to: "apps/accounts/.dev.vars",
    },
    {
      from: "apps/analytics/.dev.vars.example",
      to: "apps/analytics/.dev.vars",
    },
    {
      from: "apps/status/.dev.vars.example",
      to: "apps/status/.dev.vars",
    },
  ],
  prepare: [],
  devCommand: "npm run dev --prefix apps/accounts",
  devUrl:
    "http://localhost:8787 (Accounts). Analytics: npm run dev:analytics (demo data with AUTH_MODE=dev). Shared packages are available after the root install.",
  nextSteps: [
    "For Accounts, paste a Neon connection string for lifesmart-accounts-staging (or a dev branch) into apps/accounts/.dev.vars. Get it from the Neon console (LifeSmart org).",
    "Google sign-in needs GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET from the Google Cloud console (humzabutt1711 account for now) or the team password manager. Invite-only signup means you need an invite, an approved domain, or an existing Home-linked user.",
    "Ask the team to send you an Accounts invite or to make your email an admin if you need /admin.",
    "For Analytics, apps/analytics/.dev.vars defaults to AUTH_MODE=dev and DEMO_MODE=auto so localhost works without SSO or GA credentials. See apps/analytics/README.md.",
    "See docs/onboarding.md for every LifeSmart repo's setup command.",
  ],
};
// --- end injected config ---

const isWin = process.platform === "win32";
let npmRuntime = null;

function log(msg) {
  console.log(`  ${msg}`);
}
function heading(msg) {
  console.log(`\n${msg}`);
}
function warn(msg) {
  console.warn(`  ! ${msg}`);
}
function fail(msg) {
  console.error(`\n  x ${msg}`);
  process.exit(1);
}

function parseTriple(input) {
  const m = String(input)
    .trim()
    .replace(/^\uFEFF/, "")
    .replace(/^v/i, "")
    .match(/^(\d+)(?:\.(\d+))?(?:\.(\d+))?/);
  if (!m) return null;
  return [Number(m[1]), Number(m[2] || 0), Number(m[3] || 0)];
}

function cmp(a, b) {
  for (let i = 0; i < 3; i++) {
    if (a[i] !== b[i]) return a[i] - b[i];
  }
  return 0;
}

function satisfies(current, range) {
  const cur = parseTriple(current);
  if (!cur) return false;
  const raw = String(range)
    .trim()
    .replace(/^\uFEFF/, "");
  if (raw.startsWith(">=")) return cmp(cur, parseTriple(raw.slice(2))) >= 0;
  if (raw.startsWith(">")) return cmp(cur, parseTriple(raw.slice(1))) > 0;
  if (raw.startsWith("<=")) return cmp(cur, parseTriple(raw.slice(2))) <= 0;
  if (raw.startsWith("<")) return cmp(cur, parseTriple(raw.slice(1))) < 0;
  const req = parseTriple(raw);
  if (!req) return true;
  if (/^\d+$/.test(raw)) return cur[0] >= req[0];
  return cmp(cur, req) >= 0;
}

function readJson(relOrAbs) {
  const path = resolve(ROOT, relOrAbs);
  if (!existsSync(path)) return null;
  try {
    return JSON.parse(readFileSync(path, "utf8"));
  } catch {
    return null;
  }
}

function resolveNpm() {
  if (npmRuntime) return npmRuntime;
  const nodeDir = dirname(process.execPath);
  const npmCli = join(nodeDir, "node_modules", "npm", "bin", "npm-cli.js");
  if (existsSync(npmCli)) {
    try {
      const version = execFileSync(process.execPath, [npmCli, "-v"], {
        encoding: "utf8",
        cwd: ROOT,
        windowsHide: true,
      }).trim();
      if (version) {
        npmRuntime = { kind: "cli", cli: npmCli, version };
        return npmRuntime;
      }
    } catch {
      // fall through to PATH lookup
    }
  }
  const candidates = isWin ? ["npm.cmd", "npm"] : ["npm"];
  for (const bin of candidates) {
    try {
      const version = execFileSync(bin, ["-v"], {
        encoding: "utf8",
        cwd: ROOT,
        windowsHide: true,
      }).trim();
      if (version) {
        npmRuntime = { kind: "bin", bin, version };
        return npmRuntime;
      }
    } catch {
      // try the next candidate
    }
  }
  return null;
}

function runNpmProcess(args, opts) {
  const npm = resolveNpm();
  if (!npm) fail("npm was not found on PATH. Install Node.js (which includes npm) and retry.");
  if (npm.kind === "cli") {
    execFileSync(process.execPath, [npm.cli, ...args], opts);
  } else {
    execFileSync(npm.bin, args, opts);
  }
}

function currentNpmVersion() {
  return resolveNpm()?.version || null;
}

function checkVersions() {
  heading("1. Checking Node and npm");
  const pkg = readJson(CONFIG.packageJson || "package.json") || {};
  const engines = pkg.engines || {};
  let nvmrc = null;
  for (const candidate of CONFIG.nvmrcCandidates || [".nvmrc", ".node-version"]) {
    const path = join(ROOT, candidate);
    if (existsSync(path)) {
      nvmrc = readFileSync(path, "utf8")
        .replace(/^\uFEFF/, "")
        .trim()
        .split(/\s+/)[0];
      break;
    }
  }

  const nodeRange = engines.node || (nvmrc ? `>=${nvmrc}` : ">=20");
  if (!satisfies(process.versions.node, nodeRange)) {
    fail(
      `Node ${nodeRange} is required (found v${process.versions.node}). ` +
        `Install it with nvm or fnm` +
        (nvmrc ? ` (see ${CONFIG.nvmrcCandidates?.[0] || ".nvmrc"}: ${nvmrc})` : "") +
        `, then re-run npm run setup.`,
    );
  }
  log(`Node v${process.versions.node} satisfies ${nodeRange}`);
  if (nvmrc && parseTriple(process.versions.node)[0] !== parseTriple(nvmrc)[0]) {
    warn(
      `This repo recommends Node ${nvmrc} (from .nvmrc). You have v${process.versions.node}. It may still work; switch if you hit issues.`,
    );
  }

  const npmVersion = currentNpmVersion();
  if (!npmVersion)
    fail("npm was not found on PATH. Install Node.js (which includes npm) and retry.");
  const npmRange = engines.npm || ">=7";
  if (!satisfies(npmVersion, npmRange)) {
    fail(
      `npm ${npmRange} is required (found ${npmVersion}). Upgrade npm and re-run npm run setup.`,
    );
  }
  log(`npm ${npmVersion} satisfies ${npmRange}`);
}

function runNpm(args, cwd, { allowFail = false } = {}) {
  const dir = cwd ? resolve(ROOT, cwd) : ROOT;
  if (!resolveNpm())
    fail("npm was not found on PATH. Install Node.js (which includes npm) and retry.");
  console.log(`\n$ npm ${args.join(" ")}${cwd && cwd !== "." ? `  (in ${cwd})` : ""}`);
  try {
    runNpmProcess(args, {
      stdio: "inherit",
      cwd: dir,
      env: process.env,
      windowsHide: true,
    });
    return true;
  } catch (err) {
    if (allowFail) {
      warn(`npm ${args.join(" ")} failed. You can re-run it later.`);
      return false;
    }
    throw err;
  }
}

function runNode(args, cwd, { allowFail = false } = {}) {
  const dir = cwd ? resolve(ROOT, cwd) : ROOT;
  console.log(`\n$ node ${args.join(" ")}`);
  try {
    execFileSync(process.execPath, args, { stdio: "inherit", cwd: dir, env: process.env });
    return true;
  } catch (err) {
    if (allowFail) {
      warn(`node ${args.join(" ")} failed. You can re-run it later.`);
      return false;
    }
    throw err;
  }
}

function envKeys(content) {
  const keys = new Set();
  for (const line of content.split(/\r?\n/)) {
    const t = line.trim();
    if (!t || t.startsWith("#")) continue;
    const m = t.match(/^([A-Za-z_][A-Za-z0-9_]*)=/);
    if (m) keys.add(m[1]);
  }
  return keys;
}

function copyEnvFile(fromRel, toRel) {
  const from = join(ROOT, fromRel);
  const to = join(ROOT, toRel);
  if (!existsSync(from)) {
    warn(`template not found: ${fromRel}`);
    return;
  }
  mkdirSync(dirname(to), { recursive: true });
  if (existsSync(to)) {
    log(`kept existing ${toRel} (not overwritten)`);
    const missing = [...envKeys(readFileSync(from, "utf8"))].filter(
      (k) => !envKeys(readFileSync(to, "utf8")).has(k),
    );
    if (missing.length) {
      warn(
        `${toRel} is missing ${missing.length} key(s) from ${fromRel}: ${missing.join(", ")}. ` +
          `Add them by hand, or copy the comments from the template. Existing values were left as they are.`,
      );
    }
    return;
  }
  copyFileSync(from, to);
  log(`created ${toRel} from ${fromRel}`);
}

function hasUsableLockfile(cwd) {
  const lockPath = join(cwd ? resolve(ROOT, cwd) : ROOT, "package-lock.json");
  if (!existsSync(lockPath)) return false;
  try {
    const lock = JSON.parse(readFileSync(lockPath, "utf8"));
    const packages = lock.packages || lock.dependencies;
    return Boolean(packages && Object.keys(packages).length > 0);
  } catch {
    return false;
  }
}

function installDeps() {
  heading("2. Installing dependencies");
  const installs = CONFIG.installs?.length ? CONFIG.installs : ["."];
  for (const cwd of installs) {
    if (hasUsableLockfile(cwd)) {
      log("Using npm ci (package-lock.json is present)");
      runNpm(["ci"], cwd);
    } else {
      runNpm(["install"], cwd);
    }
  }
}

function createEnvFiles() {
  heading("3. Creating local env files from templates");
  const files = CONFIG.envFiles || [];
  if (!files.length) {
    log("No env templates to copy at this step.");
    return;
  }
  for (const { from, to } of files) {
    copyEnvFile(from, to);
  }
}

function runPrepare() {
  const steps = CONFIG.prepare || [];
  if (!steps.length) return;
  heading("4. Prepare / codegen");
  for (const step of steps) {
    const allowFail = Boolean(step.allowFail);
    if (step.npm) {
      runNpm(step.npm, step.cwd || ".", { allowFail });
    } else if (step.node) {
      runNode(step.node, step.cwd || ".", { allowFail });
    }
  }
}

function buzzerDbPrepare() {
  heading("4. Database prepare (if a Neon URL is set)");
  const devVarsPath = join(ROOT, "apps/api/.dev.vars");
  if (!existsSync(devVarsPath)) {
    warn(
      "apps/api/.dev.vars is missing. Re-run npm run setup after env:merge, then add a Neon dev-branch DATABASE_URL.",
    );
    return;
  }
  const devVars = readFileSync(devVarsPath, "utf8");
  const match = devVars.match(/^DATABASE_URL=(.*)$/m);
  const value = match ? match[1].trim() : "";
  const looksFilled =
    value &&
    !/YOUR_|change-me|user:password|placeholder/i.test(value) &&
    value !== '""' &&
    value !== "''";
  if (!looksFilled) {
    log(
      "DATABASE_URL is empty or still a placeholder in apps/api/.dev.vars. " +
        "Paste a Neon EU dev-branch connection string (never staging or production), then run `npm run db:prepare`.",
    );
    return;
  }
  if (!existsSync(join(ROOT, "packages/db/drizzle/meta/_journal.json"))) {
    log("No migration journal found - generating initial migrations from the schema...");
    runNode(
      [
        "scripts/env/with-env.mjs",
        "development",
        "--admin",
        "npm",
        "run",
        "generate",
        "-w",
        "packages/db",
      ],
      ".",
      { allowFail: true },
    );
  }
  const ok = runNpm(["run", "db:prepare"], ".", { allowFail: true });
  if (!ok) warn("db:prepare failed. Check DATABASE_URL and re-run `npm run db:prepare`.");
}

function printNextSteps() {
  heading("Next steps");
  const dev = CONFIG.devCommand || "npm run dev";
  const url = CONFIG.devUrl;
  console.log(`
  1. Fill in any remaining placeholders in the local env files.
     Get values from the Neon console, Cloudflare dashboard, Firebase console,
     Stripe sandbox, or the team password manager. Never commit those files.
  2. Run:  ${dev}${url ? `\n     Then open ${url}` : ""}
`);
  if (CONFIG.nextSteps?.length) {
    for (const line of CONFIG.nextSteps) {
      console.log(`  • ${line}`);
    }
    console.log("");
  }
}

function main() {
  console.log(`\n${CONFIG.title || "LifeSmart"} - developer setup`);
  console.log("Idempotent: safe to run again. Existing env files are never overwritten.\n");
  process.chdir(ROOT);
  checkVersions();
  installDeps();
  createEnvFiles();
  if (CONFIG.special === "buzzer") {
    heading("3b. Merging env templates and generating local keys");
    runNpm(["run", "env:merge"], ".");
    runNode(["scripts/env/keys-generate.mjs"], ".");
    buzzerDbPrepare();
    heading("5. Syncing generated repo files");
    runNpm(["run", "rules:sync"], ".", { allowFail: true });
    runNpm(["run", "mcp:sync"], ".", { allowFail: true });
    runNpm(["run", "ignore:sync"], ".", { allowFail: true });
    runNpm(["run", "doctor"], ".", { allowFail: true });
  } else {
    runPrepare();
  }
  printNextSteps();
}

main();
