import { z } from "zod";
import { hashInviteToken, isEmail, normalizeEmail } from "../access";
import type { Sql } from "../db";
import type { App, Ctx, Shared } from "../routes/context";
import { plan, reconcile, recordRun, SKIPPED, countChanges } from "./directory";

/**
 * SCIM 2.0 (RFC 7643 and 7644) for organisations: Microsoft Entra ID, Okta and others send people
 * and groups here as they change. Covers what those send: create, read, replace, patch and delete
 * for Users and Groups, filtering with "eq", and paging. Bulk and sorting are not supported, and
 * /ServiceProviderConfig says so.
 */
const USER = "urn:ietf:params:scim:schemas:core:2.0:User";
const GROUP = "urn:ietf:params:scim:schemas:core:2.0:Group";
const LIST = "urn:ietf:params:scim:api:messages:2.0:ListResponse";
const ERROR = "urn:ietf:params:scim:api:messages:2.0:Error";
const MAX_PAGE = 200;

export const newScimToken = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  return `lsscim_${btoa(String.fromCharCode(...bytes)).replace(/[+/=]/g, (c) => ({ "+": "-", "/": "_", "=": "" })[c]!)}`;
};
export const hashScimToken = hashInviteToken;

class ScimError extends Error {
  constructor(
    readonly status: 400 | 401 | 404 | 409 | 501,
    message: string,
    readonly type?: "uniqueness" | "invalidValue" | "invalidFilter" | "invalidPath" | "mutability",
  ) {
    super(message);
  }
}

const loose = z.object({}).passthrough();
/** Entra sends true as "True". */
const flag = z.preprocess(
  (v) => (typeof v === "string" ? v.toLowerCase() === "true" : v),
  z.boolean(),
);
const userBody = loose.extend({
  userName: z.string().min(1).max(320).optional(),
  externalId: z.string().max(200).nullish(),
  displayName: z.string().max(200).nullish(),
  name: z
    .object({
      formatted: z.string().nullish(),
      givenName: z.string().nullish(),
      familyName: z.string().nullish(),
    })
    .partial()
    .nullish(),
  emails: z
    .array(z.object({ value: z.string(), type: z.string().nullish(), primary: flag.optional() }))
    .nullish(),
  active: flag.optional(),
});
type UserBody = z.infer<typeof userBody>;
const members = z.array(z.object({ value: z.string() }));
const groupBody = loose.extend({
  displayName: z.string().min(1).max(200),
  externalId: z.string().max(200).nullish(),
  members: members.nullish(),
});
const patchBody = z.object({
  Operations: z
    .array(z.object({ op: z.string(), path: z.string().nullish(), value: z.unknown().optional() }))
    .min(1)
    .max(100),
});

interface Person {
  id: string;
  externalId: string | null;
  userName: string;
  email: string;
  name: string | null;
  active: boolean;
}

/** Turns a user as the provider sends them into the few things we keep. */
export function readUser(body: UserBody, was?: Person) {
  const emails = body.emails ?? [];
  const work =
    emails.find((e) => e.primary) ?? emails.find((e) => e.type === "work") ?? emails[0] ?? null;
  const userName = body.userName ?? was?.userName ?? "";
  const email = normalizeEmail(work?.value ?? was?.email ?? userName);
  const parts = [body.name?.givenName, body.name?.familyName].filter(Boolean).join(" ");
  return {
    externalId: body.externalId === undefined ? (was?.externalId ?? null) : body.externalId,
    userName,
    // An address that was only ever the sign-in name follows it when it changes.
    email:
      !work && was && was.email === normalizeEmail(was.userName) ? normalizeEmail(userName) : email,
    name: body.displayName || body.name?.formatted || parts || was?.name || null,
    active: body.active ?? was?.active ?? true,
  };
}

