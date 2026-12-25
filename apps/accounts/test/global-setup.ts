import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

/** The Worker serves bundles built from client/, so tests need them built first. */
export default function setup() {
  execFileSync("node", [fileURLToPath(new URL("../scripts/build-client.mjs", import.meta.url))], {
    stdio: "inherit",
  });
}
