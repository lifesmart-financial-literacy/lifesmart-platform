#!/usr/bin/env node
/**
 * Access-level CLI for accounts.
 *
 *   npm run access -- list --env staging --database-url-file <f>
 *   npm run access -- explain --env production --email a@b.co --database-url-file <f>
 *   npm run access -- set --env production --email a@b.co --level staff --yes --database-url-file <f>
 *
 * Production changes need --yes. Audit-logged as cli:<user>.
 */
import { neon } from "@neondatabase/serverless";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { userInfo } from "node:os";
import { neonAccessStore, normalizeEmail, isEmail } from "../src/access.ts";
import {
  ACCESS_LEVELS,
  ACCESS_LEVEL_IDS,
  guardRoleAssignment,
  withAccessLevel,
  primaryAccessLevel,
  isAccessLevelId,
} from "../src/rbac.ts";
import {
  ALWAYS_OWNER_EMAILS,
  isAlwaysOwnerEmail,
} from "../../../packages/permissions/src/index.ts";

const ACCOUNTS_URLS = {
  staging: "https://staging-accounts.lifesmartfinance.com",
  production: "https://accounts.lifesmartfinance.com",
};

function parseArgs(argv) {
  const out = { _: [] };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith("--")) {
      out._.push(a);
      continue;
    }
    const key = a.replace(/^--/, "");
    if (["yes"].includes(key)) {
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

function setup(args, { change }) {
  const accountsUrl = ACCOUNTS_URLS[args.env];
  if (!accountsUrl) throw new Error("--env must be staging or production");
  if (change && args.env === "production" && !args.yes) {
    throw new Error("this changes PRODUCTION accounts; re-run with --yes");
  }
  const url = args["database-url-file"]
    ? readFileSync(args["database-url-file"], "utf8").trim()
    : process.env.DATABASE_URL?.trim();
  if (!url) throw new Error("set DATABASE_URL or pass --database-url-file");
  const sql = neon(url);
  const access = neonAccessStore({ DATABASE_URL: url, ACCOUNTS_URL: accountsUrl });
  const actor = `cli:${userInfo().username}`;
  const audit = (action, target, detail) =>
    sql.query(
      `INSERT INTO audit_log (id, actor_id, actor_email, action, target, detail) VALUES ($1, NULL, $2, $3, $4, $5)`,
      [randomUUID(), actor, action, target, detail ? JSON.stringify(detail) : null],
    );
  return { sql, access, audit };
}

function emailArg(args) {
  const email = normalizeEmail(String(args.email ?? ""));
  if (!isEmail(email)) throw new Error("--email must be an email address");
  return email;
}

function levelArg(args) {
  const raw = String(args.level ?? args._[1] ?? "")
    .trim()
    .toLowerCase();
  if (!isAccessLevelId(raw)) {
    throw new Error(`--level must be one of: ${ACCESS_LEVEL_IDS.join(", ")}`);
  }
  return raw;
}

async function cmdList(args) {
  const { access } = setup(args, { change: false });
  await access.ensureSystemRoles();
  console.log("Access levels (high → low):\n");
  for (const id of ACCESS_LEVEL_IDS) {
    const l = ACCESS_LEVELS[id];
    console.log(
      `${l.name.padEnd(12)}  ${l.permissions.length.toString().padStart(2)} keys  ${l.summary}`,
    );
  }
  console.log("\nAlways-owner emails:");
  for (const e of ALWAYS_OWNER_EMAILS) console.log(`  ${e}`);
}

async function cmdExplain(args) {
  const { sql, access } = setup(args, { change: false });
  const email = emailArg(args);
  await access.ensureSystemRoles();
  const users = await sql.query(`SELECT id, email, role, banned FROM "user" WHERE email = $1`, [
    email,
  ]);
  if (!users[0]) {
    console.log(`No account for ${email}.`);
    if (isAlwaysOwnerEmail(email)) {
      console.log(
        "They are on the always-owner list: Owner will apply on first sign-up / sign-in.",
      );
    }
    return;
  }
  const u = users[0];
  const effective = await access.effectivePermissions(u.id, {
    email: u.email,
    legacyAdmin: u.role === "admin",
  });
  const level = effective.accessLevel ?? primaryAccessLevel(effective.roleIds);
  console.log(`${u.email}`);
  console.log(`  access level : ${level ?? "(none)"}`);
  console.log(
    `  owner        : ${effective.owner ? "yes" : "no"}${effective.alwaysOwner ? " (always-owner email)" : ""}`,
  );
  console.log(`  legacy admin : ${effective.legacyAdmin ? "yes" : "no"}`);
  console.log(`  disabled     : ${u.banned ? "yes" : "no"}`);
  console.log(`  roles        : ${effective.roleIds.join(", ") || "(none)"}`);
  console.log(`  permissions  : ${effective.permissions.length} keys`);
  if (effective.permissionsClaim?.includes("*"))
    console.log(`  claim        : * + ${effective.permissions.length} keys`);
  if (effective.overrides?.length) {
    console.log("  overrides:");
    for (const o of effective.overrides) {
      console.log(`    ${o.effect} ${o.permission}${o.reason ? ` (${o.reason})` : ""}`);
    }
  }
  if (level) {
    console.log(`\n${ACCESS_LEVELS[level].name}: ${ACCESS_LEVELS[level].summary}`);
  }
}

async function cmdSet(args) {
  const { sql, access, audit } = setup(args, { change: true });
  const email = emailArg(args);
  const level = levelArg(args);
  await access.ensureSystemRoles();
  const users = await sql.query(`SELECT id, email, role FROM "user" WHERE email = $1`, [email]);
  if (!users[0]) throw new Error(`no account for ${email}`);
  const u = users[0];
  const previous = await access.getUserRoleIds(u.id);
  const next = withAccessLevel(previous, level);
  const blocked = guardRoleAssignment({
    email: u.email,
    nextRoleIds: next,
    previousRoleIds:
      u.role === "admin" || previous.includes("admin") || previous.includes("owner")
        ? [...new Set([...previous, "admin"])]
        : previous,
    adminCount: await access.countAdmins(),
    ownerCount: await access.countOwners(),
    actorIsAdmin: true,
    actorIsOwner: true,
    actorLevel: "owner",
  });
  if (blocked) throw new Error(blocked.error);
  await access.setUserRoleIds(u.id, next);
  await audit("access_level.set", email, {
    userId: u.id,
    via: "cli",
    from: previous,
    to: next,
    level,
  });
  console.log(`Set ${email} to ${ACCESS_LEVELS[level].name}.`);
}

const commands = {
  list: cmdList,
  explain: cmdExplain,
  set: cmdSet,
};

const args = parseArgs(process.argv.slice(2));
const cmd = args._[0];
if (!cmd || !commands[cmd]) {
  console.error(`Usage:
  npm run access -- list --env <staging|production> --database-url-file <f>
  npm run access -- explain --env <…> --email <email> --database-url-file <f>
  npm run access -- set --env <…> --email <email> --level <${ACCESS_LEVEL_IDS.join("|")}> [--yes] --database-url-file <f>`);
  process.exit(1);
}
commands[cmd](args).catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
