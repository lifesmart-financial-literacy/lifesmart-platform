import { wordedMail } from "../email-wording";
import type { AdminApp, AdminRouteCtx } from "./context";
import { sendAndLogMail, emailEnabled } from "../email";
import { SUPPORT_TOPICS } from "../account/support";

const iso = (v: unknown) => (v ? new Date(v as string).toISOString() : null);
const ENTITY = { users: "user", orgs: "org" } as const;
const NEED = { users: "accounts.users.view", orgs: "accounts.orgs.view" } as const;
export const cleanTag = (v: unknown) =>
  String(v ?? "")
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9 -]/g, "")
    .replace(/\s+/g, "-")
    .slice(0, 30);

/** What staff write down: notes and tags, saved views, and answers to support requests. */
export function registerRecordRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body } = ctx;

  for (const kind of ["users", "orgs"] as const) {
    const base = `/api/admin/${kind}/:id/notes` as const;
    app.get(base, async (c) => {
      const g = await guard(c, false, NEED[kind]);
      if ("error" in g) return g.error;
      const params = [ENTITY[kind], c.req.param("id")];
      const sql = deps.sql(c.env);
      const [notes, tags] = await Promise.all([
        sql.query(
          `SELECT id, author_id, author_email, body, created_at FROM staff_note
           WHERE entity = $1 AND entity_id = $2 ORDER BY created_at DESC LIMIT 50`,
          params,
        ),
        sql.query(
          `SELECT tag FROM entity_tag WHERE entity = $1 AND entity_id = $2 ORDER BY tag`,
          params,
        ),
      ]);
      return c.json({
        notes: notes.map((n) => ({
          id: n.id,
          author: n.author_email,
          mine: n.author_id === g.user.id,
          body: n.body,
          createdAt: iso(n.created_at),
        })),
        tags: tags.map((t) => t.tag),
      });
    });
    app.post(base, async (c) => {
      const g = await guard(c, true, NEED[kind]);
      if ("error" in g) return g.error;
      const text = String((await body(c)).body ?? "")
        .trim()
        .slice(0, 4000);
      if (!text) return c.json({ error: "INVALID", field: "body", message: "Write a note." }, 400);
      const id = crypto.randomUUID();
      await deps.sql(c.env).query(
        `INSERT INTO staff_note (id, entity, entity_id, author_id, author_email, body)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [id, ENTITY[kind], c.req.param("id"), g.user.id, g.user.email, text],
      );
      // The note itself stays out of the audit log, which more people can read.
      await log(c, g.access, g.user, "note.added", c.req.param("id"), { noteId: id, on: kind });
      return c.json({ ok: true, id }, 201);
    });
    app.post(`/api/admin/${kind}/:id/notes/remove`, async (c) => {
      const g = await guard(c, true, NEED[kind]);
      if ("error" in g) return g.error;
      const [gone] = await deps.sql(c.env).query(
        `DELETE FROM staff_note WHERE id = $1 AND entity = $2 AND entity_id = $3
           AND (author_id = $4 OR $5) RETURNING body`,
        [
          String((await body(c)).id ?? ""),
          ENTITY[kind],
          c.req.param("id"),
          g.user.id,
          Boolean(g.effective.owner),
        ],
      );
      if (!gone) {
        return c.json({ error: "NOT_FOUND", message: "You can only remove your own notes." }, 404);
      }
      await log(c, g.access, g.user, "note.removed", c.req.param("id"), { on: kind });
      return c.json({
        ok: true,
        undo: { path: `/api/admin/${kind}/${c.req.param("id")}/notes`, body: { body: gone.body } },
      });
    });
    app.post(`/api/admin/${kind}/:id/tags`, async (c) => {
      const g = await guard(c, true, NEED[kind]);
      if ("error" in g) return g.error;
      const b = await body(c);
      const tag = cleanTag(b.tag);
      if (!tag) return c.json({ error: "INVALID", field: "tag", message: "Enter a tag." }, 400);
      const params = [ENTITY[kind], c.req.param("id"), tag];
      const sql = deps.sql(c.env);
      if (b.remove) {
        await sql.query(
          `DELETE FROM entity_tag WHERE entity = $1 AND entity_id = $2 AND tag = $3`,
          params,
        );
      } else {
        await sql.query(
          `INSERT INTO entity_tag (entity, entity_id, tag) VALUES ($1, $2, $3)
           ON CONFLICT DO NOTHING`,
          params,
        );
      }
      await log(c, g.access, g.user, b.remove ? "tag.removed" : "tag.added", c.req.param("id"), {
        tag,
        on: kind,
      });
      return c.json({
        ok: true,
        undo: {
          path: `/api/admin/${kind}/${c.req.param("id")}/tags`,
          body: { tag, remove: !b.remove },
        },
      });
    });
  }

  // Saved filters. Personal, so no audit entry.
  app.get("/api/admin/views", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    const rows = await deps
      .sql(c.env)
      .query(`SELECT id, page, name, query FROM saved_view WHERE user_id = $1 ORDER BY name`, [
        g.user.id,
      ]);
    return c.json({ views: rows });
  });
  app.post("/api/admin/views", async (c) => {
    const g = await guard(c, true);
    if ("error" in g) return g.error;
    const b = await body(c);
    const name = String(b.name ?? "")
      .trim()
      .slice(0, 40);
    const page = String(b.page ?? "");
    if (!name) return c.json({ error: "INVALID", field: "name", message: "Name this view." }, 400);
    if (!/^\/admin\/[a-z]+$/.test(page)) return c.json({ error: "INVALID" }, 400);
    const query = new URLSearchParams(String(b.query ?? "").slice(0, 1000));
    for (const key of ["offset", "cursor"]) query.delete(key);
    await deps.sql(c.env).query(
      `INSERT INTO saved_view (id, user_id, page, name, query) VALUES ($1, $2, $3, $4, $5)
       ON CONFLICT (user_id, page, name) DO UPDATE SET query = EXCLUDED.query`,
      [crypto.randomUUID(), g.user.id, page, name, query.toString()],
    );
    return c.json({ ok: true });
  });
  app.post("/api/admin/views/remove", async (c) => {
    const g = await guard(c, true);
    if ("error" in g) return g.error;
    const [view] = await deps
      .sql(c.env)
      .query(`DELETE FROM saved_view WHERE id = $1 AND user_id = $2 RETURNING page, name, query`, [
        String((await body(c)).id ?? ""),
        g.user.id,
      ]);
    return view
      ? c.json({ ok: true, undo: { path: "/api/admin/views", body: view } })
      : c.json({ error: "NOT_FOUND" }, 404);
  });

  // Support requests from the help page.
  app.get("/api/admin/support", async (c) => {
    const g = await guard(c, false, "accounts.support.manage");
    if ("error" in g) return g.error;
    const status = c.req.query("status") === "closed" ? "closed" : "open";
    const rows = await deps.sql(c.env).query(
      `SELECT r.*, u.name FROM support_request r LEFT JOIN "user" u ON u.id = r.user_id
       WHERE r.status = $1 ORDER BY r.created_at DESC LIMIT 100`,
      [status],
    );
    return c.json({
      requests: rows.map((r) => ({
        id: r.id,
        userId: r.user_id,
        name: r.name,
        email: r.email,
        topic: SUPPORT_TOPICS.find((t) => t.value === r.topic)?.label ?? r.topic,
        message: r.message,
        context: r.context,
        status: r.status,
        createdAt: iso(r.created_at),
        closedAt: iso(r.closed_at),
        closedBy: r.closed_by,
      })),
    });
  });
  app.post("/api/admin/support/:id", async (c) => {
    const g = await guard(c, true, "accounts.support.manage");
    if ("error" in g) return g.error;
    const b = await body(c);
    const status = b.status === "open" ? "open" : "closed";
    const reply = String(b.reply ?? "")
      .trim()
      .slice(0, 4000);
    const [row] = await deps.sql(c.env).query(
      `UPDATE support_request SET status = $2,
         closed_at = CASE WHEN $2 = 'closed' THEN now() END,
         closed_by = CASE WHEN $2 = 'closed' THEN $3 END
       WHERE id = $1 RETURNING id, email, user_id`,
      [c.req.param("id"), status, g.user.email],
    );
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    if (reply && emailEnabled(c.env)) {
      await sendAndLogMail(
        c.env,
        wordedMail("support_reply", {
          to: String(row.email),
          url: new URL("/help", c.env.ACCOUNTS_URL).toString(),
          vars: { reply },
        }),
        deps.fetch,
        g.access,
        { supportRequestId: String(row.id) },
      );
    }
    await log(c, g.access, g.user, `support.${status}`, String(row.email), {
      requestId: row.id,
      userId: row.user_id,
      replied: Boolean(reply),
    });
    return c.json({
      ok: true,
      undo:
        status === "closed" && !reply
          ? { path: `/api/admin/support/${row.id}`, body: { status: "open" } }
          : undefined,
    });
  });

  // One box for everything, used by the command palette.
  app.get("/api/admin/search", async (c) => {
    const g = await guard(c, false);
    if ("error" in g) return g.error;
    const q = (c.req.query("q") ?? "").trim().toLowerCase().slice(0, 100);
    if (q.length < 2) return c.json({ results: [] });
    const like = `%${q.replace(/[%_\\]/g, "\\$&")}%`;
    const claim = g.effective.permissionsClaim ?? g.effective.permissions;
    const may = (key: string) => claim.includes("*") || claim.includes(key);
    const sql = deps.sql(c.env);
    const groups: [boolean, string, string][] = [
      [
        may("accounts.users.view"),
        "Person",
        `SELECT coalesce(nullif(name, ''), email) || ' (' || email || ')' AS label,
           '/admin/users/' || id AS href FROM "user"
         WHERE lower(email) LIKE $1 OR lower(name) LIKE $1 OR id = $2 ORDER BY name LIMIT 6`,
      ],
      [
        may("accounts.orgs.view"),
        "Organisation",
        `SELECT DISTINCT o.name AS label, '/admin/orgs/' || o.id AS href FROM organisation o
         LEFT JOIN organisation_domain d ON d.organisation_id = o.id
         WHERE lower(o.name) LIKE $1 OR o.slug LIKE $1 OR d.domain LIKE $1 OR o.id = $2
         ORDER BY o.name LIMIT 6`,
      ],
      [
        may("accounts.invites.view"),
        "Invitation",
        `SELECT email AS label, '/admin/invites?q=' || email AS href FROM invite
         WHERE (lower(email) LIKE $1 OR id::text = $2) AND accepted_at IS NULL
         ORDER BY created_at DESC LIMIT 4`,
      ],
      [
        may("accounts.domains.manage"),
        "Sign-up domain",
        `SELECT domain AS label, '/admin/domains' AS href FROM allowed_domain
         WHERE domain LIKE $1 AND $2 <> '' LIMIT 4`,
      ],
      [
        may("api_keys.manage"),
        "API key",
        `SELECT app || ': ' || label AS label, '/admin/keys' AS href FROM api_keys
         WHERE lower(app) LIKE $1 OR lower(label) LIKE $1 OR id::text = $2 LIMIT 4`,
      ],
      [
        may("accounts.audit.view"),
        "Audit entry",
        `SELECT action || ' by ' || coalesce(actor_email, 'system') AS label,
           '/admin/audit?q=' || $2::text AS href FROM audit_log
         WHERE id::text = $2 OR request_id = $2 OR lower(target) LIKE $1
         ORDER BY created_at DESC LIMIT 1`,
      ],
    ];
    const found = await Promise.all(
      groups.map(async ([allowed, hint, text]) =>
        allowed
          ? (await sql.query(text, [like, q])).map((r) => ({
              label: r.label,
              href: r.href,
              hint,
            }))
          : [],
      ),
    );
    return c.json({ results: found.flat() });
  });
}
