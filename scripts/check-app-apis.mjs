#!/usr/bin/env node
/**
 * Check every LifeSmart app's Analytics API the way the dashboard does.
 *
 *   npm run check:app-apis
 *   npm run check:app-apis -- --public-only
 *
 * Full mode does two passes:
 *   1. Public: GET /health and GET /summary with no key (is the route up?).
 *   2. Dashboard keys: `wrangler dev --remote` on lifesmart-analytics, which
 *      can read the production ANALYTICS_APP_KEY_* secrets. This is a preview
 *      session, not a deploy. A one-time token is passed as a var and a header
 *      and is never printed. Output is status codes and error names only.
 *
 * Exit 1 when any dashboard-key summary is not ok (or, with --public-only,
 * when /health is not 200).
 */
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = fileURLToPath(new URL("..", import.meta.url));
const ANALYTICS = join(ROOT, "apps", "analytics");
const REGISTRY = JSON.parse(readFileSync(join(ROOT, "keys", "apps.json"), "utf8"));
const ACCOUNT = "36b0795316e93e38794cd1fd29009be3";
const publicOnly = process.argv.includes("--public-only");
const PORT = Number(process.env.APP_API_CHECK_PORT || 8799);

function line(cells) {
  console.log(cells.map((c) => String(c).padEnd(16)).join(" "));
}

async function hit(url, headers) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(20000) });
    const text = await res.text();
    let error = "";
    if (text && !text.trimStart().startsWith("<")) {
      try {
        const body = JSON.parse(text);
        if (typeof body.error === "string") error = body.error.slice(0, 80);
      } catch {
        /* non-json */
      }
    }
    return { status: res.status, error };
  } catch (err) {
    return { status: 0, error: err instanceof Error ? err.name : "fetch_failed" };
  }
}

async function publicPass() {
  console.log("Public reachability (no key)");
  line(["app", "health", "summary", "note"]);
  let failed = 0;
  for (const app of REGISTRY.apps) {
    const base = String(app.baseUrl || "").replace(/\/$/, "");
    const path = app.analyticsPath || "/api/analytics/v1";
    const health = await hit(`${base}${path}/health`, { accept: "application/json" });
    const summary = await hit(`${base}${path}/summary`, { accept: "application/json" });
    const note =
      health.status !== 200
        ? "health down"
        : summary.status === 401 || summary.status === 403
          ? "auth on"
          : summary.status === 503
            ? "api disabled"
            : summary.status === 404
              ? "route missing"
              : summary.status === 200
                ? "open without a key"
                : summary.error || `http_${summary.status || "fail"}`;
    if (health.status !== 200) failed += 1;
    line([
      app.id,
      health.status || health.error,
      summary.status || summary.error,
      note,
    ]);
  }
  console.log("");
  return failed;
}

function ensureAssets() {
  const dir = join(ANALYTICS, "dist", "client");
  mkdirSync(dir, { recursive: true });
  const index = join(dir, "index.html");
  try {
    readFileSync(index);
  } catch {
    writeFileSync(index, "<!doctype html><title>analytics check</title>\n");
  }
}

function killTree(child) {
  if (!child?.pid || child.killed) return;
  if (process.platform === "win32") {
    spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { stdio: "ignore" });
  } else {
    child.kill("SIGTERM");
  }
}

function dashboardPass() {
  const token = randomBytes(24).toString("hex");
  const wrangler = join(ANALYTICS, "node_modules", "wrangler", "bin", "wrangler.js");
  ensureAssets();
  console.log("Dashboard keys (preview session, secrets stay on Cloudflare)");
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        wrangler,
        "dev",
        "--remote",
        "--port",
        String(PORT),
        "--ip",
        "127.0.0.1",
        "--inspector-port",
        "0",
        "--var",
        `APP_API_CHECK_TOKEN:${token}`,
      ],
      {
        cwd: ANALYTICS,
        env: {
          ...process.env,
          CLOUDFLARE_ACCOUNT_ID: ACCOUNT,
          WRANGLER_SEND_METRICS: "false",
          CI: "1",
        },
        stdio: ["ignore", "pipe", "pipe"],
      },
    );
    let settled = false;
    let logs = "";
    const finish = (code) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      killTree(child);
      resolve(code);
    };
    const timer = setTimeout(() => {
      console.error("timed out waiting for wrangler dev --remote");
      const safe = logs.replaceAll(token, "[token]");
      console.error(safe.slice(-2000));
      finish(1);
    }, 120000);

    const onData = (buf) => {
      const text = String(buf).replaceAll(token, "[token]");
      logs += text;
      if (text.includes("Error") || text.includes("error")) process.stderr.write(text);
      if (!settled && /Ready on http:\/\/127\.0\.0\.1:\d+/.test(logs)) {
        probe(token).then(finish, (err) => {
          console.error(err instanceof Error ? err.message : "probe failed");
          finish(1);
        });
      }
    };
    child.stdout.on("data", onData);
    child.stderr.on("data", onData);
    child.on("exit", (code) => {
      if (!settled) {
        console.error(logs.replaceAll(token, "[token]").slice(-2000));
        finish(code ?? 1);
      }
    });
  });
}

async function probe(token) {
  const res = await fetch(`http://127.0.0.1:${PORT}/api/ops/app-api-check`, {
    headers: { accept: "application/json", "x-app-api-check": token },
    signal: AbortSignal.timeout(60000),
  });
  const body = await res.json();
  if (!res.ok) {
    console.error(`probe http ${res.status}`);
    return 1;
  }
  line(["app", "key", "health", "summary", "message"]);
  let failed = 0;
  for (const row of body.apps || []) {
    if (row.summaryStatus !== "ok") failed += 1;
    line([
      row.app,
      row.keyPresent ? "yes" : "no",
      row.healthStatus ?? row.healthError ?? "-",
      `${row.summaryStatus}${row.summaryHttp ? ` ${row.summaryHttp}` : ""}`,
      row.message || (row.summaryStatus === "ok" ? (row.metricNames || []).join(",") : ""),
    ]);
  }
  console.log("");
  console.log(
    "unauthorized: dashboard key does not match the app's ANALYTICS_API_KEY.",
  );
  console.log("missing_key: ANALYTICS_APP_KEY_* is not on the analytics worker.");
  console.log("disabled / analytics_api_disabled: the app has no ANALYTICS_API_KEY.");
  console.log("any other message: the app accepted the key, then the summary handler failed.");
  return failed > 0 ? 1 : 0;
}

const publicFailed = await publicPass();
if (publicOnly) process.exit(publicFailed > 0 ? 1 : 0);
const keyed = await dashboardPass();
process.exit(keyed);
