/**
 * The whole app on this machine with nothing to set up: real migrations on in-process Postgres,
 * sample people and organisations, and an inbox at /local/mail instead of real email.
 *
 *   npm run local            http://localhost:8799, every account's password is in local/password.ts
 *   PORT=9000 npm run local  another port
 */
import { rememberingClient } from "../src/read-once";
import "./clock";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { drizzle } from "drizzle-orm/pglite";
import { createServer } from "node:http";
import { gzipSync } from "node:zlib";
import { createPglite } from "../scripts/lib/pglite.mjs";
import { neonAccessStore } from "../src/access";
import { createApp } from "../src/app";
import { createAuth } from "../src/auth";
import type { Sql } from "../src/db";
import { useSqlConnector } from "../src/db";
import type { Env } from "../src/env";
import { neonAnalyticsStore } from "../src/first-party-analytics";
import { neonMfaStore } from "../src/mfa";
import { oidcSchema } from "../src/oidcSchema";
import { schema } from "../src/schema";
import { LOCAL_PASSWORD } from "./password";
import { FakeStripe, signStripe } from "./stripe";
import { seed } from "./seed";

const port = Number(process.env.PORT ?? 8799);
const origin = `http://localhost:${port}`;
const env: Env = {
  DATABASE_URL: "postgres://in-process",
  BETTER_AUTH_SECRET: "local-development-secret-0123456789-not-used-anywhere-else",
  ACCOUNTS_URL: origin,
  COOKIE_PREFIX: "lifesmart-local",
  SIGNUP_MODE: "open",
  OIDC_PROVIDER_ENABLED: "true",
  RESEND_API_KEY: "local",
  EMAIL_FROM: "LifeSmart <hello@staff.example>",
  GOOGLE_CLIENT_ID: "local",
  GOOGLE_CLIENT_SECRET: "local",
  MICROSOFT_CLIENT_ID: "local",
  MICROSOFT_CLIENT_SECRET: "local",
  LANGUAGES: "cy",
  STRIPE_BILLING_ENABLED: "true",
  STRIPE_SECRET_KEY: "rk_test_local",
  STRIPE_WEBHOOK_SECRET: "whsec_local",
};

interface Mail {
  to: string[];
  subject: string;
  html: string;
  text: string;
}
const inbox: Mail[] = [];
const stripe = new FakeStripe();

/** Nothing leaves this machine: email lands in the inbox and every other service is "down". */
const offline = (async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (url === "https://api.resend.com/emails") {
    inbox.unshift(JSON.parse(String(init?.body)) as Mail);
    return Response.json({ id: `local_${inbox.length}` });
  }
  if (url.startsWith("https://api.pwnedpasswords.com/")) return new Response("");
  const paid = stripe.answer(url, init);
  if (paid) return paid;
  return new Response("Not available locally", { status: 503 });
}) as typeof fetch;

const { pg, sql } = await createPglite();
useSqlConnector(() => sql as Sql);
const all = { ...schema, ...oidcSchema };
const database = drizzleAdapter(drizzle(rememberingClient(pg), { schema: all }), {
  provider: "pg",
  schema: all,
});
const app = createApp({
  auth: (e) =>
    createAuth(e, {
      database,
      analytics: neonAnalyticsStore(e),
      mfa: neonMfaStore(e),
      access: neonAccessStore(e),
      rateLimit: false,
      sql: sql as Sql,
      fetch: offline,
    }),
  sql: () => sql as Sql,
  fetch: offline,
});

// The request log is useful in production and noise here.
const say = console.log;
if (!process.env.VERBOSE) console.log = () => undefined;

await seed(app, env, sql as Sql, stripe, offline);
// From here on, what the pretend Stripe does reaches the app the way the real one's news would.
stripe.onEvent = async (event) => {
  const body = JSON.stringify(event);
  const signature = await signStripe("whsec_local", body);
  await app.request(
    `${origin}/api/webhooks/stripe`,
    { method: "POST", headers: { "stripe-signature": signature }, body },
    env,
  );
};
inbox.length = 0;

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", origin);
    if (url.pathname === "/local/mail") {
      res.setHeader("content-type", "application/json");
      return res.end(JSON.stringify(inbox));
    }
    // Coming back from the payment page means it was paid. There is no real page to pay on here.
    if (url.searchParams.get("paid") === "1") {
      for (const session of stripe.sessions.values()) {
        if (session.status === "open") stripe.pay(session);
      }
    }
    const chunks: Buffer[] = [];
    for await (const chunk of req) chunks.push(chunk as Buffer);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers)) {
      if (value) headers.set(key, String(value));
    }
    // Rate limits are per address, so tests can pretend to be somebody else.
    if (!headers.has("cf-connecting-ip")) headers.set("cf-connecting-ip", "127.0.0.1");
    const out = await app.request(
      url.toString(),
      { method: req.method, headers, body: chunks.length ? Buffer.concat(chunks) : undefined },
      env,
    );
    const cookies = out.headers.getSetCookie();
    res.statusCode = out.status;
    out.headers.forEach((value, key) => {
      if (key !== "set-cookie") res.setHeader(key, value);
    });
    if (cookies.length) res.setHeader("set-cookie", cookies);
    const body = Buffer.from(await out.arrayBuffer());
    // Cloudflare does this for the live site, so sizes and speeds measured here are like it.
    const text = /^(text|application)\/(html|css|javascript|json)/;
    if (
      body.length &&
      /gzip/.test(headers.get("accept-encoding") ?? "") &&
      text.test(out.headers.get("content-type") ?? "")
    ) {
      res.removeHeader("content-length");
      res.setHeader("content-encoding", "gzip");
      return res.end(gzipSync(body));
    }
    res.end(body);
  } catch (error) {
    console.error(error);
    res.statusCode = 500;
    res.end("Local server error");
  }
}).listen(port, () => {
  say(`LifeSmart Accounts on ${origin}`);
  say(`Sign in as owner@staff.example or priya@oakfield.example with "${LOCAL_PASSWORD}"`);
});
