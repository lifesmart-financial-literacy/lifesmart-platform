/**
 * The ways to write an endpoint.
 *
 * - `list` and `one` read the database themselves. They ask for the columns they return and no
 *   others, and for fewer still when the caller names `fields`.
 * - `via` asks one of the site's own routes. Every change goes this way, so the rules, limits and
 *   audit entries people get in the browser are the ones an MCP client gets.
 */
import { z } from "zod";
import {
  McpFault,
  PAGE,
  RANGE,
  type Call,
  type Endpoint,
  type Fault,
  type Input,
  type Kind,
} from "./types";

type Shape = Record<string, z.ZodType>;

interface Words {
  name: string;
  path: string;
  category: Endpoint["category"];
  summary: string;
  description: string;
  when: string;
  not: string;
  omits?: string;
  covers: string[];
  example?: Input;
  errors?: Fault[];
}

/**
 * What one of the site's own routes sent. Each route has its own shape, and the endpoint's output
 * schema checks what is made from it before anybody sees it.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
export type SiteAnswer = any;

export const FIELDS = z
  .array(z.string())
  .max(50)
  .optional()
  .describe("Only these fields of the answer. Fewer fields read less from the database.");

const NOTHING = "Nothing: every field this reads is in the answer.";

/** Dates in a row become text, so an answer is the same whichever way it was read. */
const plain = (row: Record<string, unknown>) => {
  const out: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    out[key] = value instanceof Date ? value.toISOString() : value;
  }
  return out;
};

/* Cursors */

const seal = (values: string[]) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(JSON.stringify(values))))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");

export function openCursor(cursor: string, parts: number): string[] {
  try {
    const bytes = Uint8Array.from(atob(cursor.replace(/-/g, "+").replace(/_/g, "/")), (ch) =>
      ch.charCodeAt(0),
    );
    const values = JSON.parse(new TextDecoder().decode(bytes)) as unknown;
    if (
      Array.isArray(values) &&
      values.length === parts &&
      values.every((v) => typeof v === "string")
    ) {
      return values as string[];
    }
  } catch {
    // Falls through: the same answer whatever was wrong with it.
  }
  throw new McpFault(400, "invalid_cursor", "Use the nextCursor of the page before, unchanged.");
}

/* Reading the database */

type Columns = Record<string, readonly [sql: string, type: z.ZodType]>;
type Param = (value: unknown) => string;
type Where = (input: Input, p: Param, call: Call) => unknown[];

interface Reads extends Words {
  /** Name in the answer, what to ask the database for, and its type. */
  columns: Columns;
  from: string;
  tables: string[];
  where?: Where;
  input?: Shape;
}

function select(columns: Columns, fields: string[] | null) {
  const wanted = Object.entries(columns).filter(([key]) => !fields || fields.includes(key));
  return wanted.map(([key, [sql]]) => `${sql} AS "${key}"`).join(", ");
}

function collector() {
  const params: unknown[] = [];
  const p: Param = (value) => `$${params.push(value)}`;
  return { params, p };
}

const outputOf = (columns: Columns) =>
  z.object(Object.fromEntries(Object.entries(columns).map(([key, [, type]]) => [key, type])));

const day = 86_400_000;

/** The dates to read between. Without any, the last thirty days. */
export function range(input: Input, maxDays: number): { from: Date; to: Date } {
  const parse = (value: unknown, endOfDay: boolean) => {
    const text = String(value);
    return new Date(/^\d{4}-\d\d-\d\d$/.test(text) && endOfDay ? `${text}T23:59:59.999Z` : text);
  };
  const to = input.to ? parse(input.to, true) : new Date();
  const from = input.from
    ? parse(input.from, false)
    : new Date(to.getTime() - Math.min(RANGE.default, maxDays) * day);
  if (from > to) throw new McpFault(400, "invalid_range", "from must be before to.");
  if (to.getTime() - from.getTime() > (maxDays + 1) * day) {
    throw new McpFault(400, "range_too_wide", `Ask for ${maxDays} days or fewer at a time.`);
  }
  return { from, to };
}

