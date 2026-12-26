#!/usr/bin/env node
/**
 * Lets a program that can only run a command use the developer MCP server.
 *
 * It reads one JSON-RPC message per line, posts each to /api/mcp and prints the answer. It holds
 * no rules of its own: the server checks the token and the account behind it every time.
 *
 *   LIFESMART_ACCOUNTS_TOKEN  a token from /admin/mcp. Never put it in a file that is shared.
 *   LIFESMART_ACCOUNTS_URL    another copy of the site. Left out: the live one.
 *   LIFESMART_ACCOUNTS_TOOLS  "all", or categories such as "orgs,billing", to list more tools.
 *
 * Only messages go to standard output. Anything for a person goes to standard error, and neither
 * ever holds the token. See docs/developers/mcp.md.
 */
import { createInterface } from "node:readline";

const token = process.env.LIFESMART_ACCOUNTS_TOKEN?.trim();
const base = process.env.LIFESMART_ACCOUNTS_URL || "https://accounts.lifesmartfinance.com";
const tools = process.env.LIFESMART_ACCOUNTS_TOOLS;

if (!token) {
  console.error("Set LIFESMART_ACCOUNTS_TOKEN to a token from /admin/mcp first.");
  process.exit(1);
}
const url = new URL("/api/mcp", base);
if (tools) url.searchParams.set("tools", tools);
if (url.protocol !== "https:" && !["localhost", "127.0.0.1"].includes(url.hostname)) {
  console.error("LIFESMART_ACCOUNTS_URL must start with https://, so the token stays private.");
  process.exit(1);
}

const failed = (id, message) => ({ jsonrpc: "2.0", id, error: { code: -32000, message } });

async function send(line) {
  let id = null;
  try {
    const message = JSON.parse(line);
    id = message.id ?? null;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        authorization: `Bearer ${token}`,
        "content-type": "application/json",
        accept: "application/json",
      },
      body: line,
      // A redirect could carry the token somewhere else.
      redirect: "error",
      signal: AbortSignal.timeout(60_000),
    });
    const text = await res.text();
    // A notification has no answer.
    if (id === null) return;
    const body = text ? JSON.parse(text) : null;
    if (body?.jsonrpc) return console.log(JSON.stringify(body));
    const wait = res.headers.get("retry-after");
    const why = body?.message ?? `The server answered ${res.status}.`;
    console.log(JSON.stringify(failed(id, wait ? `${why} Try again in ${wait} seconds.` : why)));
  } catch (error) {
    const why = error instanceof SyntaxError ? "That was not JSON." : "Could not reach the server.";
    console.error(why);
    if (id !== null) console.log(JSON.stringify(failed(id, why)));
  }
}

// In order, so an answer never overtakes the one before it.
let last = Promise.resolve();
createInterface({ input: process.stdin }).on("line", (line) => {
  if (line.trim()) last = last.then(() => send(line));
});
