#!/usr/bin/env node
// Copies packages/analytics into apps/accounts, where client/analytics.ts bundles it.
//
//   npm run build -w @lifesmart-financial-literacy/analytics
//   node apps/accounts/scripts/embed-analytics.mjs
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";

const here = dirname(fileURLToPath(import.meta.url));
const accountsRoot = resolve(here, "..");
const repoRoot = resolve(accountsRoot, "../..");
const vendorDir = join(accountsRoot, "src/lib/lifesmart-analytics");
const vendorScript = join(repoRoot, "packages/analytics/scripts/vendor.mjs");

const vendor = spawnSync(process.execPath, [vendorScript, vendorDir], { stdio: "inherit" });
process.exit(vendor.status ?? 1);
