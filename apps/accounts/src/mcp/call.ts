/**
 * One call, from what a client sent to what it gets back:
 *
 *   scope -> input -> fields -> run -> cut to the output schema -> audit -> ETag
 *
 * The owner lock and the rate limit have already been passed (see routes.ts). Input is checked
 * before anything is read from the database.
 */
import { z } from "zod";
import type { Context, Hono } from "hono";
import type { AccessStore } from "../access";
import type { Sql } from "../db";
import type { Env } from "../env";
import { errorFields, log, reportError } from "../observability";
import { actAs, type McpCaller } from "./identity";
import type { Scope } from "./tokens";
import {
  McpFault,
  tokenAllowsEndpoint,
  type Call,
  type Endpoint,
  type Input,
  type TokenPermissions,
} from "./types";

type Ctx = Context<{ Bindings: Env }>;

export interface Answer {
  status: number;
  body: unknown;
  /** Of a successful read. Send it back as If-None-Match to hear only whether it changed. */
  etag?: string;
}

export interface Session {
  caller: McpCaller;
  scopes: Scope[];
  permissions: TokenPermissions;
  tokenName: string;
}

export function makeCall(
  app: unknown,
  c: Ctx,
  parts: { sql: Sql; access: AccessStore },
  session: Session,
): Call {
  return {
    c,
    env: c.env,
    ...parts,
    ...session,
    async site(method, path, body) {
      const headers = new Headers();
      for (const name of ["user-agent", "cf-connecting-ip", "x-request-id"]) {
        const value = c.req.header(name);
        if (value) headers.set(name, value);
      }
      if (method !== "GET") {
        headers.set("origin", new URL(c.env.ACCOUNTS_URL).origin);
        headers.set("content-type", "application/json");
      }
      const request = new Request(new URL(path, c.env.ACCOUNTS_URL), {
        method,
        headers,
        body: method === "GET" ? undefined : JSON.stringify(body ?? {}),
      });
      actAs(request.headers, session.caller);
      let execution: Parameters<Hono["fetch"]>[2];
      try {
        execution = c.executionCtx as typeof execution;
      } catch {
        // Tests have none.
      }
      const res = await (app as Hono<{ Bindings: Env }>).fetch(request, c.env, execution);
      const data = (await res.json().catch(() => ({}))) as never;
      return { ok: res.ok, status: res.status, data };
    },
  };
}

const NEEDS: Record<Endpoint["kind"], Scope> = {
  read: "read",
  write: "write",
  destructive: "destructive",
};
export const scopeFor = (endpoint: Endpoint) => NEEDS[endpoint.kind];

export const fieldsOf = (endpoint: Endpoint) => Object.keys(endpoint.output.shape);

const where = (path: PropertyKey[]) => path.map(String).join(".");

function readInput(endpoint: Endpoint, raw: Input): Input {
  if (endpoint.kind === "destructive" && raw.confirm !== true) {
    throw new McpFault(
      400,
      "confirm_required",
      `${endpoint.name} cannot be undone or changes who can get in. Send confirm: true and a reason.`,
      { field: "confirm" },
    );
  }
  const parsed = endpoint.input.safeParse(raw);
  if (parsed.success) return parsed.data as Input;
  const issues = parsed.error.issues.slice(0, 10).map((issue) => ({
    field:
      issue.code === "unrecognized_keys"
        ? where([...issue.path, issue.keys[0]!])
        : where(issue.path),
    message: issue.message,
  }));
  throw new McpFault(400, "invalid_input", "Some of the input is wrong. See issues.", { issues });
}

function readFields(endpoint: Endpoint, input: Input): string[] | null {
  const asked = input.fields as string[] | undefined;
  if (!asked?.length) return null;
  const allowed = fieldsOf(endpoint);
  const unknown = asked.filter((name) => !allowed.includes(name));
  if (unknown.length) {
    throw new McpFault(400, "unknown_field", `There is no field called ${unknown[0]}.`, {
      unknown,
      allowed,
    });
  }
  return [...new Set(asked)];
}

