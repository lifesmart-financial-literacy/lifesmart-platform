import { symmetricEncrypt } from "better-auth/crypto";
import type { Auth } from "../auth";
import type { Env } from "../env";
import type { Ctx } from "../routes/context";
import {
  connectionOf,
  readMetadata,
  readProvider,
  sealClientSecret,
  type ConnectionConfig,
} from "./connections";
import { type DirectorySource, reconcile, recordRun, SOURCES } from "./directory";
import type { Change, Guarded } from "./portal";
import { answerRun, readRosterForm, syncRoster } from "./rosters";
import { hashScimToken, newScimToken } from "./scim";

const TEST_MINUTES = 15;

/** Sends someone to an organisation's provider. The answer's cookies tie the two halves together. */
export async function beginSignIn(
  c: Ctx,
  auth: Auth,
  env: Env,
  ask: { connection: string; back: string; email?: string },
): Promise<string> {
  const { headers, response } = await auth.api.signInSSO({
    headers: c.req.raw.headers,
    returnHeaders: true,
    body: {
      providerId: ask.connection,
      callbackURL: ask.back,
      errorCallbackURL: new URL("/error", env.ACCOUNTS_URL).toString(),
      ...(ask.email ? { loginHint: ask.email } : {}),
    },
  });
  for (const cookie of headers.getSetCookie()) c.header("set-cookie", cookie, { append: true });
  return response.url;
}

