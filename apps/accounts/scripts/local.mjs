// Bundles local/server.ts and runs it. See that file for what it does.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { build } from "esbuild";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await import("./build-client.mjs");
const outfile = path.join(root, "node_modules/.cache/lifesmart-local/server.mjs");
await build({
  absWorkingDir: root,
  entryPoints: ["local/server.ts"],
  outfile,
  bundle: true,
  platform: "node",
  format: "esm",
  target: "node22",
  packages: "external",
  sourcemap: "inline",
  jsx: "automatic",
  jsxImportSource: "hono/jsx",
  // Migrations are read from disk relative to this folder.
  define: { "import.meta.url": JSON.stringify(new URL("lib/pglite.mjs", import.meta.url).href) },
  logLevel: "warning",
});
const server = spawn("node", ["--enable-source-maps", outfile], { cwd: root, stdio: "inherit" });
for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => server.kill(signal));
server.on("exit", (code) => process.exit(code ?? 0));
