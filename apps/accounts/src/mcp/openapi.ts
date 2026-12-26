/**
 * The OpenAPI 3.1 document, written from the registry on request.
 *
 * Nothing here is typed by hand per endpoint, so it cannot fall behind the code. A copy is kept
 * in docs/developers/mcp-openapi.json for reading without signing in to anything; a test compares it.
 */
import { auditOf } from "./call";
import { STANDARD_FAULTS } from "./faults";
import { REGISTRY } from "./registry";
import { answerSchema, exampleAnswer, exampleInput, inputSchema, type JsonSchema } from "./schema";
import { CATEGORIES, type Endpoint } from "./types";

const ORIGIN = "https://accounts.lifesmartfinance.com";
export const API_BASE = "/api/mcp/v1";

/** Every way a call can fail: the usual ones that apply, then its own. */
export const faultsOf = (e: Endpoint) => [
  ...STANDARD_FAULTS.filter((s) => s.for(e)).map(({ status, code, why }) => ({
    status,
    code,
    why,
  })),
  ...e.errors,
];

/** Everything somebody needs to use one endpoint, as plain text. */
export const proseFor = (e: Endpoint) =>
  [
    e.description,
    `**Use it when** ${e.when}`,
    `**Not for** ${e.not}`,
    `**Left out:** ${e.omits}`,
    `**Costs:** reads ${e.cost.tables.length ? e.cost.tables.join(", ") : "no tables"}. Columns: ${e.cost.columns}. Rows: ${e.cost.rows}.`,
    `**Changes:** ${e.effects}`,
    `**Written to the activity log:** ${auditOf(e).join(", ") || "nothing"}.`,
  ].join("\n\n");

const pathParams = (path: string) => [...path.matchAll(/:(\w+)/g)].map((m) => m[1]!);

function operation(e: Endpoint) {
  const input = inputSchema(e);
  const props = input.properties ?? {};
  const inPath = pathParams(e.path);
  const example = exampleInput(e);
  const rest = Object.keys(props).filter((k) => !inPath.includes(k));
  const parameter = (name: string, where: "path" | "query") => ({
    name,
    in: where,
    required: where === "path" || Boolean(input.required?.includes(name)),
    description: (props[name] as JsonSchema).description,
    schema: props[name],
    ...(name in example && { example: example[name] }),
  });
  const byStatus = new Map<number, ReturnType<typeof faultsOf>>();
  for (const fault of faultsOf(e)) {
    byStatus.set(fault.status, [...(byStatus.get(fault.status) ?? []), fault]);
  }
  return {
    operationId: e.name,
    tags: [e.category],
    summary: e.summary,
    description: proseFor(e),
    parameters: [
      ...inPath.map((name) => parameter(name, "path")),
      ...(e.method === "GET" ? rest.map((name) => parameter(name, "query")) : []),
      ...(e.method === "GET"
        ? [
            {
              name: "If-None-Match",
              in: "header",
              required: false,
              description:
                "The ETag of an answer you kept. The reply is 304 with no body if it is the same.",
              schema: { type: "string" },
            },
          ]
        : []),
    ],
    ...(e.method === "POST" && {
      requestBody: {
        required: rest.length > 0,
        content: {
          "application/json": {
            schema: {
              type: "object",
              additionalProperties: false,
              properties: Object.fromEntries(rest.map((k) => [k, props[k]])),
              required: (input.required ?? []).filter((k) => rest.includes(k)),
            },
            example: Object.fromEntries(Object.entries(example).filter(([k]) => rest.includes(k))),
          },
        },
      },
    }),
    responses: {
      200: {
        description: e.list ? "One page." : "Done.",
        headers: {
          ...(e.method === "GET" && {
            ETag: { description: "Send it back as If-None-Match.", schema: { type: "string" } },
          }),
        },
        content: {
          "application/json": { schema: answerSchema(e), example: exampleAnswer(e) },
        },
      },
      ...(e.method === "GET" && {
        304: { description: "Nothing changed since the ETag you sent." },
      }),
      ...Object.fromEntries(
        [...byStatus].map(([status, faults]) => [
          status,
          {
            description: faults.map((x) => `\`${x.code}\`: ${x.why}`).join("\n\n"),
            ...(status === 429 && {
              headers: {
                "Retry-After": { description: "Seconds to wait.", schema: { type: "integer" } },
              },
            }),
            content: {
              "application/json": {
                schema: { $ref: "#/components/schemas/Error" },
                example: { error: faults[0]!.code, message: faults[0]!.why },
              },
            },
          },
        ]),
      ),
    },
    "x-kind": e.kind,
    "x-idempotent": e.idempotent,
    "x-scope": e.kind,
    "x-cost": e.cost,
    "x-omits": e.omits,
    "x-audit": auditOf(e),
  };
}

export function mcpOpenApi() {
  const paths: Record<string, Record<string, unknown>> = {};
  for (const e of REGISTRY) {
    const path = e.path.replace(/:(\w+)/g, "{$1}");
    (paths[path] ??= {})[e.method.toLowerCase()] = operation(e);
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "LifeSmart Accounts developer API",
      version: "1",
      description:
        "For one developer. Every request needs a token from /admin/mcp, and the account behind it is checked again each time. The same endpoints are tools at /api/mcp.",
    },
    servers: [{ url: `${ORIGIN}${API_BASE}` }],
    security: [{ token: [] }],
    tags: Object.entries(CATEGORIES).map(([name, description]) => ({ name, description })),
    paths,
    components: {
      securitySchemes: {
        token: {
          type: "http",
          scheme: "bearer",
          description:
            "A token that begins lsmcp_. Shown when it is made and can be copied from /admin/mcp.",
        },
      },
      schemas: {
        Error: {
          type: "object",
          required: ["error", "message"],
          properties: {
            error: { type: "string", description: "A code that does not change. Branch on this." },
            message: { type: "string", description: "What went wrong, to read." },
          },
        },
      },
    },
  };
}
