// Deploy an app from the repo root.
// Usage: node scripts/deploy.mjs <accounts|analytics|status> [production|staging]
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const LIFE_SMART_ACCOUNT = "36b0795316e93e38794cd1fd29009be3";
const root = dirname(fileURLToPath(new URL(".", import.meta.url)));
const [app, target = "production"] = process.argv.slice(2);

if (
  !["accounts", "analytics", "status"].includes(app) ||
  !["production", "staging"].includes(target)
) {
  console.error("Usage: node scripts/deploy.mjs <accounts|analytics|status> [production|staging]");
  process.exit(1);
}

const script = target === "staging" ? "deploy:staging" : "deploy:production";
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const child = spawn(npm, ["run", script], {
  cwd: join(root, "apps", app),
  stdio: "inherit",
  shell: process.platform === "win32",
  env: {
    ...process.env,
    CLOUDFLARE_ACCOUNT_ID: process.env.CLOUDFLARE_ACCOUNT_ID || LIFE_SMART_ACCOUNT,
  },
});

child.on("exit", (code) => process.exit(code ?? 1));
