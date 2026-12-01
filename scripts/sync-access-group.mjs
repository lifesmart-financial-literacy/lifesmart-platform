#!/usr/bin/env node
/**
 * Sync the Cloudflare Access group `lifesmart-registered-staff` from the
 * lifesmart-accounts database.
 *
 * The group holds registered staff/admin emails that are NOT on the
 * @lifesmartfinance.com domain (that domain is allowed by its own rule).
 * Members are users that are not banned/disabled, have a verified email, and are
 * either role `admin` or have an employee_type set.
 *
 * Usage:
 *   node scripts/sync-access-group.mjs [--dry-run] [--emails-file emails.json]
 *
 * Env:
 *   CF_API_TOKEN     token with "Access: Organizations, Identity Providers, and Groups Edit"
 *   CF_ACCOUNT_ID    Cloudflare account id
 *   DATABASE_URL     accounts DB connection string (needs the `psql` client); not needed with --emails-file
 *   ACCESS_GROUP_NAME  optional, default lifesmart-registered-staff
 *
 * Output is counts only; emails are never printed.
 */
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const DOMAIN = "lifesmartfinance.com";
const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const fileIdx = args.indexOf("--emails-file");
const emailsFile = fileIdx >= 0 ? args[fileIdx + 1] : undefined;
const groupName = process.env.ACCESS_GROUP_NAME ?? "lifesmart-registered-staff";

const QUERY = `select lower(email) from "user"
  where coalesce(banned, false) = false
    and email_verified
    and (role = 'admin' or employee_type is not null)
    and lower(email) not like '%@${DOMAIN}'
  order by 1`;

function loadEmails() {
  if (emailsFile) return JSON.parse(readFileSync(emailsFile, "utf8"));
  if (!process.env.DATABASE_URL) throw new Error("Set DATABASE_URL or pass --emails-file");
  const r = spawnSync("psql", [process.env.DATABASE_URL, "-At", "-c", QUERY], { encoding: "utf8" });
  if (r.status !== 0) throw new Error("psql failed");
  return r.stdout
    .split("\n")
    .map((s) => s.trim())
    .filter(Boolean);
}

async function cf(method, path, body) {
  const res = await fetch(`https://api.cloudflare.com/client/v4${path}`, {
    method,
    headers: {
      Authorization: `Bearer ${process.env.CF_API_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = await res.json();
  if (!json.success)
    throw new Error(`${method} ${path}: ${json.errors?.map((e) => e.message).join("; ")}`);
  return json.result;
}

const accountId = process.env.CF_ACCOUNT_ID;
if (!accountId || !process.env.CF_API_TOKEN)
  throw new Error("CF_ACCOUNT_ID and CF_API_TOKEN are required");

const emails = [...new Set(loadEmails().map((e) => String(e).toLowerCase()))].filter(
  (e) => !e.endsWith(`@${DOMAIN}`),
);
const groups = await cf("GET", `/accounts/${accountId}/access/groups`);
const group = groups.find((g) => g.name === groupName);
const current = new Set((group?.include ?? []).map((i) => i.email?.email).filter(Boolean));
const added = emails.filter((e) => !current.has(e)).length;
const removed = [...current].filter((e) => !emails.includes(e)).length;
console.log(
  `group=${groupName} desired=${emails.length} current=${current.size} add=${added} remove=${removed}${dryRun ? " (dry run)" : ""}`,
);

if (!dryRun && (added || removed || !group)) {
  const body = { name: groupName, include: emails.map((email) => ({ email: { email } })) };
  if (group) await cf("PUT", `/accounts/${accountId}/access/groups/${group.id}`, body);
  else await cf("POST", `/accounts/${accountId}/access/groups`, body);
  console.log("group updated");
}
