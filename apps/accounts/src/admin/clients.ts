import type { Context } from "hono";
import { TENANT_TOOLS } from "../../../../packages/permissions/src/index";
import { hashClientSecret, newClientSecret, overlapEnds, overlapSecret } from "../oidc";
import type { AdminApp, AdminRouteCtx, AppEnv } from "./context";

type C = Context<AppEnv>;
type Row = Record<string, unknown>;
const NEED = "accounts.clients.manage";
export const CLIENT_SCOPES = ["openid", "profile", "email", "permissions", "offline_access"];
const OVERLAP_HOURS = 24;

const lines = (v: unknown) => [
  ...new Set(
    (Array.isArray(v) ? v.map(String) : String(v ?? "").split(/[\s,]+/))
      .map((s) => s.trim())
      .filter(Boolean),
  ),
];
/** Null when fine, otherwise what is wrong. An address here decides where sign-ins can be sent. */
export function redirectProblem(value: string): string | null {
  if (value.includes("*")) return `Write each address in full, without a star: ${value}`;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return `This is not a web address: ${value}`;
  }
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1"].includes(url.hostname);
  if (url.protocol !== "https:" && !local) return `Use https: ${value}`;
  if (url.hash || value.includes("#")) return `Remove the part after #: ${value}`;
  if (url.username || url.password) return `Remove the sign-in details: ${value}`;
  return null;
}

const publicClient = (r: Row) => {
  const meta = (r.metadata ?? {}) as Record<string, unknown>;
  return {
    clientId: r.client_id,
    name: r.name ?? r.client_id,
    disabled: Boolean(r.disabled),
    redirectUris: (r.redirect_uris as string[]) ?? [],
    postLogoutUris: (r.post_logout_redirect_uris as string[]) ?? [],
    backchannelLogoutUri: r.backchannel_logout_uri ?? null,
    scopes: (r.scopes as string[]) ?? CLIENT_SCOPES,
    askFirst: !r.skip_consent,
    uri: r.uri ?? null,
    icon: r.icon ?? null,
    description: meta.description ?? null,
    toolId: meta.toolId ?? null,
    launcher: meta.launcher !== false,
    createdAt: r.created_at ? new Date(r.created_at as string).toISOString() : null,
    updatedAt: r.updated_at ? new Date(r.updated_at as string).toISOString() : null,
    oldSecretUntil: overlapEnds((r.client_secret as string | null) ?? null),
    people: r.people === undefined ? undefined : Number(r.people),
    lastUsedAt: r.last_used ? new Date(r.last_used as string).toISOString() : null,
  };
};