export function registerDirectoryApi(
  change: Change,
  tools: {
    bad: (c: Ctx, field: string, message: string) => Response;
    jobs: (c: Ctx, g: Guarded) => Parameters<typeof syncRoster>[0];
  },
) {
  const { bad, jobs } = tools;
  const text = (value: unknown, max: number) =>
    (typeof value === "string" ? value.trim().slice(0, max) : "") || null;
  const none = (c: Ctx) =>
    c.json({ error: "NOT_FOUND", message: "Set this up first, then try again." }, 404);

  // ---- Single sign-on
  change(
    "connection",
    "owner",
    async (c, g, b) => {
      const orgId = g.portal.org.id;
      const kind = b.kind === "saml" ? "saml" : "oidc";
      const was = await connectionOf(g.sql, orgId);
      const same = was?.kind === kind;
      const read =
        kind === "oidc"
          ? await readProvider(String(b.issuer ?? ""))
          : readMetadata(c.env, String(b.metadata ?? "") || (same && was.config.metadata) || "");
      if ("message" in read) return bad(c, kind === "oidc" ? "issuer" : "metadata", read.message);
      const config: ConnectionConfig = {
        ...read.config,
        emailClaim: text(b.emailClaim, 200),
        nameClaim: text(b.nameClaim, 200),
      };
      let secret: string | null = null;
      if (kind === "oidc") {
        const clientId = text(b.clientId, 300);
        if (!clientId) return bad(c, "clientId", "Enter the client ID from your provider.");
        config.clientId = clientId;
        const typed = text(b.clientSecret, 1000);
        if (!typed && !same) return bad(c, "clientSecret", "Enter the client secret.");
        secret = typed ? await sealClientSecret(c.env, typed) : null;
      }
      // Pointing at another provider starts again: it has to be tried before anyone is sent there.
      const moved = !same || was.issuer !== read.issuer;
      await g.sql.query(
        `INSERT INTO organisation_connection (id, organisation_id, kind, issuer, config, secret, created_by)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6, $7)
         ON CONFLICT (organisation_id) DO UPDATE SET kind = $3, issuer = $4, config = $5::jsonb,
           secret = coalesce($6, CASE WHEN $8 THEN NULL ELSE organisation_connection.secret END),
           enabled = organisation_connection.enabled AND NOT $9, updated_at = now(),
           last_ok_at = CASE WHEN $9 THEN NULL ELSE organisation_connection.last_ok_at END,
           last_error = NULL, last_error_at = NULL`,
        [
          crypto.randomUUID().replace(/-/g, ""),
          orgId,
          kind,
          read.issuer,
          JSON.stringify(config),
          secret,
          g.actor.id,
          !same,
          moved,
        ],
      );
      if (moved) await stopRequiring(g);
      await g.audit("org.sso.saved", g.portal.org.name, { kind, issuer: read.issuer });
      return c.json({ ok: true });
    },
    true,
  );
  const stopRequiring = (g: Guarded) =>
    g.sql.query(
      `UPDATE organisation SET security = security || '{"sso": false}'::jsonb
       WHERE id = $1 AND security ->> 'sso' = 'true'`,
      [g.portal.org.id],
    );

  change("connection/try", "owner", async (c, g) => {
    const connection = await connectionOf(g.sql, g.portal.org.id);
    if (!connection) return none(c);
    if (!connection.domains.length) {
      const message = "Prove a domain first, so we know which addresses are yours.";
      return c.json({ error: "NO_DOMAIN", message }, 409);
    }
    await g.sql.query(
      `UPDATE organisation_connection SET test_until = now() + make_interval(mins => $2::int)
       WHERE id = $1`,
      [connection.id, TEST_MINUTES],
    );
    const next = await beginSignIn(c, g.auth, c.env, {
      connection: connection.id,
      back: new URL(`/org/${g.portal.org.slug}/sign-on?tried=1`, c.env.ACCOUNTS_URL).toString(),
      email: g.actor.email,
    });
    return c.json({ ok: true, next });
  });

  change(
    "connection/use",
    "owner",
    async (c, g, b) => {
      const connection = await connectionOf(g.sql, g.portal.org.id);
      if (!connection) return none(c);
      const enabled = b.use === "offer" || b.use === "require";
      const required = b.use === "require";
      if (enabled && !connection.lastOkAt) {
        return bad(c, "use", "Try it first. Once you have signed in with it, you can turn it on.");
      }
      if (enabled && !connection.domains.length) return bad(c, "use", "Prove a domain first.");
      await g.sql.transaction([
        {
          text: `UPDATE organisation_connection SET enabled = $2, updated_at = now() WHERE id = $1`,
          params: [connection.id, enabled],
        },
        {
          text: `UPDATE organisation SET security = security || jsonb_build_object('sso', $2::boolean)
                 WHERE id = $1`,
          params: [g.portal.org.id, required],
        },
      ]);
      await g.audit("org.sso.switched", g.portal.org.name, { use: enabled ? b.use : "off" });
      return c.json({ ok: true });
    },
    true,
  );
  change(
    "connection/remove",
    "owner",
    async (c, g) => {
      await stopRequiring(g);
      await g.sql.query(`DELETE FROM organisation_connection WHERE organisation_id = $1`, [
        g.portal.org.id,
      ]);
      await g.audit("org.sso.removed", g.portal.org.name);
      return c.json({ ok: true });
    },
    true,
  );

  // ---- Directory
  change(
    "directory",
    "owner",
    async (c, g, b) => {
      const orgId = g.portal.org.id;
      const source = String(b.source ?? "") as DirectorySource;
      if (!Object.hasOwn(SOURCES, source)) return bad(c, "source", "Choose where your list is.");
      const [was] = await g.sql.query(
        `SELECT source, secret FROM organisation_directory WHERE organisation_id = $1`,
        [orgId],
      );
      if (was && was.source !== source) {
        const message = "Disconnect the list you have now before connecting another.";
        return c.json({ error: "ONE_ONLY", message }, 409);
      }
      if (source === "scim") {
        const token = newScimToken();
        await g.sql.query(
          `INSERT INTO organisation_directory (organisation_id, source, automatic, token_hash, created_by)
           VALUES ($1, 'scim', true, $2, $3)
           ON CONFLICT (organisation_id) DO UPDATE SET token_hash = $2`,
          [orgId, await hashScimToken(token), g.actor.id],
        );
        await g.audit("org.directory.token", g.portal.org.name, { replaced: Boolean(was) });
        return c.json({ ok: true, secret: token });
      }
      const read = readRosterForm(source, b, Boolean(was?.secret));
      if ("field" in read) return bad(c, read.field, read.message);
      const secret = read.secret
        ? await symmetricEncrypt({ key: c.env.BETTER_AUTH_SECRET, data: read.secret })
        : null;
      // Anything about the list changing means the next one has to be looked at again.
      await g.sql.query(
        `INSERT INTO organisation_directory (organisation_id, source, config, secret, created_by)
         VALUES ($1, $2, $3::jsonb, $4, $5)
         ON CONFLICT (organisation_id) DO UPDATE SET config = $3::jsonb, automatic = false,
           secret = coalesce($4, organisation_directory.secret)`,
        [orgId, source, JSON.stringify(read.config), secret, g.actor.id],
      );
      await g.audit("org.directory.saved", g.portal.org.name, { source });
      const out = await syncRoster(jobs(c, g), orgId, { preview: true });
      return out.status === "failed"
        ? c.json({ error: "NOT_READ", message: out.message }, 409)
        : c.json({ ok: true, said: "Read. Look at the changes below before anything happens." });
    },
    true,
  );
  change("directory/read", "manage", async (c, g) => {
    const out = await syncRoster(jobs(c, g), g.portal.org.id, { preview: true });
    if (out.status !== "failed") return c.json({ ok: true });
    return c.json({ error: "NOT_READ", message: out.message }, 409);
  });
  change(
    "directory/runs/:run",
    "owner",
    async (c, g, b) => {
      const yes = b.yes === true;
      const out = await answerRun(jobs(c, g), g.portal.org.id, c.req.param("run")!, yes);
      if (!out) {
        const message = "That list has been replaced by a newer one. Look at the latest.";
        return c.json({ error: "NOT_FOUND", message }, 409);
      }
      await g.audit("org.directory.answered", g.portal.org.name, { applied: yes });
      const left = out.changes?.left ?? 0;
      return c.json({
        ok: true,
        said: !yes
          ? "Nothing was changed."
          : left
            ? `Started. ${left} more changes will follow over the next hours.`
            : "Done. We will check the list every day from now on.",
      });
    },
    true,
  );
  change(
    "directory/groups/:group",
    "owner",
    async (c, g, b) => {
      const orgId = g.portal.org.id;
      const role = b.role === "admin" ? "admin" : null;
      const groupId = text(b.groupId, 100);
      const [mine] = groupId
        ? await g.sql.query(
            `SELECT 1 FROM organisation_group WHERE id = $1 AND organisation_id = $2`,
            [groupId, orgId],
          )
        : [true];
      if (!mine) return bad(c, "groupId", "That group no longer exists.");
      const [row] = await g.sql.query(
        `UPDATE directory_group SET role = $3, group_id = $4, updated_at = now()
         WHERE id = $1 AND organisation_id = $2 RETURNING name`,
        [c.req.param("group"), orgId, role, groupId],
      );
      if (!row) return none(c);
      await g.audit("org.directory.group", String(row.name), { role, groupId });
      const changes = await reconcile(jobs(c, g), orgId);
      if (changes.toAdmin.length || changes.toMember.length) {
        await recordRun(g.sql, orgId, { status: "done", changes });
      }
      return c.json({ ok: true });
    },
    true,
  );
  change(
    "directory/remove",
    "owner",
    async (c, g) => {
      await g.sql.query(`DELETE FROM organisation_directory WHERE organisation_id = $1`, [
        g.portal.org.id,
      ]);
      await g.audit("org.directory.removed", g.portal.org.name);
      return c.json({ ok: true });
    },
    true,
  );
}
