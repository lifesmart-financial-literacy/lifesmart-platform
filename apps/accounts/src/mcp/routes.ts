/**
 * The web side of the developer MCP server.
 *
 *   POST /api/mcp                  MCP over streamable HTTP. No session, no stream: ask, answer.
 *   GET|POST /api/mcp/v1/...       The same endpoints as plain HTTP.
 *   GET /api/mcp/openapi.json      Their documents, for programs.
 *   /api/mcp/tokens                Tokens. Browser only, never with a token.
 *
 * Every one of them passes the owner lock first, on every request. See docs/developers/mcp.md.
 */
import { isFresh, STEP_UP_REQUIRED } from "../account/step-up";
import { clientIp, edgeAllows, hitRateLimit, RATE_LIMITS } from "../rate-limit";
import { errorFields, log } from "../observability";
import { readJson } from "../lib/http";
import type { App, Ctx, Shared } from "../routes/context";
import type { Viewer } from "../viewer";
import { makeCall, runEndpoint, type Session } from "./call";
import { assertHumzaDeveloperAccess, developerAccount, MCP_DEVELOPER_ONLY } from "./guard";
import { isMcpSession } from "./identity";
import { mcpOpenApi } from "./openapi";
import { recordRequest, type RequestOutcome } from "./requests";
import { answerRpc } from "./rpc";
import { matchEndpoint, findEndpoint } from "./registry";
import { fromQuery } from "./schema";
import type { TokenPermissions } from "./types";
import {
  checkToken,
  deleteToken,
  getToken,
  listTokens,
  mintToken,
  parseNewToken,
  parseTokenDays,
  parseTokenSettings,
  revealTokenSecret,
  revokeToken,
  rotateToken,
  setTokenExpiry,
  TOKENS_MAX,
  updateTokenSettings,
  type TokenRefusal,
} from "./tokens";

const MAX_BODY = 100_000;

/** Turns the stored endpoint names into the per-kind limits a call checks. */
function restrictions(permissions: string[]): TokenPermissions {
  const out: TokenPermissions = { read: null, write: null, destructive: null };
  for (const name of permissions) {
    const endpoint = findEndpoint(name);
    if (!endpoint) continue;
    (out[endpoint.kind] ??= []).push(name);
  }
  return out;
}

interface Denied {
  why: TokenRefusal;
  tokenId?: string;
  user?: { id: string; email: string } | null;
}

/** Writes a refused attempt down. Limited, so nobody can fill the audit log by knocking. */
export async function recordDenied({ deps }: Pick<Shared, "deps">, c: Ctx, denied: Denied) {
  const { why, tokenId, user } = denied;
  log("warn", "mcp.denied", { why });
  const sql = deps.sql(c.env);
  const who = user?.id ?? clientIp(c.req.raw.headers);
  if (!(await hitRateLimit(sql, RATE_LIMITS.mcpDenied, who)).ok) return;
  await deps.access(c.env).audit({
    actorId: user?.id ?? null,
    actorEmail: user?.email ?? null,
    action: "mcp.denied",
    target: c.req.path.replace(/^(\/api\/mcp\/v1\/[^/]+).*/, "$1").slice(0, 100),
    detail: { why, ...(tokenId && { token: tokenId }) },
    ip: c.req.header("cf-connecting-ip") ?? null,
  });
}

/** The lock for a browser: the live session decides who is asking, and the database who they are. */
export async function developerViewer(
  shared: Shared,
  c: Ctx,
): Promise<{ viewer: Viewer } | { viewer: Viewer | null; why: TokenRefusal }> {
  const viewer = await shared.viewer(c, true);
  if (!viewer) return { viewer: null, why: "missing" };
  const session = viewer.session as { id: string; impersonatedBy?: string | null };
  const account = await developerAccount(shared.deps.sql(c.env), viewer.id);
  const why = assertHumzaDeveloperAccess(account);
  if (why) return { viewer, why };
  // Somebody else signed in as this account is still somebody else.
  if (session.impersonatedBy || isMcpSession(session.id)) return { viewer, why: "impersonated" };
  return { viewer };
}

interface ProgramFailure {
  error: Response;
  outcome: RequestOutcome;
  tokenId?: string;
  errorCode?: string;
}

interface RpcDescription {
  method: string;
  endpoint: string | null;
}

