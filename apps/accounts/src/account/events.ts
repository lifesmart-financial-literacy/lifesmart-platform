import { m, t } from "../i18n";
import { wordedMail } from "../email-wording";
import type { AccessStore } from "../access";
import type { Sql } from "../db";
import { emailEnabled, sendAndLogMail } from "../email";
import type { Env } from "../env";
import { errorFields, log } from "../observability";
import { deviceLabelFromUa, formatLocation, locationFromHeaders } from "../sessions";
import type { IconName } from "../ui/icons";

/** What happened on someone's account, in words they would use. */
interface EventKind {
  title: string;
  icon: IconName;
  /** Counts towards the bell. Things people do all day do not. */
  notable?: boolean;
  /** Also emailed, unless they turned security alerts off. "always" ignores that choice. */
  email?: true | "always";
}

export const EVENT_KINDS = {
  sign_in: { title: m("Signed in"), icon: "laptop" },
  // The email for this one has its own "This wasn't me" link: see sessions.ts.
  sign_in_new_device: { title: m("Signed in on a new device"), icon: "laptop", notable: true },
  sign_in_far_away: {
    title: m("Signed in from two countries close together"),
    icon: "globe",
    notable: true,
    email: "always",
  },
  sign_in_attack: {
    title: m("Many wrong passwords tried"),
    icon: "alert",
    notable: true,
    email: true,
  },
  password_changed: { title: m("Password changed"), icon: "key", notable: true, email: true },
  password_reset: { title: m("Password reset by email"), icon: "key", notable: true, email: true },
  email_change_requested: { title: m("Email change started"), icon: "mail", notable: true },
  email_change_cancelled: { title: m("Email change cancelled"), icon: "mail", notable: true },
  email_changed: { title: m("Email address changed"), icon: "mail", notable: true },
  totp_on: { title: m("Authenticator app added"), icon: "shield", notable: true, email: true },
  totp_off: {
    title: m("Authenticator app removed"),
    icon: "shield",
    notable: true,
    email: "always",
  },
  backup_codes_new: {
    title: m("New backup codes made"),
    icon: "shield",
    notable: true,
    email: true,
  },
  backup_code_used: { title: m("Backup code used"), icon: "shield", notable: true, email: true },
  passkey_added: { title: m("Passkey added"), icon: "fingerprint", notable: true, email: true },
  passkey_removed: {
    title: m("Passkey removed"),
    icon: "fingerprint",
    notable: true,
    email: "always",
  },
  google_linked: { title: m("Google connected"), icon: "link", notable: true, email: true },
  microsoft_linked: { title: m("Microsoft connected"), icon: "link", notable: true, email: true },
  microsoft_unlinked: {
    title: m("Microsoft disconnected"),
    icon: "link",
    notable: true,
    email: true,
  },
  google_unlinked: { title: m("Google disconnected"), icon: "link", notable: true, email: true },
  device_signed_out: { title: m("Signed a device out"), icon: "laptop" },
  others_signed_out: { title: m("Signed out every other device"), icon: "laptop" },
  trust_cleared: { title: m("Trusted devices forgotten"), icon: "laptop" },
  app_revoked: { title: m("App access removed"), icon: "apps" },
  recovery_email_set: {
    title: m("Recovery email changed"),
    icon: "mail",
    notable: true,
    email: "always",
  },
  recovery_requested: { title: m("Account recovery started"), icon: "alert", notable: true },
  recovery_cancelled: { title: m("Account recovery cancelled"), icon: "check", notable: true },
  recovery_finished: { title: m("Account recovered"), icon: "check", notable: true },
  support_view: { title: m("LifeSmart support viewed your account"), icon: "help", notable: true },
  deletion_asked: { title: m("Account deletion started"), icon: "alert", notable: true },
  deletion_stopped: {
    title: m("Account deletion stopped"),
    icon: "check",
    notable: true,
    email: "always",
  },
  data_exported: { title: m("Copy of your data downloaded"), icon: "download", notable: true },
} as const satisfies Record<string, EventKind>;

