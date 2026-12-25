// Opens pages as a cheap phone on slow 4G would, and fails when one is slower or heavier than
// its limit. Starts its own server on made-up data. `npm run lighthouse`, or with one path.
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { chromium } from "@playwright/test";

// Fetched when it is wanted: it is big, and nothing else here needs it.
const LIGHTHOUSE = "lighthouse@13.9.1";
const PORT = 8803;
const origin = `http://localhost:${PORT}`;
const PAGES = [
  { path: "/sign-in", score: 90, scriptKb: 60 },
  { path: "/admin", score: 90, scriptKb: 60, as: "owner@staff.example" },
];
const MAX_LCP_MS = 2500;
const TRIES = 3;

const only = process.argv[2];
const server = spawn("node", ["scripts/local.mjs"], {
  env: { ...process.env, PORT: String(PORT) },
  stdio: ["ignore", "ignore", "inherit"],
});

/** Resolves with the exit code. */
const run = (args) =>
  new Promise((resolve) => {
    // npx is a script on Windows, so run the JavaScript behind it.
    const npx = createRequire(process.execPath).resolve(
      process.platform === "win32"
        ? "./node_modules/npm/bin/npx-cli.js"
        : "../lib/node_modules/npm/bin/npx-cli.js",
    );
    spawn(process.execPath, [npx, "--yes", LIGHTHOUSE, ...args], {
      env: { ...process.env, CHROME_PATH: chromium.executablePath() },
      stdio: ["ignore", "ignore", "inherit"],
    }).on("exit", resolve);
  });

async function cookieFor(email) {
  const res = await fetch(`${origin}/api/auth/sign-in/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin },
    body: JSON.stringify({ email, password: "local-development-only" }),
  });
  if (!res.ok) throw new Error(`Could not sign in: ${res.status}`);
  return res.headers
    .getSetCookie()
    .map((x) => x.split(";")[0])
    .join("; ");
}

/** One run, or null when Lighthouse itself went wrong. */
async function measure(page, out, headers) {
  rmSync(`${out}.report.json`, { force: true });
  await run([
    origin + page.path,
    "--only-categories=performance",
    "--output=json",
    "--output=html",
    `--output-path=${out}`,
    `--extra-headers=${JSON.stringify(headers)}`,
    "--chrome-flags=--headless=new",
    "--quiet",
  ]);
  // On Windows it can fail to tidy up after itself, so go by the report, not the exit code.
  if (!existsSync(`${out}.report.json`)) return null;
  const { audits, categories, finalDisplayedUrl, runtimeError } = JSON.parse(
    readFileSync(`${out}.report.json`, "utf8"),
  );
  if (runtimeError) return null;
  if (new URL(finalDisplayedUrl).pathname !== page.path)
    throw new Error(`${page.path} went to ${finalDisplayedUrl}`);
  const score = Math.round(categories.performance.score * 100);
  const lcp = Math.round(audits["largest-contentful-paint"].numericValue);
  const scripts = audits["network-requests"].details.items.filter(
    (x) => x.resourceType === "Script",
  );
  const script = scripts.reduce((n, x) => n + x.transferSize, 0) / 1024;
  const ok = score >= page.score && lcp <= MAX_LCP_MS && script <= page.scriptKb;
  return { ok, score, lcp, script };
}

let failed = false;
try {
  for (let i = 0; ; i++) {
    if (
      await fetch(`${origin}/api/health`).then(
        (r) => r.ok,
        () => false,
      )
    )
      break;
    if (i > 60) throw new Error("The local server did not start");
    await new Promise((r) => setTimeout(r, 500));
  }
  mkdirSync("lighthouse-report", { recursive: true });
  for (const page of PAGES.filter((p) => !only || p.path === only)) {
    const out = `lighthouse-report/${page.path.slice(1).replaceAll("/", "-")}`;
    const headers = page.as ? { cookie: await cookieFor(page.as) } : {};
    // A busy machine can only make a page look slower, so one good run is enough.
    let best = null;
    for (let i = 0; i < TRIES && !best?.ok; i++) {
      const result = await measure(page, out, headers);
      if (result && (!best || result.score > best.score)) best = result;
    }
    if (!best) throw new Error(`Lighthouse could not measure ${page.path}`);
    const { ok, score, lcp, script } = best;
    failed ||= !ok;
    console.log(
      `${ok ? "ok  " : "SLOW"} ${page.path}: score ${score} (at least ${page.score}), main content ` +
        `${lcp} ms (at most ${MAX_LCP_MS}), scripts ${script.toFixed(1)} KB (at most ${page.scriptKb})`,
    );
  }
} finally {
  server.kill();
}
process.exit(failed ? 1 : 0);