/** Applies a PATCH to a plain copy of the user, in the shapes Entra, Okta and Google send. */
export function patchUser(operations: z.infer<typeof patchBody>["Operations"]): UserBody {
  const out: Record<string, unknown> = {};
  const set = (path: string, value: unknown) => {
    const name = path.replace(/^urn:[^:]+(?::[^:]+)*:(?=\w+$)/i, "");
    const key = name.toLowerCase();
    if (key === "active") out.active = value;
    else if (key === "username") out.userName = value;
    else if (key === "externalid") out.externalId = value;
    else if (key === "displayname") out.displayName = value;
    else if (key === "name") out.name = { ...(out.name as object), ...(value as object) };
    else if (key.startsWith("name.")) {
      const part = {
        "name.formatted": "formatted",
        "name.givenname": "givenName",
        "name.familyname": "familyName",
      }[key];
      if (part) out.name = { ...(out.name as object), [part]: value };
    } else if (key === "emails") out.emails = value;
    else if (/^emails\[.*\]\.value$/.test(key))
      out.emails = [{ value, type: "work", primary: true }];
    // Anything else is something we do not keep, such as a phone number.
  };
  for (const { op, path, value } of operations) {
    const kind = op.toLowerCase();
    if (!["add", "replace", "remove"].includes(kind)) {
      throw new ScimError(400, `"${op}" is not an operation.`, "invalidValue");
    }
    if (kind === "remove") {
      if (path && /^externalid$/i.test(path)) out.externalId = null;
      continue;
    }
    if (path) set(path, value);
    else if (value && typeof value === "object") {
      for (const [key, v] of Object.entries(value)) set(key, v);
    }
  }
  const read = userBody.safeParse(out);
  if (!read.success) throw new ScimError(400, "One of those values is not right.", "invalidValue");
  return read.data;
}

