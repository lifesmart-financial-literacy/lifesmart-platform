import { constantTimeEqual, makeSignature } from "better-auth/crypto";
import type { Sql } from "./db";
import type { EmailTemplate } from "./email";
import type { Env } from "./env";
import { m } from "./i18n";
import { currentSecret, olderSecrets } from "./secrets";

/** Emails somebody can turn off. Everything else is about their security or something they did. */
export const EMAIL_CHOICES = {
  invites: {
    column: "notify_email_invites",
    field: "notifyEmailInvites",
    label: m("Invitations and reminders"),
    hint: m("Reminders about an invitation, and when someone you invited joins."),
  },
  weekly: {
    column: "notify_email_weekly",
    field: "notifyEmailWeekly",
    label: m("Weekly summary"),
    hint: m("On Mondays, for people who run an organisation: who joined and what is waiting."),
  },
  product: {
    column: "notify_email_product",
    field: "notifyEmailProduct",
    label: m("Product updates and tips"),
    hint: m("Now and then, never more than monthly."),
  },
} as const;
export type EmailChoice = keyof typeof EMAIL_CHOICES;
export const CHOICES = Object.keys(EMAIL_CHOICES) as EmailChoice[];
export const isChoice = (v: unknown): v is EmailChoice =>
  typeof v === "string" && Object.hasOwn(EMAIL_CHOICES, v);

/** The one place that says which emails can be turned off. */
export const OPTIONAL_EMAILS: Partial<Record<EmailTemplate, EmailChoice>> = {
  invite_reminder: "invites",
  invite_accepted_admin: "invites",
  weekly_summary: "weekly",
  product_update: "product",
};

/** `who` is "u.<user id>", or "i.<invitation id>" for somebody without an account. */
export interface Wanted {
  wanted: boolean;
  who: string | null;
}

export async function wantsEmail(
  sql: Sql,
  email: string,
  choice: EmailChoice,
  inviteId?: string | null,
): Promise<Wanted> {
  const { column } = EMAIL_CHOICES[choice];
  const [user] = await sql.query(
    `SELECT id, ${column} AS wanted FROM "user" WHERE lower(email) = lower($1)`,
    [email.trim()],
  );
  if (user) return { wanted: Boolean(user.wanted), who: `u.${String(user.id)}` };
  if (choice !== "invites" || !inviteId) return { wanted: true, who: null };
  const [invite] = await sql.query(`SELECT no_reminders FROM invite WHERE id = $1`, [inviteId]);
  return invite
    ? { wanted: !invite.no_reminders, who: `i.${inviteId}` }
    : { wanted: true, who: null };
}

/** Signed, so the link holds no address and nobody can make one for somebody else. */
const signed = (who: string, secret: string) => makeSignature(`email-choices:${who}`, secret);

export async function choicesLinks(env: Env, who: string, choice: EmailChoice) {
  const token = `${who}.${await signed(who, currentSecret(env))}`;
  const link = (path: string) => {
    const url = new URL(path, env.ACCOUNTS_URL);
    url.searchParams.set("token", token);
    url.searchParams.set("stop", choice);
    return url.toString();
  };
  return { page: link("/emails"), oneClick: link("/api/emails/stop") };
}

/** Who a link is for. These links do not run out: an old email must still let somebody stop. */
export async function whoseChoices(env: Env, token: string): Promise<string | null> {
  const at = token.lastIndexOf(".");
  const who = token.slice(0, at);
  if (at < 3 || !/^[ui]\../.test(who)) return null;
  for (const secret of [currentSecret(env), ...olderSecrets(env)]) {
    if (constantTimeEqual(await signed(who, secret), token.slice(at + 1))) return who;
  }
  return null;
}

/** What they chose, or null when the account or invitation has gone. */
export async function readChoices(
  sql: Sql,
  who: string,
): Promise<Partial<Record<EmailChoice, boolean>> | null> {
  const id = who.slice(2);
  if (who.startsWith("i.")) {
    const [row] = await sql.query(`SELECT no_reminders FROM invite WHERE id = $1`, [id]);
    return row ? { invites: !row.no_reminders } : null;
  }
  const [row] = await sql.query(
    `SELECT notify_email_invites, notify_email_weekly, notify_email_product
     FROM "user" WHERE id = $1`,
    [id],
  );
  if (!row) return null;
  return Object.fromEntries(CHOICES.map((c) => [c, Boolean(row[EMAIL_CHOICES[c].column])]));
}

export async function saveChoices(
  sql: Sql,
  who: string,
  choices: Partial<Record<EmailChoice, boolean>>,
) {
  const id = who.slice(2);
  if (who.startsWith("i.")) {
    if (choices.invites === undefined) return;
    await sql.query(`UPDATE invite SET no_reminders = $2 WHERE id = $1`, [id, !choices.invites]);
    return;
  }
  await sql.query(
    `UPDATE "user" SET
       notify_email_invites = COALESCE($2, notify_email_invites),
       notify_email_weekly = COALESCE($3, notify_email_weekly),
       notify_email_product = COALESCE($4, notify_email_product),
       updated_at = now()
     WHERE id = $1`,
    [id, choices.invites ?? null, choices.weekly ?? null, choices.product ?? null],
  );
}
