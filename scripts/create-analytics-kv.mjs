#!/usr/bin/env node
/**
 * Create Cloudflare KV namespaces required by suite app PRs for first-party analytics.
 *
 * Targets (production Pages projects):
 *   - budget-tool  → Pages project `lifesmart-budget`, binding `ANALYTICS_KV`
 *   - Lifebalance  → Pages project `lifebalance`,      binding `ANALYTICS`
 *
 * Usage:
 *   npm run keys:kv -- [--dry-run] [--preview]
 *
 * Creates the namespaces with Wrangler, then prints the IDs and how to bind them
 * on the Pages projects (dashboard or each app repo's wrangler.toml). Does not
 * deploy apps or rewrite remote Pages bindings automatically.
 */
import { spawnSync } from "node:child_process";

const TARGETS = [
  {
    id: "budget",
    title: "lifesmart-budget-ANALYTICS_KV",
    pagesProject: "lifesmart-budget",
    binding: "ANALYTICS_KV",
    note: "budget-tool Pages Functions read env.ANALYTICS_KV",
  },
  {
    id: "lifebalance",
    title: "lifebalance-ANALYTICS",
    pagesProject: "lifebalance",
    binding: "ANALYTICS",
    note: "Lifebalance Pages Functions read env.ANALYTICS",
  },
];

function parseArgs(argv) {
  const out = {};
  for (const a of argv) {
    if (a === "--dry-run") out.dryRun = true;
    else if (a === "--preview") out.preview = true;
    else if (a === "--help" || a === "-h") out.help = true;
    else throw new Error(`unknown flag ${a}`);
  }
  return out;
}

function usage() {
  console.log(`Usage: npm run keys:kv -- [--dry-run] [--preview]

Create KV namespaces for:
${TARGETS.map((t) => `  - ${t.pagesProject} binding ${t.binding} (${t.title})`).join("\n")}

--dry-run   Print the wrangler commands only
--preview   Also create preview namespaces (wrangler --preview)
`);
}

function runWrangler(args, { dryRun }) {
  const label = `npx wrangler ${args.join(" ")}`;
  console.log(`→ ${label}`);
  if (dryRun) return { id: null, stdout: "" };
  const res = spawnSync("npx", ["wrangler", ...args], {
    encoding: "utf8",
    shell: process.platform === "win32",
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stdout = `${res.stdout || ""}${res.stderr || ""}`;
  process.stdout.write(stdout);
  if (res.status !== 0) throw new Error(`${label} exited ${res.status}`);
  return { stdout };
}

function extractId(stdout) {
  const m =
    stdout.match(/"id"\s*:\s*"([a-f0-9]{32})"/i) ||
    stdout.match(/\bid\s*=\s*"([a-f0-9]{32})"/i) ||
    stdout.match(/\bid:\s*([a-f0-9]{32})/i);
  return m ? m[1] : null;
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    usage();
    return;
  }
  const dryRun = Boolean(args.dryRun);
  const withPreview = Boolean(args.preview);

  console.log(dryRun ? "DRY-RUN - no namespaces created" : "Creating Cloudflare KV namespaces…");
  const results = [];

  for (const t of TARGETS) {
    const createArgs = ["kv", "namespace", "create", t.title];
    const { stdout } = runWrangler(createArgs, { dryRun });
    const id = dryRun ? "<NAMESPACE_ID>" : extractId(stdout);
    let previewId = null;
    if (withPreview) {
      const prev = runWrangler([...createArgs, "--preview"], { dryRun });
      previewId = dryRun ? "<PREVIEW_NAMESPACE_ID>" : extractId(prev.stdout);
    }
    results.push({ ...t, id, previewId });
  }

  console.log("\n--- Bind on each Pages project ---\n");
  for (const r of results) {
    console.log(`# ${r.pagesProject} (${r.note})`);
    console.log(`# Namespace title: ${r.title}`);
    console.log(`# id: ${r.id || "(parse failed - copy from wrangler output above)"}`);
    if (r.previewId) console.log(`# preview_id: ${r.previewId}`);
    console.log(`#`);
    console.log(`# Option A - Cloudflare dashboard:`);
    console.log(
      `#   Workers & Pages → ${r.pagesProject} → Settings → Bindings → Add → KV namespace`,
    );
    console.log(`#   Variable name: ${r.binding}`);
    console.log(`#   Select the namespace created above, then redeploy the Pages project.`);
    console.log(`#`);
    console.log(`# Option B - app repo wrangler.toml / wrangler.jsonc (then redeploy):`);
    console.log(`[[kv_namespaces]]`);
    console.log(`binding = "${r.binding}"`);
    console.log(`id = "${r.id || "<NAMESPACE_ID>"}"`);
    if (r.previewId) console.log(`preview_id = "${r.previewId}"`);
    console.log("");
  }

  console.log(
    "After binding, redeploy lifesmart-budget and lifebalance so Functions see the new env binding.",
  );
}

try {
  main();
} catch (err) {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
}