/** `attribute eq "value"`, the one filter every provider uses. */
export function readFilter(text: string | undefined, allowed: string[]) {
  if (!text) return null;
  const match = /^\s*([\w.:[\] "]+?)\s+eq\s+"((?:[^"\\]|\\.)*)"\s*$/i.exec(text);
  const attribute = match?.[1]?.toLowerCase();
  if (!match || !attribute || !allowed.includes(attribute)) {
    throw new ScimError(400, `Filter with one of: ${allowed.join(", ")}, and eq.`, "invalidFilter");
  }
  return { attribute, value: match[2]!.replace(/\\(.)/g, "$1") };
}

export function registerScim(app: App, { deps }: Shared) {
  type Guarded = { orgId: string; sql: Sql; base: string };
  const json = (c: Ctx, body: unknown, status = 200) =>
    c.body(JSON.stringify(body), status as 200, { "content-type": "application/scim+json" });

  /** Every request: whose token is it, and turn what went wrong into SCIM's own error format. */
  const route = (
    method: "get" | "post" | "put" | "patch" | "delete",
    path: string,
    handler: (c: Ctx, g: Guarded) => Promise<Response>,
  ) =>
    app[method](`/api/scim/v2${path}`, async (c) => {
      c.header("cache-control", "no-store");
      try {
        const token = /^Bearer\s+(\S+)$/i.exec(c.req.header("authorization") ?? "")?.[1];
        const sql = deps.sql(c.env);
        const [row] = token
          ? await sql.query(
              `SELECT d.organisation_id FROM organisation_directory d
               JOIN organisation o ON o.id = d.organisation_id AND o.status = 'active'
               WHERE d.token_hash = $1 AND d.source = 'scim'`,
              [await hashScimToken(token)],
            )
          : [];
        if (!row) throw new ScimError(401, "That token is not right, or was replaced.");
        const base = `${c.env.ACCOUNTS_URL.replace(/\/$/, "")}/api/scim/v2`;
        return await handler(c, { orgId: String(row.organisation_id), sql, base });
      } catch (error) {
        if (!(error instanceof ScimError)) throw error;
        return json(
          c,
          {
            schemas: [ERROR],
            status: String(error.status),
            ...(error.type ? { scimType: error.type } : {}),
            detail: error.message,
          },
          error.status,
        );
      }
    });

  const read = async <T>(c: Ctx, schema: z.ZodType<T>): Promise<T> => {
    const parsed = schema.safeParse(await c.req.json().catch(() => null));
    if (parsed.success) return parsed.data;
    const at = parsed.error.issues[0]?.path.join(".") || "the request";
    throw new ScimError(400, `Something is missing or wrong in ${at}.`, "invalidValue");
  };
  const pageOf = (c: Ctx) => {
    const whole = (name: string, fallback: number) => {
      const n = Number(c.req.query(name) ?? fallback);
      return Number.isInteger(n) ? n : fallback;
    };
    return {
      start: Math.max(1, whole("startIndex", 1)),
      count: Math.min(MAX_PAGE, Math.max(0, whole("count", 100))),
    };
  };
  const list = (
    c: Ctx,
    rows: Record<string, unknown>[],
    total: number,
    start: number,
    to: unknown[],
  ) =>
    json(c, {
      schemas: [LIST],
      totalResults: total,
      startIndex: start,
      itemsPerPage: rows.length,
      Resources: to,
    });

  /** Brings LifeSmart into line and tells the provider when something could not be done. */
  async function apply(c: Ctx, g: Guarded, people?: string[]) {
    const auth = deps.auth(c.env);
    const changes = await reconcile(
      { sql: g.sql, access: deps.access(c.env), auth },
      g.orgId,
      people,
    );
    await g.sql.query(
      `UPDATE organisation_directory SET last_sync_at = now(), last_error = NULL, last_error_at = NULL
       WHERE organisation_id = $1`,
      [g.orgId],
    );
    if (countChanges(changes) || changes.skipped.length) {
      await recordRun(g.sql, g.orgId, { status: "done", changes });
    }
    return changes;
  }

  // ---- Users
  const PERSON = `p.*, coalesce(p.user_name, p.email) AS shown`;
  const toPerson = (r: Record<string, unknown>): Person => ({
    id: String(r.id),
    externalId: (r.external_id as string | null) ?? null,
    userName: String(r.shown),
    email: String(r.email),
    name: (r.name as string | null) ?? null,
    active: Boolean(r.active),
  });
  const userOut = (g: Guarded, r: Record<string, unknown>) => {
    const p = toPerson(r);
    return {
      schemas: [USER],
      id: p.id,
      ...(p.externalId ? { externalId: p.externalId } : {}),
      userName: p.userName,
      ...(p.name ? { displayName: p.name, name: { formatted: p.name } } : {}),
      emails: [{ value: p.email, type: "work", primary: true }],
      active: p.active,
      meta: {
        resourceType: "User",
        created: new Date(r.created_at as string).toISOString(),
        lastModified: new Date(r.updated_at as string).toISOString(),
        location: `${g.base}/Users/${p.id}`,
      },
    };
  };
  const findUser = async (g: Guarded, id: string) => {
    const [row] = await g.sql.query(
      `SELECT ${PERSON} FROM directory_person p WHERE p.organisation_id = $1 AND p.id = $2`,
      [g.orgId, id],
    );
    if (!row) throw new ScimError(404, "There is nobody with that id.");
    return row;
  };

  /** Checks before writing, so a person who could never join is refused and not half made. */
  async function saveUser(c: Ctx, g: Guarded, person: ReturnType<typeof readUser>, id?: string) {
    if (!isEmail(person.email)) {
      throw new ScimError(
        400,
        "They need an email address, as userName or in emails.",
        "invalidValue",
      );
    }
    const [clash] = await g.sql.query(
      `SELECT 1 FROM directory_person WHERE organisation_id = $1 AND id <> $2
         AND (lower(email) = $3 OR lower(coalesce(user_name, email)) = lower($4))`,
      [g.orgId, id ?? "", person.email, person.userName],
    );
    if (clash) throw new ScimError(409, "Someone with that name is here already.", "uniqueness");
    const listed = { ...person, groups: [] };
    if (person.active) {
      const { skipped } = await plan(g.sql, g.orgId, [listed]);
      const no = skipped.find((s) => s.reason !== "closed");
      if (no) throw new ScimError(400, `${no.email} ${SKIPPED[no.reason]}.`, "invalidValue");
    }
    const saved = id ?? crypto.randomUUID();
    await g.sql.query(
      `INSERT INTO directory_person (id, organisation_id, external_id, email, user_name, name, active)
       VALUES ($1, $2, $3, $4, $5, $6, $7)
       ON CONFLICT (id) DO UPDATE SET external_id = $3, email = $4, user_name = $5, name = $6,
         active = $7, updated_at = now()`,
      [
        saved,
        g.orgId,
        person.externalId,
        person.email,
        person.userName,
        person.name,
        person.active,
      ],
    );
    const { skipped } = await apply(c, g, [saved]);
    const no = skipped[0];
    if (no && no.reason !== "closed") {
      // Tell them, so it shows as a failure over there and is tried again.
      if (!id) await g.sql.query(`DELETE FROM directory_person WHERE id = $1`, [saved]);
      throw new ScimError(409, `${no.email} ${SKIPPED[no.reason]}.`);
    }
    return findUser(g, saved);
  }

  route("get", "/Users", async (c, g) => {
    const filter = readFilter(c.req.query("filter"), [
      "username",
      "externalid",
      "id",
      "emails.value",
      'emails[type eq "work"].value',
    ]);
    const { start, count } = pageOf(c);
    const column =
      filter && filter.attribute === "username"
        ? "lower(coalesce(p.user_name, p.email)) = lower($2)"
        : filter?.attribute === "externalid"
          ? "p.external_id = $2"
          : filter?.attribute === "id"
            ? "p.id = $2"
            : "lower(p.email) = lower($2)";
    const rows = await g.sql.query(
      `SELECT ${PERSON}, count(*) OVER ()::int AS total FROM directory_person p
       WHERE p.organisation_id = $1 AND ($2::text IS NULL OR ${column})
       ORDER BY p.created_at, p.id OFFSET $3 LIMIT $4`,
      [g.orgId, filter?.value ?? null, start - 1, count],
    );
    let total = Number(rows[0]?.total ?? 0);
    if (!rows.length && !filter) {
      const [n] = await g.sql.query(
        `SELECT count(*)::int AS n FROM directory_person WHERE organisation_id = $1`,
        [g.orgId],
      );
      total = Number(n?.n ?? 0);
    }
    return list(
      c,
      rows,
      total,
      start,
      rows.map((r) => userOut(g, r)),
    );
  });
  route("get", "/Users/:id", async (c, g) =>
    json(c, userOut(g, await findUser(g, c.req.param("id")!))),
  );
  route("post", "/Users", async (c, g) => {
    const row = await saveUser(c, g, readUser(await read(c, userBody)));
    const out = userOut(g, row);
    c.header("location", out.meta.location);
    return json(c, out, 201);
  });
  route("put", "/Users/:id", async (c, g) => {
    const was = toPerson(await findUser(g, c.req.param("id")!));
    const row = await saveUser(c, g, readUser(await read(c, userBody), was), was.id);
    return json(c, userOut(g, row));
  });
  route("patch", "/Users/:id", async (c, g) => {
    const was = toPerson(await findUser(g, c.req.param("id")!));
    const { Operations } = await read(c, patchBody);
    const row = await saveUser(c, g, readUser(patchUser(Operations), was), was.id);
    return json(c, userOut(g, row));
  });
  route("delete", "/Users/:id", async (c, g) => {
    const { id } = toPerson(await findUser(g, c.req.param("id")!));
    await g.sql.query(`UPDATE directory_person SET active = false WHERE id = $1`, [id]);
    const { skipped } = await apply(c, g, [id]);
    if (skipped.length) {
      throw new ScimError(409, `${skipped[0]!.email} ${SKIPPED[skipped[0]!.reason]}.`);
    }
    await g.sql.query(`DELETE FROM directory_person WHERE id = $1`, [id]);
    return c.body(null, 204);
  });

  // ---- Groups
  const groupOut = async (c: Ctx, g: Guarded, rows: Record<string, unknown>[]) => {
    const without = (c.req.query("excludedAttributes") ?? "").toLowerCase().includes("members");
    const people = without
      ? []
      : await g.sql.query(
          `SELECT m.group_id, p.id, p.email FROM directory_group_person m
           JOIN directory_person p ON p.id = m.person_id WHERE m.group_id = ANY($1)`,
          [rows.map((r) => r.id)],
        );
    return rows.map((r) => ({
      schemas: [GROUP],
      id: String(r.id),
      ...(r.external_id ? { externalId: String(r.external_id) } : {}),
      displayName: String(r.name),
      ...(without
        ? {}
        : {
            members: people
              .filter((p) => p.group_id === r.id)
              .map((p) => ({
                value: String(p.id),
                display: String(p.email),
                $ref: `${g.base}/Users/${String(p.id)}`,
              })),
          }),
      meta: {
        resourceType: "Group",
        created: new Date(r.created_at as string).toISOString(),
        lastModified: new Date(r.updated_at as string).toISOString(),
        location: `${g.base}/Groups/${String(r.id)}`,
      },
    }));
  };
  const findGroup = async (g: Guarded, id: string) => {
    const [row] = await g.sql.query(
      `SELECT * FROM directory_group WHERE organisation_id = $1 AND id = $2`,
      [g.orgId, id],
    );
    if (!row) throw new ScimError(404, "There is no group with that id.");
    return row;
  };
  const freeName = async (g: Guarded, name: string, id = "") => {
    const [clash] = await g.sql.query(
      `SELECT 1 FROM directory_group WHERE organisation_id = $1 AND lower(name) = lower($2) AND id <> $3`,
      [g.orgId, name, id],
    );
    if (clash) throw new ScimError(409, "There is already a group with that name.", "uniqueness");
  };
  const addPeople = (g: Guarded, id: string, people: string[]) => ({
    text: `INSERT INTO directory_group_person (group_id, person_id)
           SELECT $1, p.id FROM directory_person p WHERE p.organisation_id = $2 AND p.id = ANY($3)
           ON CONFLICT DO NOTHING`,
    params: [id, g.orgId, people],
  });
  const dropPeople = (id: string, people: string[] | null) => ({
    text: `DELETE FROM directory_group_person WHERE group_id = $1
           AND ($2::text[] IS NULL OR person_id = ANY($2))`,
    params: [id, people],
  });

  route("get", "/Groups", async (c, g) => {
    const filter = readFilter(c.req.query("filter"), ["displayname", "externalid", "id"]);
    const { start, count } = pageOf(c);
    const column = {
      displayname: "lower(name) = lower($2)",
      externalid: "external_id = $2",
      id: "id = $2",
    }[filter?.attribute ?? "id"];
    const rows = await g.sql.query(
      `SELECT *, count(*) OVER ()::int AS total FROM directory_group
       WHERE organisation_id = $1 AND ($2::text IS NULL OR ${column})
       ORDER BY created_at, id OFFSET $3 LIMIT $4`,
      [g.orgId, filter?.value ?? null, start - 1, count],
    );
    return list(c, rows, Number(rows[0]?.total ?? 0), start, await groupOut(c, g, rows));
  });
  route("get", "/Groups/:id", async (c, g) =>
    json(c, (await groupOut(c, g, [await findGroup(g, c.req.param("id")!)]))[0]),
  );
  route("post", "/Groups", async (c, g) => {
    const body = await read(c, groupBody);
    await freeName(g, body.displayName);
    const id = crypto.randomUUID();
    await g.sql.transaction([
      {
        text: `INSERT INTO directory_group (id, organisation_id, external_id, name) VALUES ($1, $2, $3, $4)`,
        params: [id, g.orgId, body.externalId ?? null, body.displayName],
      },
      addPeople(
        g,
        id,
        (body.members ?? []).map((m) => m.value),
      ),
    ]);
    const [out] = await groupOut(c, g, [await findGroup(g, id)]);
    c.header("location", out!.meta.location);
    return json(c, out, 201);
  });
  route("put", "/Groups/:id", async (c, g) => {
    const id = String((await findGroup(g, c.req.param("id")!)).id);
    const body = await read(c, groupBody);
    await freeName(g, body.displayName, id);
    await g.sql.transaction([
      {
        text: `UPDATE directory_group SET name = $2, external_id = coalesce($3, external_id),
               updated_at = now() WHERE id = $1`,
        params: [id, body.displayName, body.externalId ?? null],
      },
      dropPeople(id, null),
      addPeople(
        g,
        id,
        (body.members ?? []).map((m) => m.value),
      ),
    ]);
    await apply(c, g);
    return json(c, (await groupOut(c, g, [await findGroup(g, id)]))[0]);
  });
  route("patch", "/Groups/:id", async (c, g) => {
    const id = String((await findGroup(g, c.req.param("id")!)).id);
    const { Operations } = await read(c, patchBody);
    const steps: { text: string; params: unknown[] }[] = [];
    const ids = (value: unknown) => {
      const read = members.safeParse(Array.isArray(value) ? value : [value]);
      if (!read.success) throw new ScimError(400, "Members need a value.", "invalidValue");
      return read.data.map((m) => m.value);
    };
    const rename = async (name: unknown) => {
      if (typeof name !== "string" || !name.trim()) {
        throw new ScimError(400, "A group needs a name.", "invalidValue");
      }
      await freeName(g, name, id);
      steps.push({
        text: `UPDATE directory_group SET name = $2, updated_at = now() WHERE id = $1`,
        params: [id, name.trim().slice(0, 200)],
      });
    };
    for (const { op, path, value } of Operations) {
      const kind = op.toLowerCase();
      const about = (path ?? "").toLowerCase();
      if (about === "displayname") await rename(value);
      else if (about === "members") {
        if (kind === "remove") steps.push(dropPeople(id, value == null ? null : ids(value)));
        else {
          if (kind === "replace") steps.push(dropPeople(id, null));
          steps.push(addPeople(g, id, ids(value)));
        }
      } else if (about.startsWith("members[")) {
        const one = /^members\[\s*value\s+eq\s+"([^"]+)"\s*\]$/i.exec(path!)?.[1];
        if (!one || kind !== "remove") {
          throw new ScimError(400, `We cannot follow the path ${path}.`, "invalidPath");
        }
        steps.push(dropPeople(id, [one]));
      } else if (!path && value && typeof value === "object") {
        const v = value as { displayName?: unknown; members?: unknown };
        if (v.displayName !== undefined) await rename(v.displayName);
        if (v.members !== undefined) {
          if (kind === "replace") steps.push(dropPeople(id, null));
          steps.push(addPeople(g, id, ids(v.members)));
        }
      }
    }
    if (steps.length) await g.sql.transaction(steps);
    await apply(c, g);
    return json(c, (await groupOut(c, g, [await findGroup(g, id)]))[0]);
  });
  route("delete", "/Groups/:id", async (c, g) => {
    const row = await findGroup(g, c.req.param("id")!);
    // Emptied first, so whatever it gave people is taken back while we still know what that was.
    await g.sql.transaction([dropPeople(String(row.id), null)]);
    await apply(c, g);
    await g.sql.query(`DELETE FROM directory_group WHERE id = $1`, [row.id]);
    return c.body(null, 204);
  });

  // ---- What we can do, for providers that ask first
  const off = { supported: false };
  route("get", "/ServiceProviderConfig", async (c, g) =>
    json(c, {
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:ServiceProviderConfig"],
      patch: { supported: true },
      bulk: { ...off, maxOperations: 0, maxPayloadSize: 0 },
      filter: { supported: true, maxResults: MAX_PAGE },
      changePassword: off,
      sort: off,
      etag: off,
      authenticationSchemes: [
        { type: "oauthbearertoken", name: "Bearer token", description: "Made by an owner." },
      ],
      meta: { resourceType: "ServiceProviderConfig", location: `${g.base}/ServiceProviderConfig` },
    }),
  );
  const TYPES = [
    { id: "User", endpoint: "/Users", schema: USER },
    { id: "Group", endpoint: "/Groups", schema: GROUP },
  ];
  route("get", "/ResourceTypes", async (c) => {
    const rows = TYPES.map((t) => ({
      schemas: ["urn:ietf:params:scim:schemas:core:2.0:ResourceType"],
      name: t.id,
      ...t,
    }));
    return list(c, rows, rows.length, 1, rows);
  });
  route("get", "/Schemas", async (c) => {
    const text = (name: string, more = {}) => ({
      name,
      type: "string",
      multiValued: false,
      required: false,
      caseExact: false,
      mutability: "readWrite",
      returned: "default",
      uniqueness: "none",
      ...more,
    });
    const many = (name: string, subAttributes: unknown[]) =>
      text(name, { type: "complex", multiValued: true, subAttributes });
    const rows = [
      {
        id: USER,
        name: "User",
        attributes: [
          text("userName", { required: true, uniqueness: "server" }),
          text("externalId", { caseExact: true }),
          text("displayName"),
          text("name", {
            type: "complex",
            subAttributes: [text("formatted"), text("givenName"), text("familyName")],
          }),
          many("emails", [text("value"), text("type"), text("primary", { type: "boolean" })]),
          text("active", { type: "boolean" }),
        ],
      },
      {
        id: GROUP,
        name: "Group",
        attributes: [
          text("displayName", { required: true }),
          text("externalId", { caseExact: true }),
          many("members", [text("value", { mutability: "immutable" })]),
        ],
      },
    ];
    return list(c, rows, rows.length, 1, rows);
  });
}
