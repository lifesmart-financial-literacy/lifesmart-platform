// Local development: rebuild the browser code on change while wrangler serves the Worker.
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const run = (command, args) => spawn(command, args, { cwd: root, stdio: "inherit" });
const once = (command, args) =>
  new Promise((resolve, reject) =>
    run(command, args).on("exit", (code) =>
      code ? reject(new Error(`${args[0]} failed`)) : resolve(),
    ),
  );

await once("node", ["scripts/write-app-version.mjs"]);
await once("node", ["scripts/build-client.mjs"]);
const watcher = run("node", ["scripts/build-client.mjs", "--watch"]);
const server = run("npx", ["wrangler", "dev", ...process.argv.slice(2)]);
server.on("exit", (code) => {
  watcher.kill();
  process.exit(code ?? 0);
});
