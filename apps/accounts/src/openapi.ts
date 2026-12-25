import { z } from "zod";
import { ENDPOINTS } from "./contracts";

type Json = Record<string, unknown>;
export interface OpenApi {
  openapi: string;
  info: { title: string; version: string; description: string };
  servers: { url: string; description: string }[];
  paths: Record<string, Record<string, Operation>>;
  components: Json;
}
export interface Operation {
  operationId: string;
  summary: string;
  description?: string;
  security: Record<string, never[]>[];
  parameters?: {
    name: string;
    in: "query";
    required: boolean;
    description?: string;
    schema: Json;
  }[];
  requestBody?: { required: true; content: Record<string, { schema: Json }> };
  responses: Record<string, { description: string; content: Record<string, { schema: Json }> }>;
}

const SCHEMES = {
  cookie: {
    type: "apiKey",
    in: "cookie",
    name: "__Secure-lifesmart.session_token",
    description: "Sent by browsers on lifesmartfinance.com sites, with credentials included.",
  },
  key: { type: "http", scheme: "bearer", description: "The analytics API key." },
  introspect: { type: "http", scheme: "bearer", description: "The introspection secret." },
};
const MEANS: Record<number, string> = {
  200: "It worked",
  400: "Something you sent is wrong",
  401: "Not signed in, or the key is wrong",
  403: "Not allowed",
  404: "Not found",
  429: "Too many requests. Wait for `retry-after` seconds",
  503: "Not available right now",
};

/** The app-facing endpoints as OpenAPI 3.1. docs/developers/openapi.json is a copy. */
export function openApi(): OpenApi {
  const shared = new Map<string, Json>();
  const schema = (type: z.ZodType, io: "input" | "output"): Json => {
    const {
      $schema: _,
      $defs,
      ...rest
    } = z.toJSONSchema(type, { io }) as Json & {
      $defs?: Record<string, Json>;
    };
    // Promise fewer things about answers: a field we add later must not break anyone.
    const open = (value: unknown): unknown => {
      if (Array.isArray(value)) return value.map(open);
      if (!value || typeof value !== "object") return value;
      return Object.fromEntries(
        Object.entries(value)
          .filter(([key, v]) => !(key === "additionalProperties" && v === false) && key !== "id")
          .map(([key, v]) => [
            key,
            key === "properties"
              ? Object.fromEntries(Object.entries(v as Json).map(([k, x]) => [k, open(x)]))
              : key === "$ref"
                ? String(v).replace("#/$defs/", "#/components/schemas/")
                : open(v),
          ]),
      );
    };
    for (const [id, def] of Object.entries($defs ?? {})) shared.set(id, open(def) as Json);
    const id = z.globalRegistry.get(type)?.id;
    if (!id) return open(rest) as Json;
    if (!shared.has(id)) shared.set(id, open(rest) as Json);
    return { $ref: `#/components/schemas/${id}` };
  };
  const json = (type: z.ZodType, io: "input" | "output") => ({
    "application/json": { schema: schema(type, io) },
  });

  const paths: OpenApi["paths"] = {};
  for (const [operationId, e] of Object.entries(ENDPOINTS)) {
    if (e.audience !== "app") continue;
    (paths[e.path] ??= {})[e.method] = {
      operationId,
      summary: e.title,
      ...(e.about ? { description: e.about } : {}),
      security: e.auth === "none" ? [] : [{ [e.auth]: [] }],
      ...(e.query
        ? {
            parameters: Object.entries(e.query.shape).map(([name, type]) => ({
              name,
              in: "query" as const,
              required: false,
              schema: schema(type as z.ZodType, "input"),
            })),
          }
        : {}),
      ...(e.body
        ? { requestBody: { required: true as const, content: json(e.body, "input") } }
        : {}),
      responses: Object.fromEntries(
        Object.entries(e.answers).map(([status, type]) => [
          status,
          { description: MEANS[Number(status)]!, content: json(type, "output") },
        ]),
      ),
    };
  }
  return {
    openapi: "3.1.0",
    info: {
      title: "LifeSmart accounts",
      version: "1",
      description:
        "What apps can ask accounts for. Sign-in itself is standard OpenID Connect: see /api/auth/.well-known/openid-configuration.",
    },
    servers: [
      { url: "https://accounts.lifesmartfinance.com", description: "Production" },
      { url: "https://staging-accounts.lifesmartfinance.com", description: "Staging" },
    ],
    paths,
    components: {
      securitySchemes: SCHEMES,
      schemas: Object.fromEntries([...shared].sort(([a], [b]) => a.localeCompare(b))),
    },
  };
}
