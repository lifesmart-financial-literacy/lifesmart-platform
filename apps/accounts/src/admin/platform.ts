import type { Context } from "hono";
import { parseAccessLevel } from "../rbac";
import { renderMail, sendMail, emailEnabled } from "../email";
import {
  applyWording,
  checkWording,
  isWordingId,
  variables,
  wordedMail,
  WORDINGS,
  type Wording,
} from "../email-wording";
import {
  getMaintenance,
  listFlags,
  NOTICE_AUDIENCES,
  NOTICE_KINDS,
  toNotice,
  type Maintenance,
} from "../platform";
import type { AdminApp, AdminRouteCtx, AppEnv } from "./context";

type C = Context<AppEnv>;
const NEED = "accounts.platform.manage";
const text = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
/** A date and time from a form, in UTC. Undefined when it is not one. */
const when = (v: unknown): string | null | undefined => {
  if (v === null || v === undefined || v === "") return null;
  const at = Date.parse(String(v));
  return Number.isNaN(at) ? undefined : new Date(at).toISOString();
};
const bad = (c: C, field: string, message: string) =>
  c.json({ error: "INVALID", field, message }, 400);

export function registerPlatformRoutes(app: AdminApp, ctx: AdminRouteCtx) {
  const { deps, guard, log, body } = ctx;

  // ---- Feature flags
  app.get("/api/admin/flags", async (c) => {
    const g = await guard(c, false, NEED);
    if ("error" in g) return g.error;
    return c.json({ flags: await listFlags(deps.sql(c.env)) });
  });

  app.post("/api/admin/flags", async (c) => {
    const g = await guard(c, true, NEED);
    if ("error" in g) return g.error;
    const b = await body(c);
    const sql = deps.sql(c.env);
    const key = text(b.key, 60).toLowerCase();
    if (!/^[a-z][a-z0-9-]{1,59}$/.test(key)) {
      return bad(c, "key", "Use lowercase letters, numbers and hyphens, starting with a letter.");
    }
    const [was] = await sql.query(`SELECT * FROM feature_flag WHERE key = $1`, [key]);
    if (b.create && was) return bad(c, "key", "There is already a flag with this name.");
    if (!b.create && !was) return c.json({ error: "NOT_FOUND" }, 404);
    const has = (name: string) => Object.hasOwn(b, name);
    const description = has("description") ? text(b.description, 300) : String(was?.description);
    if (!description) return bad(c, "description", "Say what it does.");
    const organisations = has("organisations")
      ? [...new Set((Array.isArray(b.organisations) ? b.organisations : []).map(String))]
      : ((was?.organisations as string[]) ?? []);
    if (organisations.length) {
      const found = await sql.query(`SELECT id FROM organisation WHERE id = ANY($1::text[])`, [
        organisations,
      ]);
      if (found.length !== organisations.length) {
        return bad(c, "organisations", "One of those organisations does not exist.");
      }
    }
    const levels = has("levels")
      ? [...new Set((Array.isArray(b.levels) ? b.levels : []).map(String))]
      : ((was?.levels as string[]) ?? []);
    if (levels.some((level) => !parseAccessLevel(level))) {
      return bad(c, "levels", "One of those access levels does not exist.");
    }
    let percentage = (was?.percentage as number | null) ?? null;
    if (has("percentage")) {
      percentage = b.percentage === null || b.percentage === "" ? null : Number(b.percentage);
      if (
        percentage !== null &&
        !(Number.isInteger(percentage) && percentage >= 0 && percentage <= 100)
      ) {
        return bad(c, "percentage", "Use a whole number from 0 to 100.");
      }
    }
    const enabled = has("enabled") ? b.enabled === true : Boolean(was?.enabled);
    await sql.query(
      `INSERT INTO feature_flag (key, description, enabled, organisations, levels, percentage, updated_by)
       VALUES ($1, $2, $3, $4::text[], $5::text[], $6, $7)
       ON CONFLICT (key) DO UPDATE SET description = EXCLUDED.description, enabled = EXCLUDED.enabled,
         organisations = EXCLUDED.organisations, levels = EXCLUDED.levels,
         percentage = EXCLUDED.percentage, updated_by = EXCLUDED.updated_by, updated_at = now()`,
      [key, description, enabled, organisations, levels, percentage, g.user.email],
    );
    await log(c, g.access, g.user, was ? "flag.updated" : "flag.created", key, {
      from: was
        ? {
            enabled: was.enabled,
            organisations: was.organisations,
            levels: was.levels,
            percentage: was.percentage,
          }
        : null,
      to: { enabled, organisations, levels, percentage },
    });
    const switched = was && Boolean(was.enabled) !== enabled;
    return c.json({
      ok: true,
      undo: switched ? { path: "/api/admin/flags", body: { key, enabled: !enabled } } : undefined,
    });
  });

  app.post("/api/admin/flags/remove", async (c) => {
    const g = await guard(c, true, NEED);
    if ("error" in g) return g.error;
    const key = text((await body(c)).key, 60);
    const [gone] = await deps
      .sql(c.env)
      .query(`DELETE FROM feature_flag WHERE key = $1 RETURNING *`, [key]);
    if (!gone) return c.json({ error: "NOT_FOUND" }, 404);
    await log(c, g.access, g.user, "flag.removed", key, { enabled: gone.enabled });
    return c.json({
      ok: true,
      undo: {
        path: "/api/admin/flags",
        body: {
          create: true,
          key,
          description: gone.description,
          enabled: gone.enabled,
          organisations: gone.organisations,
          levels: gone.levels,
          percentage: gone.percentage,
        },
      },
    });
  });

  // ---- Notices and maintenance mode
  app.get("/api/admin/notices", async (c) => {
    const g = await guard(c, false, NEED);
    if ("error" in g) return g.error;
    const sql = deps.sql(c.env);
    const [rows, maintenance] = await Promise.all([
      sql.query(
        `SELECT n.*, o.name AS organisation FROM notice n
         LEFT JOIN organisation o ON o.id = n.organisation_id ORDER BY n.starts_at DESC LIMIT 100`,
      ),
      getMaintenance(sql),
    ]);
    return c.json({
      notices: rows.map((r) => ({
        ...toNotice(r),
        organisation: r.organisation ?? null,
        createdBy: r.created_by ?? null,
      })),
      maintenance,
    });
  });

  app.post("/api/admin/notices", async (c) => {
    const g = await guard(c, true, NEED);
    if ("error" in g) return g.error;
    const b = await body(c);
    const sql = deps.sql(c.env);
    const kind = NOTICE_KINDS.find((k) => k === b.kind);
    const audience = NOTICE_AUDIENCES.find((k) => k === b.audience);
    const message = text(b.message, 300);
    const link = text(b.link, 500) || null;
    const startsAt = when(b.startsAt);
    const endsAt = when(b.endsAt);
    if (!kind) return bad(c, "kind", "Choose a kind.");
    if (!audience) return bad(c, "audience", "Choose who sees it.");
    if (!message) return bad(c, "message", "Write the notice.");
    if (link && !/^https:\/\/\S+$/.test(link)) return bad(c, "link", "Use a full https address.");
    if (startsAt === undefined) return bad(c, "startsAt", "Enter a date and time.");
    if (endsAt === undefined) return bad(c, "endsAt", "Enter a date and time.");
    if (endsAt && Date.parse(endsAt) <= (startsAt ? Date.parse(startsAt) : Date.now())) {
      return bad(c, "endsAt", "This has to be after it starts.");
    }
    const organisationId = text(b.organisationId, 100) || null;
    if (organisationId && audience === "sign-in") {
      return bad(c, "organisationId", "We do not know someone's organisation before they sign in.");
    }
    if (organisationId && !(await g.access.orgs.get(organisationId))) {
      return bad(c, "organisationId", "That organisation does not exist.");
    }
    const id = crypto.randomUUID();
    await sql.query(
      `INSERT INTO notice (id, kind, message, link, audience, organisation_id, starts_at, ends_at, created_by)
       VALUES ($1, $2, $3, $4, $5, $6, coalesce($7::timestamptz, now()), $8, $9)`,
      [id, kind, message, link, audience, organisationId, startsAt, endsAt, g.user.email],
    );
    await log(c, g.access, g.user, "notice.published", id, {
      kind,
      audience,
      message,
      organisationId,
      startsAt,
      endsAt,
    });
    return c.json({ ok: true, id }, 201);
  });

  app.post("/api/admin/notices/:id/end", async (c) => {
    const g = await guard(c, true, NEED);
    if ("error" in g) return g.error;
    const [row] = await deps.sql(c.env).query(
      `UPDATE notice SET ends_at = greatest(now(), starts_at)
       WHERE id = $1 AND (ends_at IS NULL OR ends_at > now()) RETURNING message`,
      [c.req.param("id")],
    );
    if (!row) return c.json({ error: "NOT_FOUND" }, 404);
    await log(c, g.access, g.user, "notice.ended", c.req.param("id"), { message: row.message });
    return c.json({ ok: true });
  });

  app.post("/api/admin/maintenance", async (c) => {
    const g = await guard(c, true, NEED);
    if ("error" in g) return g.error;
    const b = await body(c);
    const sql = deps.sql(c.env);
    if (b.on === false) {
      await sql.query(`DELETE FROM platform_setting WHERE key = 'maintenance'`);
      await log(c, g.access, g.user, "maintenance.ended", "platform");
      return c.json({ ok: true });
    }
    const message = text(b.message, 300);
    const startsAt = when(b.startsAt);
    const endsAt = when(b.endsAt);
    if (!message) return bad(c, "message", "Tell people what is happening.");
    if (startsAt === undefined) return bad(c, "startsAt", "Enter a date and time.");
    if (endsAt === undefined) return bad(c, "endsAt", "Enter a date and time.");
    if (endsAt && Date.parse(endsAt) <= (startsAt ? Date.parse(startsAt) : Date.now())) {
      return bad(c, "endsAt", "This has to be after it starts.");
    }
    const value: Maintenance = { message, startsAt: startsAt ?? new Date().toISOString(), endsAt };
    await sql.query(
      `INSERT INTO platform_setting (key, value, updated_by) VALUES ('maintenance', $1::jsonb, $2)
       ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_by = EXCLUDED.updated_by,
         updated_at = now()`,
      [JSON.stringify(value), g.user.email],
    );
    await log(c, g.access, g.user, "maintenance.started", "platform", { ...value });
    return c.json({ ok: true });
  });

  // ---- Email wording
  const latest = async (c: C, organisationId: string | null) => {
    const rows = await deps.sql(c.env).query(
      `SELECT DISTINCT ON (wording) * FROM email_wording
       WHERE organisation_id IS NOT DISTINCT FROM $1 ORDER BY wording, created_at DESC`,
      [organisationId],
    );
    return new Map(rows.map((r) => [String(r.wording), r]));
  };

  app.get("/api/admin/templates", async (c) => {
    const g = await guard(c, false, NEED);
    if ("error" in g) return g.error;
    const edited = await latest(c, null);
    return c.json({
      templates: Object.entries(WORDINGS).map(([id, w]) => ({
        id,
        title: w.title,
        when: w.when,
        subject: (edited.get(id)?.content as Wording | null)?.subject ?? w.subject,
        edited: Boolean(edited.get(id)?.content),
      })),
    });
  });

  app.get("/api/admin/templates/:id", async (c) => {
    const g = await guard(c, false, NEED);
    if ("error" in g) return g.error;
    const id = c.req.param("id");
    if (!isWordingId(id)) return c.json({ error: "NOT_FOUND" }, 404);
    const organisationId = c.req.query("org") || null;
    const w = WORDINGS[id];
    const own = (await latest(c, organisationId)).get(id)?.content as Wording | null | undefined;
    const general = organisationId
      ? ((await latest(c, null)).get(id)?.content as Wording | null | undefined)
      : null;
    const history = await deps.sql(c.env).query(
      `SELECT id, content, created_by, created_at FROM email_wording
       WHERE wording = $1 AND organisation_id IS NOT DISTINCT FROM $2
       ORDER BY created_at DESC LIMIT 20`,
      [id, organisationId],
    );
    const original: Wording = {
      subject: w.subject,
      heading: w.heading,
      body: w.body,
      button: w.button,
    };
    return c.json({
      id,
      title: w.title,
      when: w.when,
      variables: variables(id),
      sample: w.sample,
      words: own ?? general ?? original,
      edited: Boolean(own),
      original,
      history: history.map((h) => ({
        id: h.id,
        content: h.content,
        by: h.created_by,
        at: new Date(h.created_at as string).toISOString(),
      })),
    });
  });

  const draft = (b: Record<string, unknown>): Wording => ({
    subject: text(b.subject, 200),
    heading: text(b.heading, 200),
    body: text(b.body, 2100),
    button: text(b.button, 60),
  });
  const example = (c: C, id: keyof typeof WORDINGS, words: Wording, to: string) => {
    const mail = wordedMail(id, { to, url: c.env.ACCOUNTS_URL, vars: WORDINGS[id].sample });
    const { button, ...rest } = applyWording(words, WORDINGS[id].sample);
    // Already worded, so the saved version must not replace what is being tried out.
    return {
      ...mail,
      ...rest,
      action: { label: button, url: c.env.ACCOUNTS_URL },
      wording: undefined,
    };
  };

  app.post("/api/admin/templates/:id/preview", async (c) => {
    // Changes nothing, so it does not count towards the limit on changes.
    const g = await guard(c, false, NEED);
    if ("error" in g) return g.error;
    const id = c.req.param("id");
    if (!isWordingId(id)) return c.json({ error: "NOT_FOUND" }, 404);
    const mail = example(c, id, draft(await body(c)), g.user.email);
    return c.json({ subject: mail.subject, ...renderMail(mail) });
  });

  app.post("/api/admin/templates/:id/test", async (c) => {
    const g = await guard(c, true, NEED);
    if ("error" in g) return g.error;
    const id = c.req.param("id");
    if (!isWordingId(id)) return c.json({ error: "NOT_FOUND" }, 404);
    if (!emailEnabled(c.env)) {
      return c.json({ error: "EMAIL_DISABLED", message: "Email is not set up here." }, 400);
    }
    const words = draft(await body(c));
    const wrong = checkWording(id, words);
    if (wrong) return bad(c, wrong.field, wrong.message);
    const mail = example(c, id, words, g.user.email);
    await sendMail(c.env, { ...mail, subject: `[Test] ${mail.subject}` }, deps.fetch);
    await log(c, g.access, g.user, "email_wording.tested", id);
    return c.json({ ok: true, said: `Sent to ${g.user.email}.` });
  });

  app.post("/api/admin/templates/:id", async (c) => {
    const g = await guard(c, true, NEED);
    if ("error" in g) return g.error;
    const id = c.req.param("id");
    if (!isWordingId(id)) return c.json({ error: "NOT_FOUND" }, 404);
    const b = await body(c);
    const organisationId = text(b.organisationId, 100) || null;
    if (organisationId && !(await g.access.orgs.get(organisationId))) {
      return bad(c, "organisationId", "That organisation does not exist.");
    }
    const words = b.reset === true ? null : draft(b);
    const wrong = words && checkWording(id, words);
    if (wrong) return bad(c, wrong.field, wrong.message);
    await deps.sql(c.env).query(
      `INSERT INTO email_wording (id, wording, organisation_id, content, created_by)
       VALUES ($1, $2, $3, $4::jsonb, $5)`,
      [crypto.randomUUID(), id, organisationId, words ? JSON.stringify(words) : null, g.user.email],
    );
    await log(c, g.access, g.user, words ? "email_wording.saved" : "email_wording.reset", id, {
      organisationId,
      words,
    });
    return c.json({ ok: true });
  });

  // ---- Addresses we no longer write to
  app.get("/api/admin/suppressions", async (c) => {
    const g = await guard(c, false, "accounts.email_log.view");
    if ("error" in g) return g.error;
    const sql = deps.sql(c.env);
    const [rows, days, [totals]] = await Promise.all([
      sql.query(`SELECT * FROM email_suppression ORDER BY created_at DESC LIMIT 200`),
      sql.query(
        `SELECT to_char(d, 'YYYY-MM-DD') AS day, count(e.id)::int AS sent,
           count(e.id) FILTER (WHERE e.status IN ('bounced', 'failed'))::int AS bounced,
           count(e.id) FILTER (WHERE e.status = 'complained')::int AS complained
         FROM generate_series(date_trunc('day', now()) - interval '29 days', date_trunc('day', now()), '1 day') d
         LEFT JOIN email_log e ON e.sent_at >= d AND e.sent_at < d + interval '1 day' AND e.status <> 'suppressed'
         GROUP BY d ORDER BY d`,
      ),
      sql.query(
        `SELECT count(*)::int AS sent,
           count(*) FILTER (WHERE status IN ('delivered', 'opened', 'clicked'))::int AS delivered,
           count(*) FILTER (WHERE status IN ('bounced', 'failed'))::int AS bounced,
           count(*) FILTER (WHERE status = 'complained')::int AS complained
         FROM email_log WHERE sent_at > now() - interval '30 days' AND status <> 'suppressed'`,
      ),
    ]);
    return c.json({
      suppressions: rows.map((r) => ({
        email: r.email,
        reason: r.reason,
        note: r.note,
        createdBy: r.created_by,
        createdAt: new Date(r.created_at as string).toISOString(),
      })),
      days,
      totals: totals ?? { sent: 0, delivered: 0, bounced: 0, complained: 0 },
    });
  });

  app.post("/api/admin/suppressions", async (c) => {
    const g = await guard(c, true, "accounts.email_log.refresh");
    if ("error" in g) return g.error;
    const b = await body(c);
    const email = text(b.email, 254).toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))
      return bad(c, "email", "Enter an email address.");
    if (b.remove === true) {
      const [gone] = await deps
        .sql(c.env)
        .query(`DELETE FROM email_suppression WHERE email = $1 RETURNING reason`, [email]);
      if (!gone) return c.json({ error: "NOT_FOUND" }, 404);
      await log(c, g.access, g.user, "email.unblocked", email, { reason: gone.reason });
      return c.json({ ok: true });
    }
    await deps.sql(c.env).query(
      `INSERT INTO email_suppression (email, reason, note, created_by) VALUES ($1, 'manual', $2, $3)
       ON CONFLICT (email) DO NOTHING`,
      [email, text(b.note, 200) || null, g.user.email],
    );
    await log(c, g.access, g.user, "email.blocked", email, { note: text(b.note, 200) || null });
    return c.json({ ok: true });
  });
}