const WHEN = z.union([z.iso.date(), z.iso.datetime({ offset: true })]).optional();

const pageInput = {
  limit: z
    .number()
    .int()
    .min(1)
    .max(PAGE.max)
    .optional()
    .describe(`How many items. ${PAGE.default} unless you say, ${PAGE.max} at most.`),
  cursor: z.string().max(600).optional().describe("nextCursor from the page before."),
};

/** Many rows, newest first unless `order` says otherwise. */
export function list(
  spec: Reads & {
    /** A column that never changes order, and its type. */
    order?: { by: string; type: "timestamptz" | "text"; dir?: "ASC" | "DESC" };
    /** Breaks ties. Text, and unique. */
    key: string;
    dates?: { column: string; maxDays: number };
    /** The thing this list belongs to. An unknown one is a 404, not an empty list. */
    parent?: { table: string; column?: string; param: string };
    columnsNote?: string;
  },
): Endpoint {
  const { columns, order = { by: "created_at", type: "timestamptz" as const } } = spec;
  const dir = order.dir ?? (order.type === "text" ? "ASC" : "DESC");
  const maxDays = spec.dates?.maxDays;
  const input = z.strictObject({
    ...spec.input,
    ...(maxDays && {
      from: WHEN.describe(
        `Start, as a date or time. ${RANGE.default} days before the end if left out.`,
      ),
      to: WHEN.describe(
        `End, as a date or time. Now if left out. At most ${maxDays} days after from.`,
      ),
    }),
    ...pageInput,
    count: z
      .boolean()
      .optional()
      .describe("Also count every match, as total. It reads them all, so ask only when needed."),
    fields: FIELDS,
  });
  return {
    ...words(spec),
    method: "GET",
    kind: "read",
    idempotent: true,
    input,
    output: outputOf(columns),
    list: true,
    maxDays,
    cost: {
      tables: spec.tables,
      columns: spec.columnsNote ?? "Only the ones in the answer, or fewer with fields",
      rows: `${PAGE.default} by default, ${PAGE.max} at most, plus one to know if there are more`,
    },
    effects: "None",
    audit: [],
    async run(call, given, fields) {
      const { sql } = call;
      const limit = Number(given.limit ?? PAGE.default);
      const { params, p } = collector();
      const where = (spec.where?.(given, p, call) ?? []).filter(Boolean) as string[];
      if (spec.dates) {
        const { from, to } = range(given, spec.dates.maxDays);
        where.push(`${spec.dates.column} >= ${p(from.toISOString())}::timestamptz`);
        where.push(`${spec.dates.column} <= ${p(to.toISOString())}::timestamptz`);
      }
      const matching = `FROM ${spec.from} ${where.length ? `WHERE ${where.join(" AND ")}` : ""}`;
      const counted = given.count
        ? await sql.query(`SELECT count(*)::int AS n ${matching}`, [...params])
        : null;
      let after = "";
      if (given.cursor) {
        const [at, id] = openCursor(String(given.cursor), 2) as [string, string];
        if (order.type === "timestamptz" && !Number.isFinite(Date.parse(at))) {
          throw new McpFault(400, "invalid_cursor", "Use the nextCursor of the page before.");
        }
        after = `${where.length ? "AND" : "WHERE"} (${order.by}, ${spec.key}) ${
          dir === "DESC" ? "<" : ">"
        } (${p(at)}::${order.type}, ${p(id)})`;
      }
      // To the microsecond: a time cut to milliseconds would repeat or skip rows.
      const place =
        order.type === "timestamptz"
          ? `to_char(${order.by} AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`
          : order.by;
      const rows = await sql.query(
        `SELECT ${select(columns, fields)}, ${place} AS "_at", ${spec.key} AS "_id"
         ${matching} ${after}
         ORDER BY ${order.by} ${dir}, ${spec.key} ${dir} LIMIT ${p(limit + 1)}`,
        params,
      );
      if (!rows.length && !given.cursor && spec.parent) {
        const { table, column = "id", param } = spec.parent;
        const [found] = await sql.query(`SELECT 1 AS yes FROM ${table} WHERE ${column} = $1`, [
          given[param],
        ]);
        if (!found) throw new McpFault(404, "not_found", "There is nothing with that id.");
      }
      const hasMore = rows.length > limit;
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        items: page.map(plain),
        nextCursor: hasMore && last ? seal([String(last._at), String(last._id)]) : null,
        hasMore,
        ...(counted && { total: Number(counted[0]?.n ?? 0) }),
      };
    },
  };
}

