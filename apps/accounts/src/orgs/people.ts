import { t } from "../i18n";
import {
  type AccessStore,
  hashInviteToken,
  inviteMail,
  inviteUrl,
  newInviteToken,
} from "../access";
import type { Auth } from "../auth";
import type { Sql } from "../db";
import { emailEnabled, sendAndLogMail } from "../email";
import type { Env } from "../env";
import { resolveInviteTtlSeconds } from "../onboarding-flow";
import type { OrgRole } from "./core";

/** Addresses of an organisation's people in these roles, plus its billing contact when asked. */
export async function orgContacts(sql: Sql, orgId: string, roles: OrgRole[], billing = false) {
  const rows = await sql.query(
    `SELECT DISTINCT lower(u.email) AS email FROM organisation_member m
     JOIN "user" u ON u.id = m.user_id
     WHERE m.organisation_id = $1 AND m.role = ANY($2) AND NOT coalesce(u.banned, false)
     UNION
     SELECT lower(contacts -> 'billing' ->> 'email') FROM organisation
     WHERE id = $1 AND $3 AND contacts -> 'billing' ->> 'email' IS NOT NULL`,
    [orgId, roles, billing],
  );
  return rows.map((r) => String(r.email));
}

/** Who at LifeSmart looks after an organisation: its account manager, or every admin. */
export async function lifesmartContacts(sql: Sql, access: AccessStore, orgId: string) {
  const [row] = await sql.query(
    `SELECT u.email FROM organisation o JOIN "user" u ON u.id = o.account_manager_id
     WHERE o.id = $1 AND NOT coalesce(u.banned, false)`,
    [orgId],
  );
  return row ? [String(row.email)] : access.listAdminEmails();
}

export interface Actor {
  id: string;
  email: string;
  name?: string | null;
}
export type Refusal = { error: string; message: string; status: 400 | 404 | 409 | 502 };
type Invited = { invite: Awaited<ReturnType<AccessStore["createInvite"]>>; emailed: boolean };

/** Invites one person into an organisation. Staff and the organisation's own admins both use it. */
export async function inviteToOrg(
  deps: { env: Env; access: AccessStore; auth: Auth; fetch: typeof fetch },
  actor: Actor,
  org: { id: string; name: string },
  person: {
    email: string;
    name: string | null;
    role: OrgRole;
    message?: string | null;
    days?: number | null;
    /** The shared link they asked through, for the log. */
    linkId?: string;
    /** One of many sent together, so it does not count towards the limit on single changes. */
    bulk?: boolean;
  },
  ip: string | null = null,
): Promise<Invited | Refusal> {
  const { env, access, auth } = deps;
  const account = (await (await auth.$context).internalAdapter.findUserByEmail(person.email))?.user;
  if (account) {
    if ((await access.orgs.getPrincipal(account.id)) === "employee") {
      return {
        status: 409,
        error: "EMPLOYEE_ACCOUNT",
        message: t`${person.email} is a LifeSmart staff account, so it cannot join an organisation.`,
      };
    }
    if ((await access.orgs.listMembers(org.id)).some((m) => m.userId === account.id)) {
      return {
        status: 409,
        error: "ALREADY_MEMBER",
        message: t`${person.email} is already in the organisation.`,
      };
    }
    // Someone with an account is asked like anyone else. Nobody joins without agreeing to it.
  }
  await access.orgs.assertCapacity(org.id);
  const token = newInviteToken();
  const ttl = await resolveInviteTtlSeconds(access, person.days);
  const invite = await access.createInvite({
    email: person.email,
    name: person.name,
    invitedBy: actor.id,
    tokenHash: await hashInviteToken(token),
    expiresAt: new Date(Date.now() + ttl * 1000),
    organisationId: org.id,
    orgRole: person.role,
    principal: "external",
    message: person.message,
    validDays: person.days,
  });
  await access.audit({
    actorId: actor.id,
    actorEmail: actor.email,
    action: "org.invite.created",
    target: person.email,
    detail: {
      organisationId: org.id,
      inviteId: invite.id,
      role: person.role,
      ...(person.linkId ? { linkId: person.linkId } : {}),
      ...(person.bulk ? { bulk: true } : {}),
    },
    ip,
  });
  if (!emailEnabled(env)) return { invite, emailed: false };
  try {
    await sendOrgInvite(deps, actor, org, invite, token, ttl);
  } catch {
    return {
      status: 502,
      error: "EMAIL_FAILED",
      message: t("The invitation is saved, but the email didn't send. Try again."),
    };
  }
  return { invite, emailed: true };
}

/** Sends a waiting invitation again, with a new link. The old one stops working. */
export async function resendToOrg(
  deps: { env: Env; access: AccessStore; fetch: typeof fetch },
  actor: Actor,
  org: { id: string; name: string },
  invite: Invited["invite"],
) {
  const token = newInviteToken();
  const ttl = await resolveInviteTtlSeconds(deps.access, invite.validDays);
  const until = new Date(Date.now() + ttl * 1000);
  const fresh = await deps.access.refreshInvite(invite.id, await hashInviteToken(token), until);
  if (fresh) await sendOrgInvite(deps, actor, org, fresh, token, ttl);
}

export function sendOrgInvite(
  { env, access, fetch }: { env: Env; access: AccessStore; fetch: typeof globalThis.fetch },
  actor: Actor,
  organisation: { id: string; name: string },
  invite: { id: string; email: string; name: string | null; message?: string | null },
  token: string,
  ttl: number,
) {
  return sendAndLogMail(
    env,
    inviteMail(env, {
      to: invite.email,
      name: invite.name,
      inviter: actor.name || actor.email,
      url: inviteUrl(env, token),
      days: Math.round(ttl / 86400),
      organisation,
      message: invite.message,
    }),
    fetch,
    access,
    { inviteId: invite.id, organisationId: organisation.id, via: "admin" },
  );
}