/** Drops whatever the output schema does not list. A secret nobody declared cannot get out. */
function cut(endpoint: Endpoint, value: unknown, fields: string[] | null): unknown {
  const shape = fields
    ? endpoint.output.pick(Object.fromEntries(fields.map((name) => [name, true])) as never)
    : endpoint.output;
  if (!endpoint.list) return shape.parse(value);
  return z
    .object({
      items: z.array(shape),
      nextCursor: z.string().nullable(),
      hasMore: z.boolean(),
      total: z.number().optional(),
    })
    .parse(value);
}

async function etagOf(body: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify(body));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return `"${[...digest.slice(0, 12)].map((b) => b.toString(16).padStart(2, "0")).join("")}"`;
}

/** Ids from the address only. What was typed into a change can be personal. */
const targets = (endpoint: Endpoint, input: Input) =>
  Object.fromEntries(
    [...endpoint.path.matchAll(/:(\w+)/g)]
      .map(([, key]) => [key!, input[key!]] as const)
      .filter(([, value]) => typeof value === "string")
      .map(([key, value]) => [key, String(value).slice(0, 200)]),
  );

/** Own-account reads are the only calls that leave no trace beyond the request log. */
const audited = (endpoint: Endpoint, fault?: string) =>
  fault === "missing_scope" ||
  fault === "endpoint_not_allowed" ||
  (!endpoint.quiet && (endpoint.kind !== "read" || endpoint.category !== "account"));

/** Every entry a successful call leaves in the audit log. */
export const auditOf = (endpoint: Endpoint): string[] => [
  ...endpoint.audit,
  ...(audited(endpoint) ? ["mcp.call"] : []),
];

export async function runEndpoint(
  call: Call,
  endpoint: Endpoint,
  raw: Input,
  ifNoneMatch?: string | null,
): Promise<Answer> {
  let answer: Answer;
  let fault: string | undefined;
  try {
    const need = scopeFor(endpoint);
    if (!call.scopes.includes(need)) {
      throw new McpFault(403, "missing_scope", `This token may not do that. It needs ${need}.`, {
        need,
      });
    }
    if (!tokenAllowsEndpoint(call, endpoint)) {
      throw new McpFault(
        403,
        "endpoint_not_allowed",
        `This token may not call ${endpoint.name}. Its permissions list limits that kind to other endpoints.`,
        { endpoint: endpoint.name, allowed: call.permissions[need] ?? [] },
      );
    }
    const input = readInput(endpoint, raw);
    const fields = readFields(endpoint, input);
    const body = cut(endpoint, await endpoint.run(call, input, fields), fields);
    answer = { status: 200, body };
    if (endpoint.kind === "read") {
      answer.etag = await etagOf(body);
      if (ifNoneMatch && ifNoneMatch.replace(/^W\//, "") === answer.etag) {
        answer = { status: 304, body: null, etag: answer.etag };
      }
    }
  } catch (error) {
    answer = failed(call, endpoint, error);
    fault = (answer.body as { error: string }).error;
  }
  if (audited(endpoint, fault)) {
    const written = call.access.audit({
      actorId: call.caller.user.id,
      actorEmail: call.caller.user.email,
      action: "mcp.call",
      target: endpoint.name,
      detail: {
        token: call.caller.tokenId,
        kind: endpoint.kind,
        status: answer.status,
        ...targets(endpoint, raw),
        ...(fault && { error: fault }),
        ...(endpoint.kind === "destructive" &&
          typeof raw.reason === "string" && { reason: raw.reason.slice(0, 500) }),
      },
      ip: call.c.req.header("cf-connecting-ip") ?? null,
    });
    // The change has happened, and its own route has recorded it. Saying it failed would be untrue.
    await written.catch((error) => reportError(call.env, error, { route: "mcp:audit" }));
  }
  log("info", "mcp.call", { endpoint: endpoint.name, status: answer.status });
  return answer;
}

function failed(call: Call, endpoint: Endpoint, error: unknown): Answer {
  if (error instanceof McpFault) {
    return {
      status: error.status,
      body: { error: error.code, message: error.message, ...error.extra },
    };
  }
  log("error", "mcp.failed", { endpoint: endpoint.name, ...errorFields(error) });
  reportError(call.env, error, { route: `mcp:${endpoint.name}` });
  return {
    status: 500,
    body: { error: "internal", message: "Something went wrong here. Try again in a minute." },
  };
}
