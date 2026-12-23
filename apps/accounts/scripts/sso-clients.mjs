// Onboard an app to LifeSmart single sign-on (accounts.lifesmartfinance.com).
// Guide: docs/add-sso-to-an-app.md. Run from apps/accounts (npm ci first).
//
//   npm run sso:add-client -- --env staging --app myapp --name "My App" --origin https://myapp-staging.lifesmartfinance.com
//   npm run sso:list-clients -- --env staging
//   npm run sso:remove-client -- --env staging --app myapp
//   npm run sso:firebase-projects -- --key home-sa.json --key quiz-sa.json --out firebase-accounts.json
//
// The database comes from DATABASE_URL or --database-url-file <file> (one line, the Neon
// connection string of the accounts database for that environment). Production writes need
// --yes. The client secret is generated here, stored hashed, and written ONLY to --out
// (mode 600); it is never printed. Delete the --out file once the secret is in the app's
// secret store.
import { neon } from "@neondatabase/serverless";
import { randomBytes, randomUUID } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { hashClientSecret } from "./oidc-client.mjs";

export const ENVIRONMENTS = {
  staging: { issuer: "https://staging-accounts.lifesmartfinance.com/api/auth", suffix: "-staging" },
  production: { issuer: "https://accounts.lifesmartfinance.com/api/auth", suffix: "" },
};

/** Better Auth genericOAuth callback for provider id "lifesmart". */
export const CALLBACK_PATH = "/api/auth/callback/lifesmart";

export function parseArgs(argv) {
  const out = { redirect: [], origin: [], key: [] };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i].replace(/^--/, "");
    if (key === "yes" || key === "no-launcher") {
      out[key] = true;
      continue;
    }
    const value = argv[i + 1];
    if (value === undefined || value.startsWith("--"))
      throw new Error(`missing value for --${key}`);
    i++;
    if (Array.isArray(out[key])) out[key].push(value);
    else out[key] = value;
  }
  return out;
}

function envOf(args) {
  const env = ENVIRONMENTS[args.env];
  if (!env) throw new Error("--env must be staging or production");
  return env;
}

/** Works out the client id and redirect URIs, and checks them. Pure, so it is unit tested. */
export function planClient(args) {
  const env = envOf(args);
  if (!args.app || !/^[a-z][a-z0-9-]{1,40}$/.test(args.app))
    throw new Error("--app must be a short lowercase slug, e.g. networth");
  const clientId = args.app + env.suffix;
  const redirects = [
    ...args.origin.map((o) => new URL(CALLBACK_PATH, new URL(o).origin).toString()),
    ...args.redirect,
  ];
  if (!redirects.length) throw new Error("give at least one --origin or --redirect");
  for (const r of redirects) {
    const u = new URL(r);
    if (u.protocol !== "https:" && u.hostname !== "localhost")
      throw new Error(`redirect must be https: ${r}`);
    if (u.hash) throw new Error(`redirect must not have a #fragment: ${r}`);
  }
  const name = args.name ?? args.app;
  const firstOrigin = redirects[0] ? new URL(redirects[0]).origin : "";
  const launchUrl = args.url || firstOrigin;
  const stagingUrl =
    args["staging-url"] || (args.env === "staging" ? firstOrigin : undefined);
  return {
    clientId,
    name: args.env === "staging" && !/staging/i.test(name) ? `${name} (staging)` : name,
    redirects: [...new Set(redirects)],
    issuer: env.issuer,
    launcher: !args["no-launcher"],
    url: launchUrl || undefined,
    stagingUrl: stagingUrl || undefined,
    description: args.description || undefined,
    icon: args.icon || undefined,
    toolId: args.tool || undefined,
  };
}

/** What the app needs, as text. The secret itself is only referenced, never included. */
export function appInstructions(plan, outFile, env) {
  return [
    ``,
    `Done. Give the app these settings for ${env}:`,
    ``,
    `  vars (wrangler.toml / wrangler.jsonc, ${env} section; not secret):`,
    `    LIFESMART_SSO_ENABLED = "true"      # the on/off switch; "false" hides the button`,
    `    LIFESMART_SSO_ISSUER  = "${plan.issuer}"`,
    ``,
    `  secrets (values are in ${outFile}):`,
    `    LIFESMART_SSO_CLIENT_ID      (= ${plan.clientId})`,
    `    LIFESMART_SSO_CLIENT_SECRET`,
    `  e.g.  node -e "process.stdout.write(require(require('path').resolve('${outFile.replace(/\\/g, "/")}')).client_secret)" | npx wrangler secret put LIFESMART_SSO_CLIENT_SECRET${env === "staging" ? " --env staging" : ""}`,
    ``,
    `  Redirect URIs registered:`,
    ...plan.redirects.map((r) => `    ${r}`),
    ``,
    `Then delete ${outFile}. Checklist: docs/add-sso-to-an-app.md`,
  ].join("\n");
}

/**
 * Builds the FIREBASE_SERVICE_ACCOUNTS secret ({ "<projectId>": <key JSON> }) from key files,
 * for apps that use the Firebase custom-token bridge (POST /api/firebase-token).
 */
export function mergeServiceAccounts(keys) {
  const out = {};
  for (const key of keys) {
    if (
      !key ||
      key.type !== "service_account" ||
      !key.project_id ||
      !key.private_key ||
      !key.client_email
    )
      throw new Error("each --key must be a Google service-account key JSON");
    out[key.project_id] = key;
  }
  if (!Object.keys(out).length) throw new Error("give at least one --key");
  return out;
}

