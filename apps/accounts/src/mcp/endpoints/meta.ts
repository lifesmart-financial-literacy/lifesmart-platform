/** Endpoints about the API itself: who you are, whether it works, and what there is. */
import { z } from "zod";
import { APP_GIT_SHA } from "../../app-version";
import { checkHealth } from "../../health";
import { fieldsOf, scopeFor } from "../call";
import { answerSchema, exampleAnswer, exampleInput, inputSchema } from "../schema";
import {
  CATEGORIES,
  f,
  McpFault,
  q,
  tokenAllowsEndpoint,
  type Category,
  type Endpoint,
} from "../types";
import { STANDARD_FAULTS } from "../faults";

const CATEGORY = Object.keys(CATEGORIES) as [Category, ...Category[]];

const base = {
  method: "GET",
  category: "developer",
  kind: "read",
  idempotent: true,
  list: false,
  effects: "None",
  audit: [],
  errors: [],
  quiet: true,
} as const satisfies Partial<Endpoint>;

export const metaEndpoints = (all: () => readonly Endpoint[]): Endpoint[] => [
  {
    ...base,
    name: "accounts_whoami",
    path: "/whoami",
    summary: "Who this token is",
    description:
      "Says whose token this is, what it may do and when it ends. The account is read again on every call, so an answer here means the token works right now.",
    when: "you are connecting for the first time, or a call was refused for its scope.",
    not: "reading your profile. That is me_profile_get.",
    input: z.strictObject({}),
    output: z.object({
      id: f.text("Your account's id."),
      email: f.text("The address the lock checked."),
      name: f.text("Your name."),
      token: z
        .object({
          id: f.text("The token's id, as the audit log records it."),
          name: f.text("What you called it."),
          scopes: f.list("What it may do: read, write, destructive."),
          permissions: f.list("Endpoints this token is limited to. Empty means all in its scopes."),
          expiresAt: f.timeOr("When it stops working. Null when it never ends."),
        })
        .describe("The token you are using. Never the token itself."),
    }),
    cost: {
      tables: ["mcp_token", "user", "user_lifecycle"],
      columns: "None beyond the ones the lock reads anyway",
      rows: "One",
    },
    omits: "The token, its hash, and every other token you have.",
    example: {},
    covers: [],
    run: async ({ caller, scopes, permissions, tokenName }) => ({
      id: caller.user.id,
      email: caller.user.email,
      name: caller.user.name,
      token: {
        id: caller.tokenId,
        name: tokenName,
        scopes,
        permissions: Object.values(permissions).flatMap((names) => names ?? []),
        expiresAt: caller.expiresAt?.toISOString() ?? null,
      },
    }),
  },
  {
    ...base,
    name: "accounts_health",
    path: "/health",
    summary: "Whether the site works",
    description:
      "Runs the same checks as the public readiness page: the database answers, its migrations are up to date and the settings the site needs are there.",
    when: "calls are failing and you want to know if it is you or the site.",
    not: "reasons and history. Those are in logs_system_get.",
    input: z.strictObject({}),
    output: z.object({
      ok: f.yes("True when every check passed."),
      commit: f.textOr("The version running. Null on a development copy."),
      checks: z
        .array(z.object({ name: f.text("What was checked."), ok: f.yes("Whether it passed.") }))
        .describe("Each check. Names only."),
    }),
    cost: { tables: ["schema_migrations"], columns: "The newest migration's name", rows: "One" },
    omits: "Why a check failed, because that can name settings. logs_system_get says.",
    example: {},
    covers: ["GET /api/health", "GET /api/health/ready"],
    run: async ({ env, sql }) => {
      const { ok, checks } = await checkHealth(env, sql);
      return {
        ok,
        commit: APP_GIT_SHA || null,
        checks: checks.map((check) => ({ name: check.name, ok: check.ok })),
      };
    },
  },
  {
    ...base,
    name: "accounts_list_endpoints",
    path: "/endpoints",
    summary: "What there is to call",
    description:
      "Every endpoint in a line each. Filter by category, kind or words. The whole list is short enough to read at once, so it comes in one page.",
    when: "you know what you want to do and need the endpoint for it.",
    not: "the input of an endpoint. Ask accounts_describe_endpoint for one at a time.",
    input: z.strictObject({
      category: q.pick("Only this part of the site.", CATEGORY).optional(),
      kind: q
        .pick("Only reads, changes or destructive ones.", ["read", "write", "destructive"])
        .optional(),
      q: q.search("Words to look for in the name and summary. All of them must be there."),
    }),
    output: z.object({
      endpoints: z
        .array(
          z.object({
            name: f.text("What to call it by."),
            kind: f.text("read, write or destructive."),
            category: f.text("The part of the site it is about."),
            summary: f.text("What it does."),
            allowed: f.yes("Whether this token may call it."),
          }),
        )
        .describe("The matches, in the order of the documents."),
    }),
    cost: { tables: [], columns: "None. This is in the code", rows: "None" },
    omits: "Input, output and examples, to keep it small.",
    example: { category: "orgs", kind: "read" },
    covers: [],
    run: async ({ scopes, permissions }, { category, kind, q: words }) => {
      const need = String(words ?? "")
        .toLowerCase()
        .split(/\s+/)
        .filter(Boolean);
      return {
        endpoints: all()
          .filter((e) => (!category || e.category === category) && (!kind || e.kind === kind))
          .filter((e) => {
            const text = `${e.name} ${e.summary}`.toLowerCase();
            return need.every((word) => text.includes(word));
          })
          .map((e) => ({
            name: e.name,
            kind: e.kind,
            category: e.category,
            summary: e.summary,
            allowed: tokenAllowsEndpoint({ scopes, permissions }, e),
          })),
      };
    },
  },
  {
    ...base,
    name: "accounts_describe_endpoint",
    path: "/endpoints/:name",
    summary: "Everything about one endpoint",
    description:
      "The full document of an endpoint: when to use it, its input and output, what it leaves out, what it costs the database, what it changes, its errors and an example.",
    when: "you are about to call an endpoint for the first time.",
    not: "finding one. That is accounts_list_endpoints.",
    input: z.strictObject({ name: q.id("The endpoint's name.") }),
    output: z.object({
      name: f.text("What to call it by."),
      http: f.text("The same call as plain HTTP."),
      kind: f.text("read, write or destructive."),
      scope: f.text("What the token needs."),
      idempotent: f.yes("Whether calling it twice is the same as calling it once."),
      description: f.text("What it does."),
      when: f.text("When to use it."),
      not: f.text("When to use something else."),
      input: f.data("JSON Schema of the input."),
      output: f.data("JSON Schema of the answer."),
      fields: f.list("What fields may name. Empty when it takes no fields."),
      omits: f.text("What is left out and why."),
      cost: f.data("Tables, columns and rows it reads."),
      effects: f.text("What it changes."),
      audit: f.list("What it writes in the audit log."),
      errors: z
        .array(
          z.object({
            status: f.num("The HTTP status."),
            code: f.text("The error field."),
            why: f.text("When it happens and what to do."),
          }),
        )
        .describe("What can go wrong."),
      example: f.data("A request and its answer. The people in it are made up."),
    }),
    cost: { tables: [], columns: "None. This is in the code", rows: "None" },
    omits: "Which file it is in. The name is enough to find it.",
    errors: [
      { status: 404, code: "unknown_endpoint", why: "No endpoint has that name. Look it up." },
    ],
    example: { name: "admin_users_list" },
    covers: [],
    run: async (_call, { name }) => {
      const e = all().find((entry) => entry.name === name);
      if (!e) throw new McpFault(404, "unknown_endpoint", "No endpoint has that name.");
      return {
        name: e.name,
        http: `${e.method} /api/mcp/v1${e.path}`,
        kind: e.kind,
        scope: scopeFor(e),
        idempotent: e.idempotent,
        description: e.description,
        when: e.when,
        not: e.not,
        input: inputSchema(e),
        output: answerSchema(e),
        fields: "fields" in e.input.shape ? fieldsOf(e) : [],
        omits: e.omits,
        cost: e.cost,
        effects: e.effects,
        audit: auditOf(e),
        errors: [...e.errors, ...STANDARD_FAULTS.filter((fault) => fault.for(e))].map(
          ({ status, code, why }) => ({ status, code, why }),
        ),
        example: { input: exampleInput(e), answer: exampleAnswer(e) },
      };
    },
  },
];

export const auditOf = (e: Endpoint) =>
  e.quiet || (e.kind === "read" && e.category === "account") ? [] : ["mcp.call", ...e.audit];
