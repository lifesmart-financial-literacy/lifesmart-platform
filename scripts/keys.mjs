#!/usr/bin/env node
/**
 * Central LifeSmart API key CLI.
 *
 *   npm run keys -- create|list|rotate|revoke|push|verify|audit --app <id> [flags]
 *
 * Never prints secret values except once on create/rotate (stdout only).
 * `push` defaults to dry-run; pass --apply to write secrets.
 *
 * Needs Node 22.18+ (loads accounts TypeScript helpers directly).
 */
import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, unlinkSync, mkdtempSync } from "node:fs";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  createApiKey,
  introspectKey,
  isAppId,
  keyStatus,
  neonKeyStore,
  revokeApiKey,
  rotateApiKey,
  toPublicKey,
  DEFAULT_OVERLAP_HOURS,
  verifyLocalAnalyticsKey,
} from "../apps/accounts/src/keys.ts";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const REGISTRY_PATH = join(ROOT, "keys/apps.json");

function usage(code = 1) {
  console.error(`Usage:
  npm run keys -- create  --app <id> [--label text] [--env staging|production] [--database-url-file <f>]
  npm run keys -- list    [--app <id>] [--env ...] [--database-url-file <f>]
  npm run keys -- rotate  --app <id> [--overlap-hours N] [--key-id <uuid>] [--env ...] [--database-url-file <f>]
  npm run keys -- revoke  --app <id> --key-id <uuid> --yes [--env ...] [--database-url-file <f>]
  npm run keys -- push    --app <id> --key-file <f> [--env ...] [--apply]   # dry-run by default
  npm run keys -- verify  --app <id> --key-file <f> [--env ...] [--database-url-file <f>] [--url <base>]
  npm run keys -- audit   [--app <id>] [--env ...] [--database-url-file <f>]
  npm run keys -- bootstrap --all [--dry-run] [--rotate] [--env ...] [--database-url-file <f>] [--yes]

Apps: home fq spzero lifebalance budget networth live balinca calculator accounts marketing cafe
`);
  process.exit(code);
}

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      out._.push(a);
      continue;
    }
    const key = a.slice(2);
    if (["yes", "apply", "dry-run", "help", "all", "rotate"].includes(key)) {
      out[key] = true;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--"))
      throw new Error(`missing value for --${key}`);
    out[key] = value;
    i++;
  }
  return out;
}

function loadRegistry() {
  return JSON.parse(readFileSync(REGISTRY_PATH, "utf8"));
}

function appEntry(registry, id) {
  const app = (registry.apps || []).find((a) => a.id === id);
  if (!app) throw new Error(`unknown app "${id}" - see keys/apps.json`);
  return app;
}

function setupStore(args) {
  const envName = args.env || "staging";
  if (!["staging", "production"].includes(envName))
    throw new Error("--env must be staging or production");
  if (
    envName === "production" &&
    ["create", "rotate", "revoke", "bootstrap"].includes(args._[0]) &&
    !args.yes
  ) {
    throw new Error("this changes PRODUCTION accounts keys; re-run with --yes");
  }
  const url = args["database-url-file"]
    ? readFileSync(args["database-url-file"], "utf8").trim()
    : process.env.DATABASE_URL?.trim();
  if (!url)
    throw new Error("set DATABASE_URL or pass --database-url-file (accounts Neon for --env)");
  return {
    store: neonKeyStore({ DATABASE_URL: url }),
    envName,
    actor: `cli:${userInfo().username}`,
  };
}

function readKeyFile(path) {
  if (!path)
    throw new Error(
      "pass --key-file (a file containing the plaintext key; never paste into shell history)",
    );
  return readFileSync(path, "utf8").trim();
}

function writeTempKey(plaintext) {
  const dir = mkdtempSync(join(tmpdir(), "ls-key-"));
  const file = join(dir, "key.txt");
  writeFileSync(file, plaintext, { mode: 0o600 });
  return file;
}

