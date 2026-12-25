/**
 * Fills a pull request's own database with the sample people and organisations from seed.ts.
 * Run by .github/workflows/accounts-preview.yml, once, right after the migrations.
 */
import { neonAccessStore } from "../src/access";
import { createApp } from "../src/app";
import { createAuth } from "../src/auth";
import { connect } from "../src/db";
import type { Env } from "../src/env";
import { seed } from "./seed";
import { FakeStripe } from "./stripe";

const { DATABASE_URL, BETTER_AUTH_SECRET, ACCOUNTS_URL, PREVIEW_PASSWORD } = process.env;
if (!DATABASE_URL || !BETTER_AUTH_SECRET || !ACCOUNTS_URL || !PREVIEW_PASSWORD) {
  throw new Error("Set DATABASE_URL, BETTER_AUTH_SECRET, ACCOUNTS_URL and PREVIEW_PASSWORD.");
}
const env: Env = {
  DATABASE_URL,
  BETTER_AUTH_SECRET,
  ACCOUNTS_URL,
  COOKIE_PREFIX: "lifesmart-preview",
  SIGNUP_MODE: "open",
  OIDC_PROVIDER_ENABLED: "true",
};
const sql = connect(env);
const [{ n }] = (await sql.query(`SELECT count(*)::int AS n FROM "user"`)) as [{ n: number }];
if (n > 0) {
  console.log("Already filled.");
} else {
  // Sample subscriptions to look at. Payments are off in previews, so nothing can change them.
  const stripe = new FakeStripe();
  const offline = (async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input).startsWith("https://api.pwnedpasswords.com/")
      ? new Response("")
      : (stripe.answer(String(input), init) ??
        new Response("Not available in previews", { status: 503 }))) as typeof fetch;
  const app = createApp({
    auth: (e) => createAuth(e, { access: neonAccessStore(e), rateLimit: false, fetch: offline }),
    fetch: offline,
  });
  await seed(app, env, sql, stripe, offline);
  console.log("Filled with sample people and organisations.");
}
