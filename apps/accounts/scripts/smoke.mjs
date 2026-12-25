#!/usr/bin/env node
//   npm run smoke -- https://staging-accounts.lifesmartfinance.com
import { smoke } from "./lib/smoke.mjs";

const base = process.argv[2];
if (!base) {
  console.error("Say which site: npm run smoke -- https://staging-accounts.lifesmartfinance.com");
  process.exit(2);
}
const { state } = await smoke(base, { log: console.log, tries: 2, waitMs: 2000 });
if (state === "blocked")
  console.log("Cloudflare's bot check answered instead of the site, so this says nothing.");
process.exitCode = state === "failed" ? 1 : 0;