function describeRpc(message: unknown): RpcDescription {
  if (!message || typeof message !== "object" || Array.isArray(message)) {
    return { method: "invalid", endpoint: null };
  }
  const rpc = message as { method?: unknown; params?: unknown };
  const method = typeof rpc.method === "string" ? rpc.method.slice(0, 80) : "unknown";
  const params =
    rpc.params && typeof rpc.params === "object" && !Array.isArray(rpc.params)
      ? (rpc.params as { name?: unknown; arguments?: unknown })
      : {};
  const tool = typeof params.name === "string" ? params.name : null;
  let endpoint: string | null = null;
  if (method === "tools/call" && tool) {
    const args =
      params.arguments && typeof params.arguments === "object" && !Array.isArray(params.arguments)
        ? (params.arguments as { name?: unknown })
        : {};
    endpoint =
      tool === "accounts_call_endpoint" && typeof args.name === "string" ? args.name : tool;
  } else if (tool) {
    endpoint = tool;
  }
  return { method, endpoint: endpoint?.slice(0, 120) ?? null };
}

function rpcResult(answer: Record<string, unknown> | null): {
  outcome: RequestOutcome;
  error: string | null;
} {
  if (!answer) return { outcome: "ok", error: null };
  if (answer.error && typeof answer.error === "object") {
    const error = answer.error as { message?: unknown };
    return {
      outcome: "error",
      error: typeof error.message === "string" ? error.message.slice(0, 300) : "rpc_error",
    };
  }
  const result = answer.result as
    { isError?: boolean; content?: { type?: string; text?: string }[] } | undefined;
  if (!result?.isError) return { outcome: "ok", error: null };
  const text = result.content?.find((part) => part.type === "text")?.text;
  if (text) {
    try {
      const parsed = JSON.parse(text) as { error?: unknown };
      if (typeof parsed.error === "string") return { outcome: "error", error: parsed.error };
    } catch {
      // The text was not JSON. Use a short generic label below.
    }
  }
  return { outcome: "error", error: "tool_error" };
}

