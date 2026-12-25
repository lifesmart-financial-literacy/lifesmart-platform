import { t } from "../i18n";
import {
  type AccessStore,
  hashInviteToken,
  inviteStatus,
  newInviteToken,
  normalizeEmail,
} from "../access";
import type { Auth } from "../auth";
import type { Sql } from "../db";
import type { Env } from "../env";
import { type Refusal, inviteToOrg, resendToOrg } from "../orgs/people";

/** A link several people can use to ask for their own invitation. */
export interface InviteLink {
  id: string;
  label: string;
  organisationId: string;
  organisation: string;
  maxUses: number;
  uses: number;
  expiresAt: string;
  status: "active" | "used" | "expired" | "revoked";
  by: string | null;
}

const STATUS = `CASE WHEN l.revoked_at IS NOT NULL THEN 'revoked'
  WHEN l.expires_at <= now() THEN 'expired'
  WHEN l.uses >= l.max_uses THEN 'used' ELSE 'active' END`;

const toLink = (r: Record<string, unknown>): InviteLink => ({
  id: String(r.id),
  label: String(r.label),
  organisationId: String(r.organisation_id),
  organisation: String(r.organisation),
  maxUses: Number(r.max_uses),
  uses: Number(r.uses),
  expiresAt: new Date(r.expires_at as string).toISOString(),
  status: r.status as InviteLink["status"],
  by: (r.by as string) ?? null,
});

export async function listLinks(sql: Sql): Promise<InviteLink[]> {
  const rows = await sql.query(
    `SELECT l.*, o.name AS organisation, u.name AS by, ${STATUS} AS status
     FROM invite_link l JOIN organisation o ON o.id = l.organisation_id
     LEFT JOIN "user" u ON u.id = l.created_by
     ORDER BY (${STATUS} = 'active') DESC, l.created_at DESC LIMIT 100`,
  );
  return rows.map(toLink);
}

export const linkUrl = (env: Env, token: string) =>
  new URL(`/invite/link?token=${encodeURIComponent(token)}`, env.ACCOUNTS_URL).toString();

/** The token is only ever in the answer to this. The database holds its hash. */
export async function createLink(
  sql: Sql,
  input: { label: string; organisationId: string; maxUses: number; days: number; by: string },
) {
  const id = crypto.randomUUID();
  const token = newInviteToken();
  await sql.query(
    `INSERT INTO invite_link (id, token_hash, label, organisation_id, max_uses, expires_at, created_by)
     VALUES ($1, $2, $3, $4, $5, now() + make_interval(days => $6), $7)`,
    [
      id,
      await hashInviteToken(token),
      input.label,
      input.organisationId,
      input.maxUses,
      input.days,
      input.by,
    ],
  );
  return { id, token };
}

export async function revokeLink(sql: Sql, id: string) {
  const [row] = await sql.query(
    `UPDATE invite_link SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL
     RETURNING label, organisation_id`,
    [id],
  );
  return row ? { label: String(row.label), organisationId: String(row.organisation_id) } : null;
}

/** A link that works now, with who it invites people for. Null for every other reason. */
export async function openLink(sql: Sql, token: string) {
  if (!token || token.length > 200) return null;
  const [row] = await sql.query(
    `SELECT l.*, o.name AS organisation, u.name AS by, u.email AS by_email, ${STATUS} AS status
     FROM invite_link l JOIN organisation o ON o.id = l.organisation_id
     JOIN "user" u ON u.id = l.created_by
     WHERE l.token_hash = $1 AND o.status = 'active' AND NOT coalesce(u.banned, false)
       AND ${STATUS} = 'active'`,
    [await hashInviteToken(token)],
  );
  if (!row) return null;
  return {
    ...toLink(row),
    creator: {
      id: String(row.created_by),
      email: String(row.by_email),
      name: row.by as string | null,
    },
  };
}

/**
 * Sends one person their own invitation. What it answers never depends on whether the address has
 * an account, because anyone holding the link could then test addresses.
 */
export async function useLink(
  deps: { env: Env; sql: Sql; access: AccessStore; auth: Auth; fetch: typeof fetch },
  token: string,
  person: { email: string; name: string | null },
  ip: string | null,
): Promise<{ ok: true } | Refusal> {
  const { sql, access } = deps;
  const link = await openLink(sql, token);
  const gone: Refusal = {
    status: 404,
    error: "LINK_INVALID",
    message: t("This link has run out or been used up. Ask for a new one."),
  };
  if (!link) return gone;
  const email = normalizeEmail(person.email);
  const org = { id: link.organisationId, name: link.organisation };

  const waiting = await access.findPendingInviteByEmail(email);
  if (waiting && inviteStatus(waiting) === "pending") {
    // Asking twice sends it again and does not use another place. An invitation to somewhere
    // else is left alone: a stranger with this link must not be able to replace it.
    if (waiting.organisationId === org.id) await resendToOrg(deps, link.creator, org, waiting);
    return { ok: true };
  }

  // Claimed first, so two people cannot both take the last place.
  const [claimed] = await sql.query(
    `UPDATE invite_link SET uses = uses + 1
     WHERE id = $1 AND uses < max_uses AND revoked_at IS NULL AND expires_at > now()
     RETURNING id`,
    [link.id],
  );
  if (!claimed) return gone;
  const giveBack = () =>
    sql.query(`UPDATE invite_link SET uses = uses - 1 WHERE id = $1 AND uses > 0`, [link.id]);
  let out: Awaited<ReturnType<typeof inviteToOrg>>;
  try {
    out = await inviteToOrg(
      deps,
      link.creator,
      org,
      { email, name: person.name, role: "member", linkId: link.id },
      ip,
    );
  } catch (error) {
    await giveBack();
    throw error;
  }
  if ("error" in out) {
    // The invitation exists, so asking again sends it and the place stays taken.
    if (out.error === "EMAIL_FAILED") return out;
    await giveBack();
    return { ok: true };
  }
  await access.audit({
    actorId: null,
    actorEmail: email,
    action: "invite.link.used",
    target: link.label,
    detail: { linkId: link.id, organisationId: org.id, inviteId: out.invite.id },
    ip,
  });
  return { ok: true };
}
