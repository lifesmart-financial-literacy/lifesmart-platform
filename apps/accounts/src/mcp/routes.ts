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
import { log } from "../observability";
import { readJson } from "../lib/http";
import type { App, Ctx, Shared } from "../routes/context";
import type { Viewer } from "../viewer";
import { makeCall, runEndpoint, type Session } from "./call";
import { assertHumzaDeveloperAccess, developerAccount, MCP_DEVELOPER_ONLY } from "./guard";
import { isMcpSession } from "./identity";
import { mcpOpenApi } from "./openapi";
import { answerRpc } from "./rpc";
import { matchEndpoint } from "./registry";
import { fromQuery } from "./schema";
import {
  checkToken,
  listTokens,
  mintToken,
  parseNewToken,
  revokeToken,
  rotateToken,
  TOKENS_MAX,
  type TokenRefusal,
} from "./tokens";

const MAX_BODY = 100_000;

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
    const wanted = parseNewToken(await readJson(c));
    if (typeof wanted === "string") return c.json({ error: "INVALID", message: wanted }, 400);
    const made = await mintToken(deps.sql(c.env), g.viewer.id, wanted);
    if (!made) {
      const message = `You have ${TOKENS_MAX} live tokens, which is the most. Revoke one first.`;
      return c.json({ error: "TOO_MANY_TOKENS", message }, 409);
    }
    const { id, name, scopes, expiresAt } = made.token;
    await audit(c, g.viewer, "mcp.token_created", id, { name, scopes, expiresAt });
    return c.json({ ok: true, secret: made.secret, token: made.token }, 201);
  });

  app.post("/api/mcp/tokens/:id/rotate", async (c) => {
    const g = await browser(c, { change: true, fresh: true });
    if ("error" in g) return g.error;
    const old = c.req.param("id");
    const made = await rotateToken(deps.sql(c.env), g.viewer.id, old);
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

  /* Programs. */

  async function program(c: Ctx): Promise<{ session: Session } | { error: Response }> {
    c.header("cache-control", "no-store");
    const { headers } = c.req.raw;
    const say = (status: 401 | 403 | 429 | 503, body: Record<string, unknown>, wait?: number) => {
      if (wait) c.header("retry-after", String(wait));
      return { error: c.json(body, status) };
    };
    const slow = (seconds: number) =>
      say(
        429,
        { error: "rate_limited", message: `Too many calls. Wait ${seconds} seconds.` },
        seconds,
      );
    // A web page has no business here, whatever it is holding.
    const origin = headers.get("origin");
    if (origin && origin !== new URL(c.env.ACCOUNTS_URL).origin) {
      return say(403, { error: "forbidden_origin", message: "Call this from a program." });
    }
    if (!(await edgeAllows(c.env, headers, "mcp"))) return slow(60);
    const sql = deps.sql(c.env);
    const found = await checkToken(sql, headers);
    if (!found.ok) {
      if (found.why !== "missing") await recordDenied(shared, c, found);
      if (["missing", "unknown", "revoked", "expired"].includes(found.why)) {
        c.header("www-authenticate", 'Bearer realm="accounts-mcp", error="invalid_token"');
        return say(401, {
          error: "invalid_token",
          message: "Send a live token as Authorization: Bearer. Make one at /admin/mcp.",
        });
      }
      return say(403, { ...MCP_DEVELOPER_ONLY });
    }
    const { tokenId } = found.caller;
    for (const limit of [RATE_LIMITS.mcpBurst, RATE_LIMITS.mcpToken]) {
      const hit = await hitRateLimit(sql, limit, tokenId);
      if (!hit.ok) return slow(hit.retryAfterSec);
      // The counter lets people through when the database is down. A program can wait instead.
      if (!hit.count) {
        return say(503, { error: "unavailable", message: "Try again in a minute." }, 60);
      }
      c.header("ratelimit-remaining", String(limit.max - hit.count));
    }
    return { session: { caller: found.caller, scopes: found.scopes, tokenName: found.name } };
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
    const g = await program(c);
    if ("error" in g) return g.error;
    const answer = await answerRpc(call(c, g.session), await body(c), c.req.query("tools"));
    return answer ? c.json(answer) : c.body(null, 202);
  });
  // There is nothing to listen to and no session to end, and the protocol says to answer like this.
  app.on(["GET", "DELETE"], "/api/mcp", (c) => {
    c.header("allow", "POST");
    return c.json({ error: "method_not_allowed", message: "Send POST." }, 405);
  });

  app.get("/api/mcp/openapi.json", async (c) => {
    const g = c.req.header("authorization") ? await program(c) : await browser(c);
    if ("error" in g) return g.error;
    return c.json(mcpOpenApi());
  });

  app.on(["GET", "POST"], "/api/mcp/v1/*", async (c) => {
    const g = await program(c);
    if ("error" in g) return g.error;
    const found = matchEndpoint(c.req.method, c.req.path.slice("/api/mcp/v1".length));
    if (!found) {
      return c.json(
        { error: "unknown_endpoint", message: "See GET /api/mcp/v1/endpoints for what there is." },
        404,
      );
    }
    const url = new URL(c.req.url);
    const given =
      c.req.method === "GET" ? fromQuery(found.endpoint, url.searchParams) : await body(c);
    if (!given || typeof given !== "object" || Array.isArray(given)) {
      return c.json({ error: "invalid_json", message: "Send a JSON object of up to 100 KB." }, 400);
    }
    const answer = await runEndpoint(
      call(c, g.session),
      found.endpoint,
      { ...given, ...found.params },
      c.req.header("if-none-match"),
    );
    if (answer.etag) c.header("etag", answer.etag);
    if (answer.status === 304) return c.body(null, 304);
    return c.json(answer.body as object, answer.status as 200);
  });
}
