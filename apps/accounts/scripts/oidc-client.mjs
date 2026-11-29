#!/usr/bin/env node
// Registers (or updates) a first-party OIDC client in the accounts database.
//
//   DATABASE_URL=... node scripts/oidc-client.mjs --id buzzer-staging --name "Buzzer (staging)" \
//     --redirect https://staging.lifesmart.live/api/auth/oauth2/callback/lifesmart --out ./buzzer-client.json
//
// First-party clients skip the consent screen. The client secret is generated here, stored
// hashed (SHA-256, base64url: see src/oidc.ts) and written ONLY to --out (never printed).
// Re-running with the same --id rotates the secret and replaces the redirect URIs.
import { neon } from "@neondatabase/serverless";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

export function hashClientSecret(secret) {
  return createHash("sha256").update(secret).digest("base64url");
}

function parseArgs(argv) {
  const out = { redirect: [] };
  for (let i = 0; i < argv.length; i += 2) {
    const key = argv[i]?.replace(/^--/, "");
    const value = argv[i + 1];
    if (!key || value === undefined) throw new Error(`missing value for ${argv[i]}`);
    if (key === "redirect") out.redirect.push(value);
    else out[key] = value;
  }
  return out;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const url = process.env.DATABASE_URL;
  if (!url) throw new Error("DATABASE_URL is not set");
  if (!args.id || !args.name || !args.redirect.length || !args.out) {
    throw new Error(
      "usage: --id <client_id> --name <name> --redirect <uri> [--redirect <uri>] --out <file>",
    );
  }
  for (const r of args.redirect) {
    const u = new URL(r);
    if (u.protocol !== "https:" && u.hostname !== "localhost")
      throw new Error(`redirect must be https: ${r}`);
  }
  const secret = randomBytes(32).toString("base64url");
  const sql = neon(url);
  await sql`
    INSERT INTO oauth_client (id, client_id, client_secret, name, redirect_uris, skip_consent, disabled,
      token_endpoint_auth_method, grant_types, response_types, require_pkce, created_at, updated_at)
    VALUES (${randomUUID()}, ${args.id}, ${hashClientSecret(secret)}, ${args.name}, ${args.redirect}, true, false,
      'client_secret_basic', ${["authorization_code", "refresh_token"]}, ${["code"]}, true, now(), now())
    ON CONFLICT (client_id) DO UPDATE SET client_secret = EXCLUDED.client_secret, name = EXCLUDED.name,
      redirect_uris = EXCLUDED.redirect_uris, disabled = false, updated_at = now()`;
  writeFileSync(args.out, JSON.stringify({ client_id: args.id, client_secret: secret }), {
    mode: 0o600,
  });
  console.log(`client ${args.id} saved; credentials written to ${args.out}`);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err.message);
    process.exit(1);
  });
}