function run(cmd, cmdArgs, opts = {}) {
  const res = spawnSync(cmd, cmdArgs, {
    stdio: opts.stdio ?? "inherit",
    shell: process.platform === "win32",
    env: opts.env ?? process.env,
    input: opts.input,
    encoding: opts.encoding,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) throw new Error(`${cmd} exited ${res.status}`);
  return res;
}

function dashboardSecretName(appId) {
  return `ANALYTICS_APP_KEY_${String(appId).toUpperCase()}`;
}

function pushPlan(registry, app, envName, secretName) {
  const steps = [];
  const method = app.push?.method;
  const name = app.push?.secretName || secretName || "ANALYTICS_API_KEY";
  if (method === "wrangler-secret") {
    const worker = envName === "staging" ? app.stagingWorkerName || app.workerName : app.workerName;
    const args = ["secret", "put", name];
    if (worker) args.push("--name", worker);
    if (envName === "staging" && app.stagingWorkerName) {
      /* staging workers are often separate names; --env staging when same project */
    } else if (envName === "staging") {
      args.push("--env", "staging");
    }
    steps.push({ kind: "wrangler", args, label: `wrangler ${args.join(" ")}` });
  } else if (method === "pages-secret") {
    const project =
      envName === "staging" ? app.stagingPagesProject || app.pagesProject : app.pagesProject;
    steps.push({
      kind: "pages",
      project,
      secretName: name,
      label: `wrangler pages secret put ${name} --project-name ${project}`,
    });
  } else if (method === "firebase-secret") {
    const project = app.firebaseProject;
    steps.push({
      kind: "firebase",
      project,
      secretName: name,
      label: `firebase functions:secrets:set ${name} --project ${project}`,
    });
  } else {
    throw new Error(`unsupported push method for ${app.id}`);
  }

  const dash = registry.dashboard;
  if (dash?.push?.method === "wrangler-secret") {
    const worker =
      envName === "staging" ? dash.stagingWorkerName || dash.workerName : dash.workerName;
    const dName = dashboardSecretName(app.id);
    const args = ["secret", "put", dName, "--name", worker];
    steps.push({ kind: "wrangler", args, label: `wrangler ${args.join(" ")} (dashboard)` });
  }
  return steps;
}

async function cmdCreate(args) {
  const app = args.app;
  if (!isAppId(app)) throw new Error(`--app must be one of the registry ids`);
  const { store, actor } = setupStore(args);
  const { record, plaintext } = await createApiKey(store, {
    app,
    label: args.label,
    createdBy: actor,
  });
  console.log(JSON.stringify(toPublicKey(record), null, 2));
  console.log("---");
  console.log("plaintext (copy once, then store via push --key-file):");
  console.log(plaintext);
}

async function cmdList(args) {
  const { store } = setupStore(args);
  if (args.app && !isAppId(args.app)) throw new Error("invalid --app");
  const rows = await store.list(args.app);
  console.log(
    JSON.stringify(
      rows.map((r) => toPublicKey(r)),
      null,
      2,
    ),
  );
}

async function cmdRotate(args) {
  const app = args.app;
  if (!isAppId(app)) throw new Error("invalid --app");
  const { store, actor } = setupStore(args);
  const overlap =
    args["overlap-hours"] != null ? Number(args["overlap-hours"]) : DEFAULT_OVERLAP_HOURS;
  const { record, plaintext, retiring } = await rotateApiKey(store, {
    app,
    label: args.label,
    createdBy: actor,
    overlapHours: overlap,
    keyId: args["key-id"],
  });
  console.log(
    JSON.stringify({ key: toPublicKey(record), retiring: retiring.map(toPublicKey) }, null, 2),
  );
  console.log("---");
  console.log("plaintext (copy once, then store via push --key-file):");
  console.log(plaintext);
}

async function cmdRevoke(args) {
  if (!args["key-id"]) throw new Error("--key-id is required");
  if (!args.yes) throw new Error("re-run with --yes to revoke");
  const { store, actor } = setupStore(args);
  const row = await revokeApiKey(store, { id: args["key-id"], actor });
  if (!row) throw new Error("key not found or already revoked");
  if (args.app && row.app !== args.app) throw new Error("key does not belong to --app");
  console.log(JSON.stringify(toPublicKey(row), null, 2));
}

async function cmdPush(args) {
  const appId = args.app;
  if (!isAppId(appId)) throw new Error("invalid --app");
  const registry = loadRegistry();
  const app = appEntry(registry, appId);
  const envName = args.env || "staging";
  const plaintext = readKeyFile(args["key-file"]);
  const apply = Boolean(args.apply) && !args["dry-run"];
  const steps = pushPlan(registry, app, envName, app.push?.secretName);
  console.log(apply ? "APPLY mode - writing secrets" : "DRY-RUN (default) - pass --apply to write");
  for (const step of steps) {
    console.log(`→ ${step.label}`);
    if (!apply) continue;
    if (step.kind === "wrangler") {
      run("npx", ["wrangler", ...step.args], {
        input: plaintext,
        stdio: ["pipe", "inherit", "inherit"],
      });
    } else if (step.kind === "pages") {
      run(
        "npx",
        ["wrangler", "pages", "secret", "put", step.secretName, "--project-name", step.project],
        { input: plaintext, stdio: ["pipe", "inherit", "inherit"] },
      );
    } else if (step.kind === "firebase") {
      const file = writeTempKey(plaintext);
      try {
        run("firebase", [
          "functions:secrets:set",
          step.secretName,
          `--project=${step.project}`,
          `--data-file=${file}`,
        ]);
      } finally {
        try {
          unlinkSync(file);
        } catch {
          /* ignore */
        }
      }
    }
  }
  if (!apply) console.log("No secrets were written.");
}

async function cmdVerify(args) {
  const appId = args.app;
  if (!isAppId(appId)) throw new Error("invalid --app");
  const plaintext = readKeyFile(args["key-file"]);
  const registry = loadRegistry();
  const app = appEntry(registry, appId);

  // 1) Registry hash check when DB available
  let registryOk = null;
  try {
    const { store } = setupStore(args);
    const result = await introspectKey(store, plaintext, { expectedApp: appId, touch: false });
    registryOk = result.active === true && result.app === appId;
    console.log(`registry: ${registryOk ? "active" : "inactive"}`);
  } catch (err) {
    console.log(`registry: skipped (${err instanceof Error ? err.message : "no database"})`);
  }

  // 2) Live /summary probe
  const base = (args.url || app.baseUrl || "").replace(/\/$/, "");
  const path = app.analyticsPath || "/api/analytics/v1";
  const url = `${base}${path}/summary`;
  const res = await fetch(url, {
    headers: { authorization: `Bearer ${plaintext}`, accept: "application/json" },
  });
  console.log(`http: ${res.status} ${url}`);
  if (res.status === 200) {
    const body = await res.json();
    console.log(`app field: ${body.app ?? "(missing)"}`);
  } else if (res.status === 503) {
    console.log("remote analytics API disabled (secret unset on the app)");
  }

  // sanity: local compare helper still works
  const local = verifyLocalAnalyticsKey(plaintext, plaintext);
  if (local !== "ok") throw new Error("internal verify helper failed");
  if (registryOk === false) process.exitCode = 2;
  if (res.status !== 200) process.exitCode = 3;
}

async function cmdAudit(args) {
  const { store } = setupStore(args);
  if (args.app && !isAppId(args.app)) throw new Error("invalid --app");
  const rows = await store.listAudit(args.app, 100);
  console.log(
    JSON.stringify(
      rows.map((e) => ({
        id: e.id,
        keyId: e.keyId,
        app: e.app,
        action: e.action,
        actor: e.actor,
        detail: e.detail,
        createdAt: e.createdAt.toISOString(),
      })),
      null,
      2,
    ),
  );
}

function activeKeys(rows) {
  const now = Date.now();
  return rows.filter((k) => keyStatus(k, now) === "active" || keyStatus(k, now) === "overlapping");
}

async function pushPlaintext(registry, app, envName, plaintext, { apply }) {
  const steps = pushPlan(registry, app, envName, app.push?.secretName);
  for (const step of steps) {
    console.log(`  → ${step.label}`);
    if (!apply) continue;
    if (step.kind === "wrangler") {
      run("npx", ["wrangler", ...step.args], {
        input: plaintext,
        stdio: ["pipe", "inherit", "inherit"],
      });
    } else if (step.kind === "pages") {
      run(
        "npx",
        ["wrangler", "pages", "secret", "put", step.secretName, "--project-name", step.project],
        { input: plaintext, stdio: ["pipe", "inherit", "inherit"] },
      );
    } else if (step.kind === "firebase") {
      const file = writeTempKey(plaintext);
      try {
        run("firebase", [
          "functions:secrets:set",
          step.secretName,
          `--project=${step.project}`,
          `--data-file=${file}`,
        ]);
      } finally {
        try {
          unlinkSync(file);
        } catch {
          /* ignore */
        }
      }
    }
  }
}

/**
 * Create one analytics:read key per registry app and push to the app + dashboard.
 * Idempotent: skips apps with an active key unless --rotate. --dry-run prints the plan only.
 */
async function cmdBootstrap(args) {
  if (!args.all) throw new Error("pass --all (bootstrap every app in keys/apps.json)");
  const dryRun = Boolean(args["dry-run"]);
  const doRotate = Boolean(args.rotate);
  const { store, actor, envName } = setupStore(args);
  const registry = loadRegistry();
  const apps = registry.apps || [];
  console.log(
    dryRun
      ? `BOOTSTRAP dry-run (${envName}) - no DB writes, no secret puts`
      : `BOOTSTRAP apply (${envName}) - create/rotate + push secrets`,
  );

  const summary = { created: [], rotated: [], skipped: [], failed: [] };

  for (const app of apps) {
    const appId = app.id;
    if (!isAppId(appId)) {
      console.log(`[${appId}] skip - not a known AppId`);
      summary.skipped.push({ app: appId, reason: "unknown_app" });
      continue;
    }
    const existing = activeKeys(await store.list(appId));
    if (existing.length > 0 && !doRotate) {
      console.log(
        `[${appId}] skip - ${existing.length} active key(s) (prefix ${existing.map((k) => k.keyPrefix).join(",")}); pass --rotate to replace`,
      );
      summary.skipped.push({
        app: appId,
        reason: "active_key",
        prefixes: existing.map((k) => k.keyPrefix),
      });
      continue;
    }

    if (dryRun) {
      const action = existing.length > 0 && doRotate ? "rotate+push" : "create+push";
      console.log(`[${appId}] would ${action}`);
      if (existing.length > 0 && doRotate) summary.rotated.push(appId);
      else summary.created.push(appId);
      continue;
    }

    try {
      let plaintext;
      let record;
      if (existing.length > 0 && doRotate) {
        const overlap =
          args["overlap-hours"] != null ? Number(args["overlap-hours"]) : DEFAULT_OVERLAP_HOURS;
        const result = await rotateApiKey(store, {
          app: appId,
          label: args.label || "analytics",
          createdBy: actor,
          overlapHours: overlap,
        });
        record = result.record;
        plaintext = result.plaintext;
        console.log(`[${appId}] rotated → ${record.keyPrefix}`);
        summary.rotated.push(appId);
      } else {
        const result = await createApiKey(store, {
          app: appId,
          label: args.label || "analytics",
          createdBy: actor,
        });
        record = result.record;
        plaintext = result.plaintext;
        console.log(`[${appId}] created → ${record.keyPrefix}`);
        summary.created.push(appId);
      }
      // Push without printing plaintext (temp file / stdin only).
      await pushPlaintext(registry, app, envName, plaintext, { apply: true });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`[${appId}] FAILED: ${message}`);
      summary.failed.push({ app: appId, error: message });
    }
  }

  console.log("---");
  console.log(
    JSON.stringify(
      {
        env: envName,
        dryRun,
        rotate: doRotate,
        created: summary.created,
        rotated: summary.rotated,
        skipped: summary.skipped.map((s) => s.app),
        failed: summary.failed,
      },
      null,
      2,
    ),
  );
  if (summary.failed.length) process.exitCode = 1;
}

const handlers = {
  create: cmdCreate,
  list: cmdList,
  rotate: cmdRotate,
  revoke: cmdRevoke,
  push: cmdPush,
  verify: cmdVerify,
  audit: cmdAudit,
  bootstrap: cmdBootstrap,
};

const args = parseArgs(process.argv.slice(2));
if (args.help || !args._[0]) usage(args.help ? 0 : 1);
const cmd = args._[0];
const handler = handlers[cmd];
if (!handler) usage(1);

handler(args).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
