import type { Auth } from "../auth";
import { listConnectedApps } from "../connected-apps";
import type { Sql } from "../db";
import { EVENT_KINDS, listEvents } from "./events";
import { listPasskeys } from "./passkeys";
import { getUserSettings } from "./settings";

/** Rows with `null` and empty columns kept, ids of other people left out. */
type Rows = Record<string, unknown>[];

/**
 * Everything the accounts service holds about one person, for a subject access request. Secrets
 * (password hashes, tokens, keys) are left out: they are not information about the person, and a
 * downloaded copy would be a way into the account. src/governance/data-map.ts says where each
 * table goes in here, and a test holds the two together.
 */
export async function exportPerson(auth: Auth, sql: Sql, id: string) {
  const [user] = await sql.query(`SELECT * FROM "user" WHERE id = $1`, [id]);
  if (!user) return null;
  const email = String(user.email);
  const mine = (text: string, params: unknown[] = [id]): Promise<Rows> => sql.query(text, params);
  const one = async (text: string) => (await mine(text))[0] ?? null;
  const { deletesAt, ...display } = await getUserSettings(sql, id);
  const events = await listEvents(sql, id, { limit: 1000 });
  return {
    exportedAt: new Date().toISOString(),
    about:
      "A copy of what LifeSmart Accounts holds about you. Data inside each LifeSmart app is held by that app.",
    account: {
      id,
      name: user.name,
      email,
      emailConfirmed: Boolean(user.email_verified),
      createdAt: user.created_at,
      twoStepSignIn: Boolean(user.two_factor_enabled),
      hasPhoto: Boolean(user.image),
      jobTitle: user.job_title,
      employment: user.employee_type,
      teamOrOrganisation: user.organisation,
      timezone: user.timezone,
      productEmails: user.notify_email_product,
      securityEmails: user.notify_email_security,
      invitationEmails: user.notify_email_invites,
      weeklySummary: user.notify_email_weekly,
      turnedOff: Boolean(user.banned),
      reasonTurnedOff: user.ban_reason,
    },
    display,
    deletion: deletesAt ? { deletesAt } : null,
    firstSteps: await one(
      `SELECT profile_done, security_done, apps_done, dismissed_at FROM onboarding_progress
       WHERE user_id = $1`,
    ),
    leaving: await one(
      `SELECT leaves_at, offboarded_at, leave_reason FROM user_lifecycle WHERE user_id = $1`,
    ),
    organisations: await mine(
      `SELECT o.name, o.kind, m.role, m.created_at AS joined_at FROM organisation_member m
       JOIN organisation o ON o.id = m.organisation_id WHERE m.user_id = $1 ORDER BY o.name`,
    ),
    workingIn: await one(
      `SELECT o.name FROM user_org_context c JOIN organisation o ON o.id = c.active_organisation_id
       WHERE c.user_id = $1`,
    ),
    groups: await mine(
      `SELECT g.name, g.kind, m.manager AS looks_after_it FROM organisation_group_member m
       JOIN organisation_group g ON g.id = m.group_id WHERE m.user_id = $1 ORDER BY g.name`,
    ),
    tools: await mine(
      `SELECT o.name AS organisation, a.tool_id AS tool FROM organisation_tool_access a
       JOIN organisation o ON o.id = a.organisation_id WHERE a.user_id = $1 ORDER BY 1, 2`,
    ),
    directory: await mine(
      `SELECT o.name AS organisation, p.name, p.email, p.user_name, p.active, p.created_at,
              p.closed_at
       FROM directory_person p JOIN organisation o ON o.id = p.organisation_id
       WHERE p.user_id = $1 OR lower(p.email) = lower($2)`,
      [id, email],
    ),
    roles: await mine(
      `SELECT r.name FROM user_role u JOIN role r ON r.id = u.role_id WHERE u.user_id = $1`,
    ),
    exceptions: await mine(
      `SELECT permission, effect, reason, created_at FROM permission_override WHERE user_id = $1`,
    ),
    accessRequests: await mine(
      `SELECT app_name, reason, status, reply, created_at, decided_at FROM access_request
       WHERE user_id = $1 ORDER BY created_at DESC`,
    ),
    organisationRequests: await mine(
      `SELECT o.name AS organisation, r.kind, r.tool_id AS tool, r.seats, r.note, r.status, r.reply,
              r.created_at
       FROM organisation_request r JOIN organisation o ON o.id = r.organisation_id
       WHERE lower(r.created_by) = lower($1) ORDER BY r.created_at DESC`,
      [email],
    ),
    signInMethods: await mine(
      `SELECT provider_id AS method, created_at FROM account WHERE user_id = $1`,
    ),
    passkeys: await listPasskeys(auth, sql, id),
    twoStepAskedAt: await one(`SELECT started_at FROM mfa_grace WHERE user_id = $1`),
    recoveryContact: await one(
      `SELECT email, verified_at, created_at FROM recovery_contact WHERE user_id = $1`,
    ),
    recoveryRequests: await mine(
      `SELECT status, created_at FROM recovery_request WHERE user_id = $1 ORDER BY created_at DESC`,
    ),
    connectedApps: await listConnectedApps(auth, id),
    homeAccount: await mine(
      `SELECT firebase_uid AS id, created_at FROM firebase_link WHERE user_id = $1`,
    ),
    devices: await mine(
      `SELECT created_at AS signed_in_at, updated_at AS last_active_at, user_agent AS browser,
              device_name, ip_address, city, country
       FROM session WHERE user_id = $1 ORDER BY created_at DESC`,
    ),
    signInAttempts: await mine(
      `SELECT at, ok, method, country, device FROM sign_in_attempt
       WHERE user_id = $1 OR lower(email) = lower($2) ORDER BY at DESC LIMIT 1000`,
      [id, email],
    ),
    securityActivity: events.map((e) => ({
      what: EVENT_KINDS[e.type as keyof typeof EVENT_KINDS]?.title ?? e.type,
      detail: e.what,
      device: e.device,
      location: e.location,
      at: e.at,
    })),
    invitations: await mine(
      `SELECT name, email, job_title, created_at, accepted_at, expires_at FROM invite
       WHERE accepted_user_id = $1 OR lower(email) = lower($2) ORDER BY created_at DESC`,
      [id, email],
    ),
    emailsSent: await mine(
      `SELECT subject, template, status, sent_at FROM email_log
       WHERE lower(to_email) = lower($1) ORDER BY sent_at DESC LIMIT 1000`,
      [email],
    ),
    emailChanges: await mine(
      `SELECT old_email, new_email, status, created_at FROM email_change
       WHERE user_id = $1 ORDER BY created_at DESC`,
    ),
    supportRequests: await mine(
      `SELECT topic, message, status, created_at FROM support_request
       WHERE user_id = $1 OR lower(email) = lower($2) ORDER BY created_at DESC`,
      [id, email],
    ),
    policies: await mine(
      `SELECT v.policy, v.version, a.accepted_at FROM policy_acceptance a
       JOIN policy_version v ON v.id = a.policy_version_id WHERE a.user_id = $1`,
    ),
    analyticsChoices: await mine(
      `SELECT allowed, created_at FROM analytics_choice WHERE user_id = $1 ORDER BY created_at DESC`,
    ),
    savedSearches: await mine(
      `SELECT page, name, query, created_at FROM saved_view WHERE user_id = $1`,
    ),
    actionsYouTook: await mine(
      `SELECT action, created_at FROM audit_log WHERE actor_id = $1
       ORDER BY created_at DESC LIMIT 1000`,
    ),
  };
}
