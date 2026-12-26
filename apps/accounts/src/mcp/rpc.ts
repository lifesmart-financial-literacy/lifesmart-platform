/**
 * The MCP messages this server answers. It keeps no state between them, so any copy of the Worker
 * can answer any message, and a revoked token stops in the middle of a conversation.
 */
import { APP_GIT_SHA } from "../app-version";
import { runEndpoint } from "./call";
import { findEndpoint, REGISTRY } from "./registry";
import { inputSchema } from "./schema";
import { tokenAllowsEndpoint, type Call, type Endpoint, type Input } from "./types";

const VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26"];

/** The tools a client is shown. The rest are found through these, so a model reads five, not two hundred. */
export const META_TOOLS = [
  "accounts_whoami",
  "accounts_health",
  "accounts_list_endpoints",
  "accounts_describe_endpoint",
] as const;
export const CALL_TOOL = "accounts_call_endpoint";

const INSTRUCTIONS = `LifeSmart Accounts, for its developer only.
Find an endpoint with accounts_list_endpoints (filter by category, kind or text), read it with
accounts_describe_endpoint, then call it with accounts_call_endpoint. Lists answer
{ items, nextCursor, hasMore }: ask for a small limit and name the fields you need. Destructive
endpoints need confirm: true and a reason. Ask the person before you send those.`;

const callTool = {
  name: CALL_TOOL,
  title: "Call an endpoint",
  description:
    "Calls one endpoint by name. Look it up with accounts_describe_endpoint first. For a read, send the etag of an earlier answer as ifNoneMatch to hear only whether it changed.",
  inputSchema: {
    type: "object",
    properties: {
      name: { type: "string", description: "The endpoint, for example admin_users_list." },
      input: { type: "object", description: "Its input, as accounts_describe_endpoint shows." },
      ifNoneMatch: { type: "string", description: "The etag of an answer you already have." },
    },
    required: ["name"],
    additionalProperties: false,
  },
  annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
};

export const toolOf = (e: Endpoint) => ({
  name: e.name,
  title: e.summary,
  description: `${e.description} Use it when: ${e.when} Not for: ${e.not}`,
  inputSchema: inputSchema(e),
  annotations: {
    readOnlyHint: e.kind === "read",
    destructiveHint: e.kind === "destructive",
    idempotentHint: e.idempotent,
    openWorldHint: false,
  },
});

/** `?tools=all` or `?tools=orgs,billing` on the address also lists those endpoints as tools. */
export function listTools(call: Pick<Call, "scopes" | "permissions">, wanted?: string) {
  const asked = (wanted ?? "").split(",").filter(Boolean);
  const more = REGISTRY.filter(
    (e) =>
      !e.quiet &&
      tokenAllowsEndpoint(call, e) &&
      (asked.includes("all") || asked.includes(e.category)),
  );
  return [...META_TOOLS.map((name) => toolOf(findEndpoint(name)!)), callTool, ...more.map(toolOf)];
}

interface Message {
  jsonrpc?: unknown;
  id?: string | number | null;
  method?: unknown;
  params?: Record<string, unknown>;
}

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Null: a notification, which gets no answer. */
export async function answerRpc(
  call: Call,
  message: unknown,
  tools?: string,
): Promise<Record<string, unknown> | null> {
  const { id, method, params, jsonrpc } = (isObject(message) ? message : {}) as Message;
  const done = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  const wrong = (code: number, text: string) => ({
    jsonrpc: "2.0",
    id: id ?? null,
    error: { code, message: text },
  });
  if (!isObject(message)) return wrong(-32700, "Send one JSON-RPC message of up to 100 KB.");
  if (jsonrpc !== "2.0" || typeof method !== "string") return wrong(-32600, "Not JSON-RPC 2.0.");
  if (id === undefined || id === null) return null;

  switch (method) {
    case "initialize": {
      const asked = String(params?.protocolVersion ?? "");
      return done({
        protocolVersion: VERSIONS.includes(asked) ? asked : VERSIONS[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: {
          name: "lifesmart-accounts",
          title: "LifeSmart Accounts",
          version: APP_GIT_SHA || "dev",
        },
        instructions: INSTRUCTIONS,
      });
    }
    case "ping":
      return done({});
    case "tools/list":
      return done({ tools: listTools(call, tools) });
    case "tools/call": {
      const asked = params?.name;
      const args = params?.arguments ?? {};
      if (typeof asked !== "string" || !isObject(args)) {
        return wrong(-32602, "Send the tool's name and an object of arguments.");
      }
      const nested = asked === CALL_TOOL;
      const name = nested ? String(args.name ?? "") : asked;
      const input = nested ? (args.input ?? {}) : args;
      const endpoint = findEndpoint(name);
      if (!endpoint) return wrong(-32602, `There is no endpoint called ${name.slice(0, 80)}.`);
      if (!isObject(input)) return wrong(-32602, "input must be an object.");
      const ifNoneMatch = nested && typeof args.ifNoneMatch === "string" ? args.ifNoneMatch : null;
      const answer = await runEndpoint(call, endpoint, input as Input, ifNoneMatch);
      const said =
        answer.status === 304
          ? { notModified: true, etag: answer.etag }
          : nested && answer.etag
            ? { etag: answer.etag, result: answer.body }
            : answer.body;
      return done({
        content: [{ type: "text", text: JSON.stringify(said) }],
        ...(answer.status >= 400 && { isError: true }),
      });
    }
    default:
      return wrong(-32601, `This server does not have ${method.slice(0, 80)}.`);
  }
}