export type EventType = keyof typeof EVENT_KINDS;
const kindOf = (type: string): EventKind =>
  (EVENT_KINDS as Record<string, EventKind>)[type] ?? { title: type, icon: "info" };
const NOTABLE = Object.entries(EVENT_KINDS)
  .filter(([, kind]) => "notable" in kind)
  .map(([type]) => type);

export interface SecurityEvent {
  id: string;
  type: string;
  title: string;
  icon: IconName;
  notable: boolean;
  /** A device, an app or an address: the one detail worth showing. */
  what: string | null;
  device: string | null;
  location: string | null;
  sessionId: string | null;
  at: string;
}

export interface EventDeps {
  env: Env;
  sql: Sql;
  access: AccessStore;
  fetch: typeof fetch;
}

/** Records an event and sends the alert that goes with it. Never fails the action itself. */
export async function recordEvent(
  deps: EventDeps,
  user: { id: string; email: string },
  type: EventType,
  opts: { headers?: Headers | null; sessionId?: string | null; what?: string | null } = {},
): Promise<void> {
  const kind = kindOf(type);
  const device = opts.headers ? deviceLabelFromUa(opts.headers.get("user-agent")) : null;
  const geo = locationFromHeaders(opts.headers);
  const location = geo.city || geo.country ? formatLocation(geo.city, geo.country) : null;
  try {
    await deps.sql.query(
      `INSERT INTO security_event (id, user_id, type, detail, device, location, session_id)
       VALUES ($1, $2, $3, $4::jsonb, $5, $6, $7)`,
      [
        crypto.randomUUID(),
        user.id,
        type,
        JSON.stringify(opts.what ? { what: opts.what } : {}),
        device,
        location,
        opts.sessionId ?? null,
      ],
    );
    if (!kind.email || !emailEnabled(deps.env)) return;
    if (kind.email !== "always") {
      const profile = await deps.access.getStaffProfile(user.id);
      if (!profile.notifyEmailSecurity) return;
    }
    const from = [device, location].filter(Boolean).join(", ");
    await sendAndLogMail(
      deps.env,
      wordedMail("security_alert", {
        to: user.email,
        url: new URL("/security/activity", deps.env.ACCOUNTS_URL).toString(),
        vars: { what: kind.title, from: from ? ` from ${from}` : "" },
      }),
      deps.fetch,
      deps.access,
      { userId: user.id, event: type },
    );
  } catch (error) {
    log("error", "security_event_failed", { type, ...errorFields(error) });
  }
}

export async function listEvents(
  sql: Sql,
  userId: string,
  opts: { limit?: number; before?: string | null } = {},
): Promise<SecurityEvent[]> {
  const rows = await sql.query(
    `SELECT * FROM security_event
     WHERE user_id = $1 AND ($2::timestamptz IS NULL OR created_at < $2::timestamptz)
     ORDER BY created_at DESC, id DESC LIMIT $3`,
    [userId, opts.before ?? null, opts.limit ?? 30],
  );
  return rows.map((row) => {
    const kind = kindOf(String(row.type));
    return {
      id: String(row.id),
      type: String(row.type),
      title: t(kind.title),
      icon: kind.icon,
      notable: Boolean(kind.notable),
      what: ((row.detail as { what?: string } | null)?.what as string | undefined) ?? null,
      device: (row.device as string | null) ?? null,
      location: (row.location as string | null) ?? null,
      sessionId: (row.session_id as string | null) ?? null,
      at: new Date(row.created_at as string).toISOString(),
    };
  });
}

/** Notable things since they last opened the activity page. */
export async function unseenEvents(sql: Sql, userId: string): Promise<number> {
  const [row] = await sql.query(
    `SELECT count(*)::int AS n FROM security_event e
     LEFT JOIN user_setting s ON s.user_id = e.user_id
     WHERE e.user_id = $1 AND e.type = ANY($2::text[])
       AND e.created_at > COALESCE(s.activity_seen_at, 'epoch'::timestamptz)`,
    [userId, NOTABLE],
  );
  return Number(row?.n ?? 0);
}
