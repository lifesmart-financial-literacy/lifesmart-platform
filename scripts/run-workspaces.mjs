#!/usr/bin/env node
// Runs an npm script in every workspace that defines it.
// `npm run <script> --workspaces --if-present` fails when no workspaces exist yet,
// so this wrapper keeps the root scripts working from day one.
import { spawnSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

const script = process.argv[2];
if (!script) {
  console.error("usage: run-workspaces.mjs <script>");
  process.exit(2);
}

const root = "packages";
const dirs = existsSync(root)
  ? readdirSync(root, { withFileTypes: true })
      .filter((d) => d.isDirectory())
      .map((d) => join(root, d.name))
      .filter((dir) => existsSync(join(dir, "package.json")))
  : [];

let ran = 0;
for (const dir of dirs) {
  const pkg = JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));
  if (!pkg.scripts?.[script]) continue;
  ran += 1;
  console.log(`\n> ${pkg.name}: npm run ${script}`);
  const res = spawnSync("npm", ["run", script], {
    cwd: dir,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (res.status !== 0) process.exit(res.status ?? 1);
}
if (ran === 0) console.log(`No workspace defines "${script}"; nothing to do.`);