/** Apps that sign people in with LifeSmart. Replaces running scripts against the database. */
export function registerClientRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body } = ctx;
  const bad = (c: C, field: string, message: string) =>
    c.json({ error: "INVALID", field, message }, 400);

  const select = `SELECT c.*,
      (SELECT count(DISTINCT t.user_id) FROM oauth_refresh_token t WHERE t.client_id = c.client_id) AS people,
      (SELECT max(t.created_at) FROM oauth_refresh_token t WHERE t.client_id = c.client_id) AS last_used
    FROM oauth_client c`;

  app.get("/api/admin/clients", async (c) => {
    const g = await guard(c, false, NEED);
    if ("error" in g) return g.error;
    const rows = await deps.sql(c.env).query(`${select} ORDER BY lower(c.name), c.client_id`);
    return c.json({ clients: rows.map(publicClient) });
  });

  app.get("/api/admin/clients/:id", async (c) => {
    const g = await guard(c, false, NEED);
    if ("error" in g) return g.error;
    const [row] = await deps
      .sql(c.env)
      .query(`${select} WHERE c.client_id = $1`, [c.req.param("id")]);
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    return c.json({ client: publicClient(row) });
  });

  /** The fields both forms share, checked. */
  function read(c: C, b: Record<string, unknown>) {
    const name = String(b.name ?? "")
      .trim()
      .slice(0, 80);
    if (!name) return { error: bad(c, "name", "Give the app a name.") };
    const redirectUris = lines(b.redirectUris);
    if (!redirectUris.length) {
      return { error: bad(c, "redirectUris", "Add at least one address to return to.") };
    }
    const postLogoutUris = lines(b.postLogoutUris);
    for (const [field, list] of [
      ["redirectUris", redirectUris],
      ["postLogoutUris", postLogoutUris],
    ] as const) {
      if (list.length > 20) return { error: bad(c, field, "Use 20 addresses or fewer.") };
      const problem = list.map(redirectProblem).find(Boolean);
      if (problem) return { error: bad(c, field, problem) };
    }
    const single = (key: string) => {
      const value = String(b[key] ?? "").trim() || null;
      const problem = value && redirectProblem(value);
      return { value, error: problem ? bad(c, key, problem) : null };
    };
    const backchannel = single("backchannelLogoutUri");
    if (backchannel.error) return { error: backchannel.error };
    const uri = single("uri");
    if (uri.error) return { error: uri.error };
    const asked = Array.isArray(b.scopes) ? b.scopes.map(String) : CLIENT_SCOPES;
    const scopes = CLIENT_SCOPES.filter((s) => s === "openid" || asked.includes(s));
    const toolId = String(b.toolId ?? "").trim() || null;
    if (toolId && !TENANT_TOOLS.some((t) => t.id === toolId))
      return { error: bad(c, "toolId", "Choose a tool.") };
    return {
      name,
      redirectUris,
      postLogoutUris,
      backchannelLogoutUri: backchannel.value,
      uri: uri.value,
      scopes,
      askFirst: b.askFirst === true,
      metadata: {
        launcher: b.launcher !== false,
        description:
          String(b.description ?? "")
            .trim()
            .slice(0, 200) || undefined,
        toolId,
      },
    };
  }

  app.post("/api/admin/clients", async (c) => {
    const g = await guard(c, true, NEED);
    if ("error" in g) return g.error;
    const b = await body(c);
    const clientId = String(b.clientId ?? "")
      .trim()
      .toLowerCase();
    if (!/^[a-z][a-z0-9-]{1,48}$/.test(clientId)) {
      return bad(c, "clientId", "Use lowercase letters, numbers and hyphens, like networth.");
    }
    const f = read(c, b);
    if ("error" in f && f.error) return f.error;
    if (!("name" in f)) return c.json({ error: "INVALID" }, 400);
    const secret = newClientSecret();
    const made = await deps.sql(c.env).query(
      `INSERT INTO oauth_client (id, client_id, client_secret, name, redirect_uris,
         post_logout_redirect_uris, backchannel_logout_uri, scopes, skip_consent, enable_end_session,
         disabled, token_endpoint_auth_method, grant_types, response_types, require_pkce, uri, metadata,
         created_at, updated_at)
       VALUES ($1, $2, $3, $4, $5::text[], $6::text[], $7, $8::text[], $9, true, false,
         'client_secret_basic', ARRAY['authorization_code', 'refresh_token'], ARRAY['code'], true,
         $10, $11::jsonb, now(), now())
       ON CONFLICT (client_id) DO NOTHING RETURNING client_id`,
      [
        crypto.randomUUID(),
        clientId,
        await hashClientSecret(secret),
        f.name,
        f.redirectUris,
        f.postLogoutUris,
        f.backchannelLogoutUri,
        f.scopes,
        !f.askFirst,
        f.uri,
        JSON.stringify(f.metadata),
      ],
    );
    if (!made.length) return bad(c, "clientId", "There is already an app with this id.");
    await log(c, g.access, g.user, "client.created", clientId, {
      redirectUris: f.redirectUris,
      scopes: f.scopes,
      askFirst: f.askFirst,
    });
    return c.json({ ok: true, clientId, secret, open: `/admin/clients/${clientId}` }, 201);
  });

  app.post("/api/admin/clients/:id", async (c) => {
    const g = await guard(c, true, NEED);
    if ("error" in g) return g.error;
    const clientId = c.req.param("id");
    const sql = deps.sql(c.env);
    const [was] = await sql.query(`SELECT * FROM oauth_client WHERE client_id = $1`, [clientId]);
    if (!was) return c.json({ error: "NOT_FOUND" }, 404);
    const f = read(c, await body(c));
    if ("error" in f && f.error) return f.error;
    if (!("name" in f)) return c.json({ error: "INVALID" }, 400);
    // Keep anything the scripts stored that this form does not show, such as stagingUrl.
    const metadata = { ...((was.metadata as object | null) ?? {}), ...f.metadata };
    await sql.query(
      `UPDATE oauth_client SET name = $2, redirect_uris = $3::text[], post_logout_redirect_uris = $4::text[],
         backchannel_logout_uri = $5, scopes = $6::text[], skip_consent = $7, uri = $8,
         metadata = $9::jsonb, enable_end_session = true, updated_at = now() WHERE client_id = $1`,
      [
        clientId,
        f.name,
        f.redirectUris,
        f.postLogoutUris,
        f.backchannelLogoutUri,
        f.scopes,
        !f.askFirst,
        f.uri,
        JSON.stringify(metadata),
      ],
    );
    const before = publicClient(was);
    await log(c, g.access, g.user, "client.updated", clientId, {
      from: {
        redirectUris: before.redirectUris,
        scopes: before.scopes,
        askFirst: before.askFirst,
      },
      to: { redirectUris: f.redirectUris, scopes: f.scopes, askFirst: f.askFirst },
    });
    return c.json({ ok: true });
  });

  app.post("/api/admin/clients/:id/secret", async (c) => {
    const g = await guard(c, true, NEED);
    if ("error" in g) return g.error;
    const clientId = c.req.param("id");
    const now = (await body(c)).now === true;
    const sql = deps.sql(c.env);
    const [row] = await sql.query(`SELECT client_secret FROM oauth_client WHERE client_id = $1`, [
      clientId,
    ]);
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    const secret = newClientSecret();
    const hash = await hashClientSecret(secret);
    const stored = now
      ? hash
      : overlapSecret(
          hash,
          row.client_secret as string | null,
          Date.now() + OVERLAP_HOURS * 3_600_000,
        );
    await sql.query(
      `UPDATE oauth_client SET client_secret = $2, updated_at = now() WHERE client_id = $1`,
      [clientId, stored],
    );
    await log(c, g.access, g.user, "client.secret_replaced", clientId, {
      overlapHours: now ? 0 : OVERLAP_HOURS,
    });
    return c.json({ ok: true, clientId, secret, open: `/admin/clients/${clientId}` });
  });

  for (const action of ["disable", "enable"] as const) {
    app.post(`/api/admin/clients/:id/${action}`, async (c) => {
      const g = await guard(c, true, NEED);
      if ("error" in g) return g.error;
      const [row] = await deps
        .sql(c.env)
        .query(
          `UPDATE oauth_client SET disabled = $2, updated_at = now() WHERE client_id = $1 RETURNING client_id`,
          [c.req.param("id"), action === "disable"],
        );
      if (!row) return c.json({ error: "NOT_FOUND" }, 404);
      await log(c, g.access, g.user, `client.${action}d`, c.req.param("id"));
      return c.json({ ok: true });
    });
  }

  app.post("/api/admin/clients/:id/remove", async (c) => {
    const g = await guard(c, true, NEED);
    if ("error" in g) return g.error;
    const clientId = c.req.param("id");
    const sql = deps.sql(c.env);
    const [row] = await sql.query(`SELECT disabled FROM oauth_client WHERE client_id = $1`, [
      clientId,
    ]);
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    if (!row.disabled) {
      return c.json(
        { error: "STILL_ON", message: "Turn it off first, and check nobody needs it." },
        409,
      );
    }
    await sql.query(`DELETE FROM oauth_client WHERE client_id = $1`, [clientId]);
    await log(c, g.access, g.user, "client.removed", clientId);
    return c.json({ ok: true, next: "/admin/clients" });
  });
}
