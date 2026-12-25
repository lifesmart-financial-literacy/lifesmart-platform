// Lets a command-line script import the Worker's own TypeScript, which leaves off file endings:
//   node --import ./scripts/lib/typescript.mjs scripts/sso-admin.mjs ...
import { transformSync } from "esbuild";
import { existsSync, readFileSync } from "node:fs";
import { registerHooks } from "node:module";
import { fileURLToPath } from "node:url";

const isFile = (url) => url.protocol === "file:" && existsSync(url);

registerHooks({
  resolve(specifier, context, next) {
    if (/^\.{1,2}\//.test(specifier) && context.parentURL?.startsWith("file:")) {
      for (const ending of [".ts", ".tsx", "/index.ts"]) {
        const url = new URL(specifier + ending, context.parentURL);
        if (isFile(url)) return { url: url.href, shortCircuit: true };
      }
    }
    return next(specifier, context);
  },
  load(url, context, next) {
    if (!/\.tsx?$/.test(url) || url.includes("/node_modules/")) return next(url, context);
    const { code } = transformSync(readFileSync(fileURLToPath(url), "utf8"), {
      loader: url.endsWith("x") ? "tsx" : "ts",
      jsx: "automatic",
      jsxImportSource: "hono/jsx",
      sourcemap: "inline",
    });
    return { format: "module", source: code, shortCircuit: true };
  },
});
