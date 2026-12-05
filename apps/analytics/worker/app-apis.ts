/**
 * App APIs data source: pull each app's /api/analytics/v1/summary with a per-app key from secrets.
 * Missing keys and failures are soft - the dashboard stays usable.
 */
import type { AppConfig, RangeDays } from "./config";
import { windowFor } from "./dates";
import type { Env } from "./env";
import type { SourceState } from "./types";

export type AppApiMetricMap = Record<string, number>;

export type AppApiSummary = {
  app: string;
  status: "ok" | "missing_key" | "error" | "disabled";
  statusCode?: number;
  message?: string;
  metrics?: AppApiMetricMap;
  range?: { from: string; to: string };
  generatedAt?: string;
};

export type AppApisResult = {
  state: SourceState;
  apps: AppApiSummary[];
};

/** Secret binding name for an app id: ANALYTICS_APP_KEY_ACCOUNTS, ANALYTICS_APP_KEY_FQ, … */
export function appApiSecretName(appId: string): string {
  return `ANALYTICS_APP_KEY_${appId.replace(/[^a-z0-9]/gi, "_").toUpperCase()}`;
}

export function keyRegistryId(app: Pick<AppConfig, "id" | "keyAppId">): string {
  return app.keyAppId || app.id;
}

export function readAppApiKey(
  env: Env,
  app: Pick<AppConfig, "id" | "keyAppId">,
): string | undefined {
  const id = keyRegistryId(app);
  const name = appApiSecretName(id);
  const direct = (env as unknown as Record<string, string | undefined>)[name]?.trim();
  if (direct) return direct;
  // Optional JSON map fallback: ANALYTICS_APP_KEYS_JSON={"accounts":"…","fq":"…"}
  const raw = env.ANALYTICS_APP_KEYS_JSON?.trim();
  if (!raw) return undefined;
  try {
    const map = JSON.parse(raw) as Record<string, unknown>;
    const v = map[id] ?? map[app.id];
    return typeof v === "string" && v.trim() ? v.trim() : undefined;
  } catch {
    return undefined;
  }
}

export function appApisMode(env: Env, apps: AppConfig[]): "live" | "off" {
  const any = apps.some((a) => Boolean(readAppApiKey(env, a)));
  return any ? "live" : "off";
}

function apiBase(app: AppConfig): string {
  return (app.apiUrl || app.url).replace(/\/$/, "");
}

function summaryUrl(app: AppConfig, from: string, to: string): string {
  const path = app.analyticsPath ?? "/api/analytics/v1";
  return `${apiBase(app)}${path}/summary?from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
}

async function fetchOne(
  app: AppConfig,
  key: string | undefined,
  from: string,
  to: string,
  fetchImpl: typeof fetch,
): Promise<AppApiSummary> {
  if (!key) {
    return {
      app: app.id,
      status: "missing_key",
      message: `No ${appApiSecretName(keyRegistryId(app))} secret`,
    };
  }
  try {
    const res = await fetchImpl(summaryUrl(app, from, to), {
      headers: {
        accept: "application/json",
        authorization: `Bearer ${key}`,
      },
    });
    if (res.status === 503) {
      const code = await errorCode(res);
      return {
        app: app.id,
        status: "disabled",
        statusCode: 503,
        message: code ?? "analytics_api_disabled",
      };
    }
    if (res.status === 401 || res.status === 403) {
      const code = await errorCode(res);
      return {
        app: app.id,
        status: "error",
        statusCode: res.status,
        message: code ?? "unauthorized",
      };
    }
    if (!res.ok) {
      const code = await errorCode(res);
      return {
        app: app.id,
        status: "error",
        statusCode: res.status,
        message: code ?? `http_${res.status}`,
      };
    }
    const body = (await res.json()) as {
      app?: string;
      metrics?: AppApiMetricMap;
      range?: { from: string; to: string };
      generatedAt?: string;
    };
    return {
      app: app.id,
      status: "ok",
      statusCode: 200,
      metrics: body.metrics ?? {},
      range: body.range,
      generatedAt: body.generatedAt,
    };
  } catch (err) {
    return {
      app: app.id,
      status: "error",
      message: err instanceof Error ? err.message : "fetch_failed",
    };
  }
}

export type AppApiProbeRow = {
  app: string;
  name: string;
  /** True when the dashboard has a key for this app. The key itself is never returned. */
  keyPresent: boolean;
  secretName: string;
  healthStatus: number | null;
  healthError?: string;
  summary: AppApiSummary;
};

function healthUrl(app: AppConfig): string {
  const path = app.analyticsPath ?? "/api/analytics/v1";
  return `${apiBase(app)}${path}/health`;
}

async function errorCode(res: Response): Promise<string | undefined> {
  const text = await res.text();
  if (!text || text.trimStart().startsWith("<")) return undefined;
  try {
    const body = JSON.parse(text) as { error?: unknown; detail?: unknown };
    if (typeof body.detail === "string" && body.detail.trim()) return body.detail.slice(0, 180);
    return typeof body.error === "string" ? body.error.slice(0, 80) : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Same calls the App APIs card makes, plus an unauthenticated /health.
 * Safe to print: statuses and error names only.
 */
export async function probeAppConnections(
  env: Env,
  apps: AppConfig[],
  opts?: { fetchImpl?: typeof fetch; now?: Date },
): Promise<AppApiProbeRow[]> {
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const win = windowFor(7, opts?.now);
  return Promise.all(
    apps.map(async (app) => {
      const key = readAppApiKey(env, app);
      const secretName = appApiSecretName(keyRegistryId(app));
      let healthStatus: number | null = null;
      let healthError: string | undefined;
      try {
        const health = await fetchImpl(healthUrl(app), { headers: { accept: "application/json" } });
        healthStatus = health.status;
        if (!health.ok) healthError = (await errorCode(health)) ?? `http_${health.status}`;
      } catch (err) {
        healthError = err instanceof Error ? err.message : "fetch_failed";
      }
      const summary = await fetchOne(app, key, win.from, win.to, fetchImpl);
      return {
        app: app.id,
        name: app.name,
        keyPresent: Boolean(key),
        secretName,
        healthStatus,
        ...(healthError ? { healthError } : {}),
        summary: {
          app: summary.app,
          status: summary.status,
          ...(summary.statusCode !== undefined ? { statusCode: summary.statusCode } : {}),
          ...(summary.message ? { message: summary.message } : {}),
          ...(summary.metrics ? { metrics: summary.metrics } : {}),
        },
      };
    }),
  );
}

export async function fetchAppApis(
  env: Env,
  apps: AppConfig[],
  range: RangeDays,
  opts?: { fetchImpl?: typeof fetch; now?: Date },
): Promise<AppApisResult> {
  const mode = appApisMode(env, apps);
  if (mode === "off") {
    return {
      state: "off",
      apps: apps.map((a) => ({
        app: a.id,
        status: "missing_key" as const,
        message: `No ${appApiSecretName(keyRegistryId(a))} secret`,
      })),
    };
  }
  const win = windowFor(range, opts?.now);
  const fetchImpl = opts?.fetchImpl ?? fetch;
  const results = await Promise.all(
    apps.map((app) => fetchOne(app, readAppApiKey(env, app), win.from, win.to, fetchImpl)),
  );
  const anyOk = results.some((r) => r.status === "ok");
  const anyErr = results.some((r) => r.status === "error" || r.status === "disabled");
  return {
    state: anyOk ? "live" : anyErr ? "error" : "off",
    apps: results,
  };
}