export function registerMcp(app: App, shared: Shared) {
  const { deps } = shared;

  async function browser(
    c: Ctx,
    opts: { change?: boolean; fresh?: boolean } = {},
  ): Promise<{ viewer: Viewer } | { error: Response }> {
    c.header("cache-control", "no-store");
    if (opts.change && c.req.header("origin") !== new URL(c.env.ACCOUNTS_URL).origin) {
      return { error: c.json({ error: "FORBIDDEN_ORIGIN" }, 403) };
    }
    const found = await developerViewer(shared, c);
    if (!found.viewer) return { error: c.json({ error: "UNAUTHENTICATED" }, 401) };
    if ("why" in found) {
      await recordDenied(shared, c, { why: found.why, user: found.viewer });
      return { error: c.json(MCP_DEVELOPER_ONLY, 403) };
    }
    const { viewer } = found;
    if (viewer.mfa.state === "blocked") return { error: c.json({ error: "MFA_REQUIRED" }, 403) };
    if (opts.fresh && !(await isFresh(deps.sql(c.env), viewer.session))) {
      return { error: c.json(STEP_UP_REQUIRED, 403) };
    }
    return { viewer };
  }

  const audit = (
    c: Ctx,
    viewer: Viewer,
    action: string,
    target: string,
    detail: Record<string, unknown>,
  ) =>
    deps.access(c.env).audit({
      actorId: viewer.id,
      actorEmail: viewer.email,
      action,
      target,
      detail,
      ip: c.req.header("cf-connecting-ip") ?? null,
    });

  /* Tokens. Making one asks for a fresh proof of identity, because a token skips every later one. */

  app.get("/api/mcp/tokens", async (c) => {
    const g = await browser(c);
    if ("error" in g) return g.error;
    return c.json({ tokens: await listTokens(deps.sql(c.env), g.viewer.id) });
  });

  app.post("/api/mcp/tokens", async (c) => {
    const g = await browser(c, { change: true, fresh: true });
    if ("error" in g) return g.error;
    const wanted = parseNewToken(await readJson(c), (name) => Boolean(findEndpoint(name)));
    if (typeof wanted === "string") return c.json({ error: "INVALID", message: wanted }, 400);
    const made = await mintToken(deps.sql(c.env), c.env, g.viewer.id, wanted);
    if (!made) {
      const message = `You have ${TOKENS_MAX} live tokens, which is the most. Revoke one first.`;
      return c.json({ error: "TOO_MANY_TOKENS", message }, 409);
    }
    const { id, name, scopes, expiresAt } = made.token;
    await audit(c, g.viewer, "mcp.token_created", id, {
      name,
      scopes,
      permissions: made.token.permissions.length,
      expiresAt,
    });
    return c.json({ ok: true, secret: made.secret, token: made.token }, 201);
  });

  app.post("/api/mcp/tokens/:id/secret", async (c) => {
    const g = await browser(c, { change: true, fresh: true });
    if ("error" in g) return g.error;
    const id = c.req.param("id");
    const token = await getToken(deps.sql(c.env), g.viewer.id, id);
    if (!token) return c.json({ error: "NOT_FOUND", message: "That token does not exist." }, 404);
    if (!token.copyable) {
      return c.json(
        {
          error: "NOT_COPYABLE",
          message:
            "This token was made before copies were kept. Replace it to get one you can copy.",
        },
        409,
      );
    }
    const opened = await revealTokenSecret(deps.sql(c.env), c.env, g.viewer.id, id);
    if (!opened.ok) return c.json({ error: "NOT_COPYABLE" }, 409);
    await audit(c, g.viewer, "mcp.token_secret", token.id, { name: token.name });
    return c.json({ ok: true, secret: opened.secret, token });
  });

  app.post("/api/mcp/tokens/:id/settings", async (c) => {
    const g = await browser(c, { change: true, fresh: true });
    if ("error" in g) return g.error;
    const next = parseTokenSettings(await readJson(c), (name) => Boolean(findEndpoint(name)));
    if (typeof next === "string") return c.json({ error: "INVALID", message: next }, 400);
    const token = await updateTokenSettings(deps.sql(c.env), g.viewer.id, c.req.param("id"), next);
    if (!token) return c.json({ error: "NOT_FOUND", message: "That token is not live." }, 404);
    await audit(c, g.viewer, "mcp.token_updated", token.id, {
      name: token.name,
      scopes: token.scopes,
      permissions: token.permissions.length,
    });
    return c.json({ ok: true, token });
  });

  app.post("/api/mcp/tokens/:id/expiry", async (c) => {
    const g = await browser(c, { change: true, fresh: true });
    if ("error" in g) return g.error;
    const body = await readJson<Record<string, unknown>>(c);
    if (!("days" in body)) {
      return c.json({ error: "INVALID", field: "days", message: "Say when it should end." }, 400);
    }
    const days = parseTokenDays(body.days);
    if (days === undefined) {
      return c.json(
        {
          error: "INVALID",
          field: "days",
          message: "Use 1 to 90 days, or leave it empty so it never ends.",
        },
        400,
      );
    }
    const token = await setTokenExpiry(deps.sql(c.env), g.viewer.id, c.req.param("id"), days);
    if (!token) return c.json({ error: "NOT_FOUND", message: "That token is not live." }, 404);
    await audit(c, g.viewer, "mcp.token_expiry", token.id, {
      name: token.name,
      expiresAt: token.expiresAt,
    });
    return c.json({ ok: true, token });
  });

  app.post("/api/mcp/tokens/:id/rotate", async (c) => {
    const g = await browser(c, { change: true, fresh: true });
    if ("error" in g) return g.error;
    const old = c.req.param("id");
    const made = await rotateToken(deps.sql(c.env), c.env, g.viewer.id, old);
    if (!made) return c.json({ error: "NOT_FOUND", message: "That token is not live." }, 404);
    const { id, name, expiresAt } = made.token;
    await audit(c, g.viewer, "mcp.token_rotated", id, { name, replaces: old, expiresAt });
    return c.json({ ok: true, secret: made.secret, token: made.token });
  });

  // No fresh proof here: stopping a leaked token must never wait for anything.
  app.post("/api/mcp/tokens/:id/revoke", async (c) => {
    const g = await browser(c, { change: true });
    if ("error" in g) return g.error;
    const token = await revokeToken(deps.sql(c.env), g.viewer.id, c.req.param("id"));
    if (!token) return c.json({ error: "NOT_FOUND" }, 404);
    await audit(c, g.viewer, "mcp.token_revoked", token.id, { name: token.name });
    return c.json({ ok: true, token });
  });

  app.post("/api/mcp/tokens/:id/delete", async (c) => {
    const g = await browser(c, { change: true, fresh: true });
    if ("error" in g) return g.error;
    const token = await deleteToken(deps.sql(c.env), g.viewer.id, c.req.param("id"));
    if (!token) {
      const live = await getToken(deps.sql(c.env), g.viewer.id, c.req.param("id"));
      if (live) {
        return c.json(
          {
            error: "STILL_ACTIVE",
            message:
              "Revoke the token before deleting it. An active token cannot be removed by accident.",
          },
          409,
        );
      }
      return c.json({ error: "NOT_FOUND" }, 404);
    }
    await audit(c, g.viewer, "mcp.token_deleted", token.id, { name: token.name });
    return c.json({ ok: true, next: "/admin/mcp?tab=tokens" });
  });

  /* Programs. */

  async function program(c: Ctx): Promise<{ session: Session } | ProgramFailure> {
    c.header("cache-control", "no-store");
    const { headers } = c.req.raw;
    type Status = 401 | 403 | 429 | 503;
    const fail = (
      status: Status,
      body: Record<string, unknown>,
      outcome: RequestOutcome,
      extra: Pick<ProgramFailure, "tokenId" | "errorCode"> = {},
    ): ProgramFailure => ({ error: c.json(body, status), outcome, ...extra });
    // A web page has no business here, whatever it is holding.
    const origin = headers.get("origin");
    if (origin && origin !== new URL(c.env.ACCOUNTS_URL).origin) {
      return fail(
        403,
        { error: "forbidden_origin", message: "Call this from a program." },
        "denied",
        { errorCode: "forbidden_origin" },
      );
    }
    if (!(await edgeAllows(c.env, headers, "mcp"))) {
      c.header("retry-after", "60");
      return fail(
        429,
        { error: "rate_limited", message: "Too many calls. Wait 60 seconds." },
        "rate_limit",
        { errorCode: "rate_limited" },
      );
    }
    const sql = deps.sql(c.env);
    const found = await checkToken(sql, headers);
    if (!found.ok) {
      if (found.why !== "missing") await recordDenied(shared, c, found);
      if (["missing", "unknown", "revoked", "expired"].includes(found.why)) {
        c.header("www-authenticate", 'Bearer realm="accounts-mcp", error="invalid_token"');
        return fail(
          401,
          {
            error: "invalid_token",
            message: "Send a live token as Authorization: Bearer. Make one at /admin/mcp.",
          },
          "denied",
          { tokenId: found.tokenId, errorCode: "invalid_token" },
        );
      }
      return fail(403, { ...MCP_DEVELOPER_ONLY }, "denied", {
        tokenId: found.tokenId,
        errorCode: MCP_DEVELOPER_ONLY.error,
      });
    }
    const { tokenId } = found.caller;
    for (const limit of [RATE_LIMITS.mcpBurst, RATE_LIMITS.mcpToken]) {
      const hit = await hitRateLimit(sql, limit, tokenId);
      if (!hit.ok) {
        c.header("retry-after", String(hit.retryAfterSec));
        return fail(
          429,
          { error: "rate_limited", message: `Too many calls. Wait ${hit.retryAfterSec} seconds.` },
          "rate_limit",
          { tokenId, errorCode: "rate_limited" },
        );
      }
      // The counter lets people through when the database is down. A program can wait instead.
      if (!hit.count) {
        return fail(503, { error: "unavailable", message: "Try again in a minute." }, "error", {
          tokenId,
          errorCode: "unavailable",
        });
      }
      c.header("ratelimit-remaining", String(limit.max - hit.count));
    }
    return {
      session: {
        caller: found.caller,
        scopes: found.scopes,
        permissions: restrictions(found.permissions),
        tokenName: found.name,
      },
    };
  }

  async function record(
    c: Ctx,
    started: number,
    info: {
      tokenId?: string;
      protocol: "mcp" | "http";
      method: string;
      endpoint: string | null;
      status: number;
      outcome: RequestOutcome;
      error?: string | null;
    },
  ) {
    if (!info.tokenId) return;
    try {
      await recordRequest(deps.sql(c.env), {
        tokenId: info.tokenId,
        protocol: info.protocol,
        method: info.method,
        endpoint: info.endpoint,
        status: info.status,
        outcome: info.outcome,
        error: info.error ?? null,
        durationMs: Date.now() - started,
        ip: c.req.header("cf-connecting-ip") ?? null,
        userAgent: c.req.header("user-agent") ?? null,
      });
    } catch (error) {
      log("error", "mcp.request_log_failed", { ...errorFields(error) });
    }
  }

  const call = (c: Ctx, session: Session) =>
    makeCall(app, c, { sql: deps.sql(c.env), access: deps.access(c.env) }, session);

  /** Null when it is too long or is not JSON. */
  async function body(c: Ctx): Promise<unknown> {
    const text = await c.req.text();
    if (text.length > MAX_BODY) return null;
    if (!text.trim()) return {};
    try {
      return JSON.parse(text) as unknown;
    } catch {
      return null;
    }
  }

  app.post("/api/mcp", async (c) => {
    const started = Date.now();
    const g = await program(c);
    if ("error" in g) {
      await record(c, started, {
        tokenId: g.tokenId,
        protocol: "mcp",
        method: "POST",
        endpoint: null,
        status: g.error.status,
        outcome: g.outcome,
        error: g.errorCode,
      });
      return g.error;
    }
    const message = await body(c);
    const described = describeRpc(message);
    const answer = await answerRpc(call(c, g.session), message, c.req.query("tools"));
    const result = rpcResult(answer);
    await record(c, started, {
      tokenId: g.session.caller.tokenId,
      protocol: "mcp",
      method: described.method,
      endpoint: described.endpoint,
      status: answer ? 200 : 202,
      outcome: result.outcome,
      error: result.error,
    });
    return answer ? c.json(answer) : c.body(null, 202);
  });
  // There is nothing to listen to and no session to end, and the protocol says to answer like this.
  app.on(["GET", "DELETE"], "/api/mcp", (c) => {
    c.header("allow", "POST");
    return c.json({ error: "method_not_allowed", message: "Send POST." }, 405);
  });

  app.get("/api/mcp/openapi.json", async (c) => {
    const started = Date.now();
    if (c.req.header("authorization")) {
      const g = await program(c);
      if ("error" in g) {
        await record(c, started, {
          tokenId: g.tokenId,
          protocol: "http",
          method: "GET",
          endpoint: "openapi.json",
          status: g.error.status,
          outcome: g.outcome,
          error: g.errorCode,
        });
        return g.error;
      }
      await record(c, started, {
        tokenId: g.session.caller.tokenId,
        protocol: "http",
        method: "GET",
        endpoint: "openapi.json",
        status: 200,
        outcome: "ok",
      });
    } else {
      const g = await browser(c);
      if ("error" in g) return g.error;
    }
    return c.json(mcpOpenApi());
  });

  app.on(["GET", "POST"], "/api/mcp/v1/*", async (c) => {
    const started = Date.now();
    const path = c.req.path.slice("/api/mcp/v1".length);
    const g = await program(c);
    if ("error" in g) {
      await record(c, started, {
        tokenId: g.tokenId,
        protocol: "http",
        method: c.req.method,
        endpoint: path.slice(0, 200) || "/",
        status: g.error.status,
        outcome: g.outcome,
        error: g.errorCode,
      });
      return g.error;
    }
    const found = matchEndpoint(c.req.method, path);
    if (!found) {
      const res = c.json(
        { error: "unknown_endpoint", message: "See GET /api/mcp/v1/endpoints for what there is." },
        404,
      );
      await record(c, started, {
        tokenId: g.session.caller.tokenId,
        protocol: "http",
        method: c.req.method,
        endpoint: path.slice(0, 200) || "/",
        status: 404,
        outcome: "error",
        error: "unknown_endpoint",
      });
      return res;
    }
    const url = new URL(c.req.url);
    const given =
      c.req.method === "GET" ? fromQuery(found.endpoint, url.searchParams) : await body(c);
    if (!given || typeof given !== "object" || Array.isArray(given)) {
      const res = c.json(
        { error: "invalid_json", message: "Send a JSON object of up to 100 KB." },
        400,
      );
      await record(c, started, {
        tokenId: g.session.caller.tokenId,
        protocol: "http",
        method: c.req.method,
        endpoint: found.endpoint.name,
        status: 400,
        outcome: "error",
        error: "invalid_json",
      });
      return res;
    }
    const answer = await runEndpoint(
      call(c, g.session),
      found.endpoint,
      { ...given, ...found.params },
      c.req.header("if-none-match"),
    );
    const error =
      answer.status >= 400
        ? String((answer.body as { error?: unknown } | null)?.error ?? "error")
        : null;
    await record(c, started, {
      tokenId: g.session.caller.tokenId,
      protocol: "http",
      method: c.req.method,
      endpoint: found.endpoint.name,
      status: answer.status,
      outcome: answer.status >= 400 ? "error" : "ok",
      error,
    });
    if (answer.etag) c.header("etag", answer.etag);
    if (answer.status === 304) return c.body(null, 304);
    return c.json(answer.body as object, answer.status as 200);
  });
}