function databaseUrl(args) {
  if (args["database-url-file"]) return readFileSync(args["database-url-file"], "utf8").trim();
  if (process.env.DATABASE_URL) return process.env.DATABASE_URL.trim();
  throw new Error("set DATABASE_URL or pass --database-url-file (the accounts DB for --env)");
}

function guardProduction(args) {
  if (args.env === "production" && !args.yes)
    throw new Error("this changes PRODUCTION sign-in; re-run with --yes");
}

async function add(args) {
  const plan = planClient(args);
  guardProduction(args);
  const outFile = args.out ?? `${plan.clientId}-client.json`;
  if (existsSync(outFile) && !args.yes)
    throw new Error(`${outFile} exists; delete it or pass --yes`);
  const sql = neon(databaseUrl(args));
  const existing = await sql`SELECT client_id FROM oauth_client WHERE client_id = ${plan.clientId}`;
  const secret = randomBytes(32).toString("base64url");
  const metadata = {
    launcher: plan.launcher,
    description: plan.description ?? null,
    stagingUrl: plan.stagingUrl ?? null,
    toolId: plan.toolId ?? null,
    icon: plan.icon ?? null,
  };
  await sql`
    INSERT INTO oauth_client (id, client_id, client_secret, name, redirect_uris, skip_consent, disabled,
      token_endpoint_auth_method, grant_types, response_types, require_pkce, uri, icon, metadata, created_at, updated_at)
    VALUES (${randomUUID()}, ${plan.clientId}, ${hashClientSecret(secret)}, ${plan.name}, ${plan.redirects}, true, false,
      'client_secret_basic', ${["authorization_code", "refresh_token"]}, ${["code"]}, true,
      ${plan.url ?? null}, ${plan.icon ?? null}, ${metadata}, now(), now())
    ON CONFLICT (client_id) DO UPDATE SET client_secret = EXCLUDED.client_secret, name = EXCLUDED.name,
      redirect_uris = EXCLUDED.redirect_uris, disabled = false, uri = EXCLUDED.uri, icon = EXCLUDED.icon,
      metadata = EXCLUDED.metadata, updated_at = now()`;
  writeFileSync(
    outFile,
    JSON.stringify(
      { client_id: plan.clientId, client_secret: secret, issuer: plan.issuer },
      null,
      2,
    ),
    { mode: 0o600 },
  );
  console.log(
    `${existing.length ? "Updated (secret ROTATED: update the app's secret)" : "Registered"} ${plan.clientId} on ${args.env}.`,
  );
  console.log(appInstructions(plan, outFile, args.env));
}

async function list(args) {
  envOf(args);
  const sql = neon(databaseUrl(args));
  const rows =
    await sql`SELECT client_id, name, redirect_uris, disabled, created_at FROM oauth_client ORDER BY created_at`;
  for (const r of rows)
    console.log(
      `${r.client_id}${r.disabled ? " (disabled)" : ""}  ${r.name}\n    ${r.redirect_uris.join("\n    ")}`,
    );
  if (!rows.length) console.log("(no clients)");
}

async function remove(args) {
  const env = envOf(args);
  guardProduction(args);
  const clientId = args.id ?? (args.app ? args.app + env.suffix : undefined);
  if (!clientId) throw new Error("give --app <slug> or --id <client_id>");
  const sql = neon(databaseUrl(args));
  if (args.disable) {
    const r =
      await sql`UPDATE oauth_client SET disabled = true, updated_at = now() WHERE client_id = ${clientId} RETURNING client_id`;
    console.log(
      r.length
        ? `Disabled ${clientId} (re-enable by running add again).`
        : `No client ${clientId}.`,
    );
    return;
  }
  // Tokens, consents and resources cascade (migrations/0002_oidc.sql).
  const r = await sql`DELETE FROM oauth_client WHERE client_id = ${clientId} RETURNING client_id`;
  console.log(
    r.length
      ? `Removed ${clientId}. Users can no longer sign in to it with LifeSmart.`
      : `No client ${clientId}.`,
  );
}

function firebaseProjects(args) {
  const keys = args.key.map((f) => JSON.parse(readFileSync(f, "utf8")));
  const merged = mergeServiceAccounts(keys);
  const outFile = args.out ?? "firebase-service-accounts.json";
  writeFileSync(outFile, JSON.stringify(merged), { mode: 0o600 });
  console.log(`Wrote ${outFile} with projects: ${Object.keys(merged).join(", ")}`);
  console.log(
    [
      ``,
      `This REPLACES the whole secret, so include every project that should keep working`,
      `(production today: lifesmart-home, lifesmart-investing-tool; staging: lifesmart-home,`,
      `lifesmart-investing-staging). Then:`,
      `  Get-Content ${outFile} -Raw | npx wrangler secret put FIREBASE_SERVICE_ACCOUNTS [--env staging]`,
      `and delete ${outFile} and the key files.`,
    ].join("\n"),
  );
}

async function main() {
  const [command, ...rest] = process.argv.slice(2);
  const args = parseArgs(rest);
  if (command === "add") return add(args);
  if (command === "list") return list(args);
  if (command === "remove") return remove(args);
  if (command === "firebase") return firebaseProjects(args);
  throw new Error(
    "usage: sso-clients.mjs add|list|remove|firebase ... (see docs/add-sso-to-an-app.md)",
  );
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(String(err.message).replace(/postgres(ql)?:\/\/\S+/g, "<database url>"));
    process.exit(1);
  });
}
