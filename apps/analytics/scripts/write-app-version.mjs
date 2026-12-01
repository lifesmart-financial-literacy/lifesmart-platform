import { execSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const pkg = JSON.parse(readFileSync(path.join(root, "package.json"), "utf8"));
let gitSha = "";
try {
  gitSha = execSync("git rev-parse --short HEAD", {
    cwd: root,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "ignore"],
  }).trim();
} catch {
  gitSha = "";
}
writeFileSync(
  path.join(root, "worker/app-version.ts"),
  `/** Written by scripts/write-app-version.mjs at dev/build time. */
export const APP_VERSION = ${JSON.stringify(pkg.version)};
export const APP_GIT_SHA = ${JSON.stringify(gitSha)};
export const APP_VERSION_LABEL = \`v\${APP_VERSION}\`;
export const APP_VERSION_TITLE = APP_GIT_SHA ? \`\${APP_VERSION_LABEL} (\${APP_GIT_SHA})\` : APP_VERSION_LABEL;
`,
);
console.log(`wrote worker/app-version.ts v${pkg.version}${gitSha ? ` (${gitSha})` : ""}`);
