/** The registry's types as JSON Schema, for tools, OpenAPI and the page. */
import { z } from "zod";
import type { Endpoint, Input } from "./types";

export interface JsonSchema {
  type?: string | string[];
  description?: string;
  properties?: Record<string, JsonSchema>;
  required?: string[];
  items?: JsonSchema;
  enum?: unknown[];
  const?: unknown;
  anyOf?: JsonSchema[];
  format?: string;
  minimum?: number;
  maximum?: number;
  minLength?: number;
  maxLength?: number;
  additionalProperties?: boolean | JsonSchema;
  [other: string]: unknown;
}

const inputs = new WeakMap<Endpoint, JsonSchema>();
const items = new WeakMap<Endpoint, JsonSchema>();

function convert(schema: z.ZodType, io: "input" | "output"): JsonSchema {
  const { $schema: _, ...rest } = z.toJSONSchema(schema, { io }) as JsonSchema;
  return rest;
}

export function inputSchema(endpoint: Endpoint): JsonSchema {
  let made = inputs.get(endpoint);
  if (!made) inputs.set(endpoint, (made = convert(endpoint.input, "input")));
  return made;
}

/** One item, for a list. */
export function itemSchema(endpoint: Endpoint): JsonSchema {
  let made = items.get(endpoint);
  if (!made) items.set(endpoint, (made = convert(endpoint.output, "output")));
  return made;
}

export function answerSchema(endpoint: Endpoint): JsonSchema {
  const item = itemSchema(endpoint);
  if (!endpoint.list) return item;
  return {
    type: "object",
    properties: {
      items: { type: "array", items: item, description: "This page." },
      nextCursor: {
        anyOf: [{ type: "string" }, { type: "null" }],
        description: "Send it as cursor for the next page. Null on the last one.",
      },
      hasMore: { type: "boolean", description: "Whether there is a next page." },
      ...("count" in endpoint.input.shape && {
        total: { type: "integer", description: "Every match. Only when count was true." },
      }),
    },
    required: ["items", "nextCursor", "hasMore"],
  };
}

/** Text from an address, as the types the input asks for. Wrong text stays text and is refused. */
export function fromQuery(endpoint: Endpoint, params: URLSearchParams): Input {
  const { properties = {} } = inputSchema(endpoint);
  const out: Input = {};
  for (const key of new Set(params.keys())) {
    const all = params.getAll(key);
    const value = all.at(-1)!;
    const type = properties[key]?.type;
    if (type === "array") out[key] = all.flatMap((v) => v.split(",")).filter(Boolean);
    else if (type === "integer" || type === "number")
      out[key] = value.trim() && Number.isFinite(Number(value)) ? Number(value) : value;
    else if (type === "boolean")
      out[key] = value === "true" ? true : value === "false" ? false : value;
    else out[key] = value;
  }
  return out;
}

const NAMES: [RegExp, string][] = [
  [/email|^to$|^actor$/i, "sam@example.com"],
  [/network/i, "203.0.113.0/24"],
  [/cursor/i, "WyIyMDI2LTEyLTAxIiwiYWJjMTIzIl0"],
  [/domain/i, "example.org"],
  [/url|link|website|uri|image|logo|redirect/i, "https://example.org"],
  [/currency/i, "gbp"],
  [/colour/i, "#0b5cff"],
  [/slug/i, "example-school"],
  [/country/i, "GB"],
  [/timezone/i, "Europe/London"],
  [/version|commit/i, "1.4.0"],
  [/organisationName/i, "Example School"],
  [/name$/i, "Sam Example"],
  [/id$|^id$/i, "abc123"],
];

/** A believable value for a schema. Made up, so no real person is ever in the documents. */
export function sample(schema: JsonSchema, name = ""): unknown {
  if (schema.const !== undefined) return schema.const;
  if (schema.enum) return schema.enum[0];
  if (schema.anyOf) return sample(schema.anyOf.find((s) => s.type !== "null") ?? {}, name);
  switch (schema.type) {
    case "object":
      return Object.fromEntries(
        Object.entries(schema.properties ?? {}).map(([key, value]) => [key, sample(value, key)]),
      );
    case "array":
      return [sample(schema.items ?? {}, name.replace(/s$/, ""))];
    case "boolean":
      return true;
    case "integer":
    case "number":
      return Math.max(schema.minimum ?? 0, Math.min(schema.maximum ?? 12, 12));
    case "string": {
      if (schema.format === "date") return "2026-12-01";
      if (schema.format === "date-time") return "2026-12-01T09:30:00.000Z";
      const text = NAMES.find(([pattern]) => pattern.test(name))?.[1] ?? "Example text";
      return text.slice(0, schema.maxLength ?? 200);
    }
    default:
      return "example";
  }
}

/** The endpoint's own example, with whatever is required and missing filled in. */
export function exampleInput(endpoint: Endpoint): Input {
  const { properties = {}, required = [] } = inputSchema(endpoint);
  const filled = required
    .filter((key) => !(key in endpoint.example))
    .map((key) => [
      key,
      key === "reason" ? "Asked for in ticket PRJ-2531" : sample(properties[key]!, key),
    ]);
  return { ...Object.fromEntries(filled), ...endpoint.example };
}

export function exampleAnswer(endpoint: Endpoint): unknown {
  const item = sample(itemSchema(endpoint));
  return endpoint.list ? { items: [item], nextCursor: null, hasMore: false } : item;
}
