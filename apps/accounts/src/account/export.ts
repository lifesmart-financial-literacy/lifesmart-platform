import type { Auth } from "../auth";
import { listConnectedApps } from "../connected-apps";
import type { Sql } from "../db";
import type { Viewer } from "../viewer";
import { EVENT_KINDS, listEvents } from "./events";
import { listPasskeys } from "./passkeys";

/**
 * Everything the accounts service holds about one person, for a subject access request. Secrets
 * (password hashes, tokens, keys) are left out: they are not information about the person, and a
 * downloaded copy would be a way into the account.
 */
export async function exportAccount(auth: Auth, sql: Sql, viewer: Viewer) {
  const { id, email } = viewer;
  const rows = (text: string, params: unknown[] = [id]) => sql.query(text, params);
  const [accounts, passkeys, apps, events, emails, emailChanges, support, activity] =
    await Promise.all([
      rows(`SELECT provider_id AS method, created_at FROM account WHERE user_id = $1`),
      listPasskeys(auth, sql, id),
      listConnectedApps(auth, id),
      listEvents(sql, id, { limit: 1000 }),
      rows(
        `SELECT subject, template, status, sent_at FROM email_log
         WHERE lower(to_email) = lower($1) ORDER BY sent_at DESC LIMIT 1000`,
        [email],
      ),
      rows(
        `SELECT old_email, new_email, status, created_at FROM email_change
         WHERE user_id = $1 ORDER BY created_at DESC`,
      ),
      rows(
        `SELECT topic, message, status, created_at FROM support_request
         WHERE user_id = $1 ORDER BY created_at DESC`,
      ),
      rows(
        `SELECT action, created_at FROM audit_log WHERE actor_id = $1
         ORDER BY created_at DESC LIMIT 1000`,
      ),
    ]);
  return {
    exportedAt: new Date().toISOString(),
    about:
      "A copy of what LifeSmart Accounts holds about you. Data inside each LifeSmart app is held by that app.",
    account: {
      id,
      name: viewer.name,
      email,
      emailConfirmed: viewer.emailVerified,
      createdAt: viewer.createdAt,
      twoStepSignIn: viewer.twoFactorEnabled,
      hasPhoto: Boolean(viewer.image),
    },
    profile: viewer.profile,
    display: viewer.settings,
    organisations: viewer.orgs,
    roles: viewer.roleNames,
    signInMethods: accounts,
    passkeys,
    connectedApps: apps,
    devices: viewer.sessions.map((s) => ({
      signedInAt: s.createdAt,
      lastActiveAt: s.updatedAt,
      browser: s.userAgent,
      ipAddress: s.ipAddress,
      city: s.city,
      country: s.country,
    })),
    securityActivity: events.map((e) => ({
      what: EVENT_KINDS[e.type as keyof typeof EVENT_KINDS]?.title ?? e.type,
      detail: e.what,
      device: e.device,
      location: e.location,
      at: e.at,
    })),
    emailsSent: emails,
    emailChanges,
    supportRequests: support,
    actionsYouTook: activity,
  };
}
