/**
 * What one endpoint of the developer MCP server is. A single entry drives everything: the MCP
 * tool, the HTTP route, the OpenAPI file, the page at /admin/mcp and the tests that keep them
 * complete. docs/developers/mcp-contract.md explains the rules these types hold everybody to.
 */
import { z } from "zod";
import type { Context } from "hono";
import type { AccessStore } from "../access";
import type { Sql } from "../db";
import type { Env } from "../env";
import type { McpCaller } from "./identity";
import type { Scope } from "./tokens";

export const CATEGORIES = {
  account: "Your own account",
  admin: "People and the site",
  orgs: "Organisations",
  invites: "Invitations",
  rbac: "Access levels",
  billing: "Billing",
  governance: "Governance",
  analytics: "Analytics",
  logs: "Logs",
  developer: "Developer",
} as const;
export type Category = keyof typeof CATEGORIES;

/** `destructive` takes something away or changes who can get in. It needs its own scope. */
export type Kind = "read" | "write" | "destructive";

/** Quiet meta endpoints stay available so a restricted token can still discover what it may call. */
export function tokenAllowsEndpoint(
  token: { scopes: Scope[]; permissions?: TokenPermissions },
  endpoint: Pick<Endpoint, "name" | "kind" | "quiet">,
): boolean {
  if (!token.scopes.includes(endpoint.kind)) return false;
  if (endpoint.quiet) return true;
  const only = token.permissions?.[endpoint.kind];
  return !only || only.length === 0 || only.includes(endpoint.name);
}

export interface Fault {
  status: number;
  code: string;
  /** When it happens and what to do about it. */
  why: string;
}

/** One call, with everything a handler may use. */
export type TokenPermissions = Record<Scope, string[] | null>;

export interface Call {
  c: Context<{ Bindings: Env }>;
  env: Env;
  sql: Sql;
  access: AccessStore;
  caller: McpCaller;
  scopes: Scope[];
  /** Per kind, the endpoint names the token is limited to. Null means no limit. */
  permissions: TokenPermissions;
  tokenName: string;
  /** Asks one of the site's own routes, as the token's owner. */
  site: <T = Record<string, unknown>>(
    method: string,
    path: string,
    body?: unknown,
  ) => Promise<{ ok: boolean; status: number; data: T }>;
}

export type Input = Record<string, unknown>;

export interface Endpoint {
  /** The tool name. */
  name: string;
  method: "GET" | "POST";
  /** Under /api/mcp/v1. */
  path: string;
  category: Category;
  kind: Kind;
  /** Asking twice leaves things as asking once does. */
  idempotent: boolean;
  summary: string;
  description: string;
  when: string;
  not: string;
  input: z.ZodObject;
  /** One item, for a list. */
  output: z.ZodObject;
  list: boolean;
  /** The longest range of dates one call may read. */
  maxDays?: number;
  cost: { tables: string[]; columns: string; rows: string };
  /** What is left out of the answer, and why. */
  omits: string;
  /** Beyond the ones every endpoint has. */
  errors: Fault[];
  /** What changes. "None" for a read. */
  effects: string;
  /** Audit actions the change writes, besides `mcp.call`. */
  audit: string[];
  example: Input;
  /** Describes the API itself, so calling it is not worth an audit entry. */
  quiet?: boolean;
  /** The site's own routes this does the job of. A test checks none is forgotten. */
  covers: string[];
  run: (call: Call, input: Input, fields: string[] | null) => Promise<unknown>;
}

/** Stops a call with an answer the caller can act on. */
export class McpFault extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly extra: Record<string, unknown> = {},
  ) {
    super(message);
  }
}

export const PAGE = { default: 25, max: 100 } as const;
export const RANGE = { default: 30 } as const;

/** Short names for the types answers are made of. Each says what the field is for. */
export const f = {
  text: (about: string) => z.string().describe(about),
  textOr: (about: string) => z.string().nullable().describe(about),
  num: (about: string) => z.number().describe(about),
  numOr: (about: string) => z.number().nullable().describe(about),
  yes: (about: string) => z.boolean().describe(about),
  yesOr: (about: string) => z.boolean().nullable().describe(about),
  time: (about: string) => z.iso.datetime().describe(about),
  timeOr: (about: string) => z.iso.datetime().nullable().describe(about),
  list: (about: string) => z.array(z.string()).describe(about),
  /** Rows that need no more explaining than one line. */
  rows: (about: string) => z.array(z.record(z.string(), z.unknown())).describe(about),
  rowsOr: (about: string) => z.array(z.record(z.string(), z.unknown())).nullable().describe(about),
  data: (about: string) => z.record(z.string(), z.unknown()).describe(about),
  dataOr: (about: string) => z.record(z.string(), z.unknown()).nullable().describe(about),
};

/** Short names for what callers send. */
export const q = {
  id: (about: string) => z.string().trim().min(1).max(200).describe(about),
  text: (about: string, max = 200) => z.string().trim().min(1).max(max).describe(about),
  search: (about: string) => z.string().trim().min(1).max(100).optional().describe(about),
  maybe: (about: string, max = 200) => z.string().trim().max(max).optional().describe(about),
  flag: (about: string) => z.boolean().optional().describe(about),
  bool: (about: string) => z.boolean().describe(about),
  int: (about: string, min: number, max: number) =>
    z.number().int().min(min).max(max).describe(about),
  ids: (about: string, max = 100) => z.array(z.string().min(1).max(200)).max(max).describe(about),
  pick: <const T extends readonly [string, ...string[]]>(about: string, values: T) =>
    z.enum(values).describe(about),
};