/** One row, or a 404. */
export function one(spec: Reads & { where: Where }): Endpoint {
  return {
    ...words(spec),
    method: "GET",
    kind: "read",
    idempotent: true,
    input: z.strictObject({ ...spec.input, fields: FIELDS }),
    output: outputOf(spec.columns),
    list: false,
    cost: {
      tables: spec.tables,
      columns: "Only the ones in the answer, or fewer with fields",
      rows: "One",
    },
    effects: "None",
    audit: [],
    async run(call, given, fields) {
      const { sql } = call;
      const { params, p } = collector();
      const where = spec.where(given, p, call).filter(Boolean).join(" AND ") || "true";
      const [row] = await sql.query(
        `SELECT ${select(spec.columns, fields)} FROM ${spec.from} WHERE ${where} LIMIT 1`,
        params,
      );
      if (!row) throw new McpFault(404, "not_found", "There is nothing with that id.");
      return plain(row);
    },
  };
}

function words(spec: Words) {
  return {
    name: spec.name,
    path: spec.path,
    category: spec.category,
    summary: spec.summary,
    description: spec.description,
    when: spec.when,
    not: spec.not,
    omits: spec.omits ?? NOTHING,
    covers: spec.covers,
    example: spec.example ?? {},
    errors: spec.errors ?? [],
  };
}

/* Asking the site */

/** The address with its `:parts` filled in, and what is left over for the body. */
function fill(path: string, input: Input) {
  const rest = { ...input };
  const url = path.replace(/:(\w+)/g, (_, key: string) => {
    const value = rest[key];
    delete rest[key];
    return encodeURIComponent(String(value));
  });
  return { url, rest };
}

/** The site's answer to a refused call, in this API's words and with its status. */
export function refused(status: number, data: Record<string, unknown>): McpFault {
  const code = String(data.error ?? data.code ?? "refused").toLowerCase();
  const message =
    typeof data.message === "string" ? data.message : `The site refused this (${code}).`;
  const extra = typeof data.field === "string" ? { field: data.field } : {};
  // A 401 here is about the stand-in session, not the token, so a client must not sign in again.
  return new McpFault(status === 401 ? 403 : status, code, message, extra);
}

export const CONFIRM = {
  confirm: z.literal(true).describe("Must be true. Says that you mean it."),
  reason: z
    .string()
    .trim()
    .min(5)
    .max(500)
    .describe("Why, in a sentence. It is kept in the audit log."),
};

interface Asks extends Words {
  /** "POST /api/admin/users/:id/disable". It counts as covered. */
  route: string;
  tables: string[];
  input?: Shape;
  output?: Shape;
  /** What the route expects, when that is not simply the input. */
  body?: (input: Input) => unknown;
  /** Picks the answer out of what the route said. */
  pick?: (data: SiteAnswer, input: Input) => unknown;
  /** The route keeps the reason itself, so it is passed on. */
  sendReason?: boolean;
}

const DONE = { ok: z.boolean().describe("True: the change was made.") };

/** A change. */
export function change(
  spec: Omit<Asks, "covers"> & {
    kind: Exclude<Kind, "read">;
    idempotent?: boolean;
    effects: string;
    audit: string[];
    covers?: string[];
    rows?: string;
  },
): Endpoint {
  const [method, path] = spec.route.split(" ") as [string, string];
  const destructive = spec.kind === "destructive";
  return {
    ...words({ ...spec, covers: [spec.route, ...(spec.covers ?? [])] }),
    omits: spec.omits ?? "Everything else the route says. Read the thing again to see it as it is.",
    method: "POST",
    kind: spec.kind,
    idempotent: spec.idempotent ?? false,
    input: z.strictObject({ ...spec.input, ...(destructive && CONFIRM) }),
    output: z.object({ ...DONE, ...spec.output }),
    list: false,
    cost: {
      tables: spec.tables,
      columns: "The ones the change needs. The answer is only what is listed here",
      rows: spec.rows ?? "The one being changed, and what depends on it",
    },
    effects: spec.effects,
    audit: spec.audit,
    async run({ site }, given) {
      const { confirm: _, reason, ...input } = given as Input & { reason?: string };
      const kept = spec.sendReason || !destructive ? { ...input, reason } : input;
      const { url, rest } = fill(path, kept);
      const answer = await site(method, url, spec.body ? spec.body(kept) : rest);
      if (!answer.ok) throw refused(answer.status, answer.data);
      return { ok: true, ...((spec.pick?.(answer.data, given) as object) ?? {}) };
    },
  };
}

/** A read that the site already puts together from several places. The answer is cut to `output`. */
export function via(spec: Asks & { output: Shape; rows: string }): Endpoint {
  const [method, path] = spec.route.split(" ") as [string, string];
  return {
    ...words({ ...spec, covers: [spec.route, ...spec.covers] }),
    method: "GET",
    kind: "read",
    idempotent: true,
    input: z.strictObject({ ...spec.input, fields: FIELDS }),
    output: z.object(spec.output),
    list: false,
    cost: {
      tables: spec.tables,
      columns: "The ones the page behind it needs. The answer is cut to what is listed here",
      rows: spec.rows,
    },
    effects: "None",
    audit: [],
    async run({ site }, given) {
      const { fields: _, ...input } = given;
      const { url, rest } = fill(path, input);
      const params = new URLSearchParams(
        Object.entries(rest).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])),
      );
      const answer = await site(method, params.size ? `${url}?${params}` : url);
      if (!answer.ok) throw refused(answer.status, answer.data);
      return spec.pick ? spec.pick(answer.data, given) : answer.data;
    },
  };
}

/** A short list the site already holds in full, given out a page at a time. */
export function viaList(
  spec: Omit<Asks, "output" | "pick"> & {
    columns: Shape;
    rowsOf: (data: SiteAnswer, input: Input) => unknown[];
    rows: string;
  },
): Endpoint {
  const base = via({ ...spec, output: spec.columns });
  return {
    ...base,
    list: true,
    input: z.strictObject({ ...spec.input, ...pageInput, fields: FIELDS }),
    async run(call: Call, given) {
      const { limit = PAGE.default, cursor, fields: _, ...input } = given;
      const start = cursor ? Number(openCursor(String(cursor), 1)[0]) : 0;
      if (!Number.isInteger(start) || start < 0) {
        throw new McpFault(400, "invalid_cursor", "Use the nextCursor of the page before.");
      }
      const [method, path] = spec.route.split(" ") as [string, string];
      const { url, rest } = fill(path, input);
      const params = new URLSearchParams(
        Object.entries(rest).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])),
      );
      const answer = await call.site(method, params.size ? `${url}?${params}` : url);
      if (!answer.ok) throw refused(answer.status, answer.data);
      const all = spec.rowsOf(answer.data, given);
      const end = start + Number(limit);
      return {
        items: all.slice(start, end),
        nextCursor: end < all.length ? seal([String(end)]) : null,
        hasMore: end < all.length,
      };
    },
  };
}
