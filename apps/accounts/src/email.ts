import type { AccessStore, EmailLogInput } from "./access";
import type { Env } from "./env";
import type { WordingId } from "./email-wording";
import { choicesLinks, OPTIONAL_EMAILS } from "./email-choices";
import { accents } from "./orgs/brand";
import { applyWording, wordedMail } from "./email-wording";

// Transactional email for accounts (invites, verification, password reset) through Resend.
// Only on when RESEND_API_KEY is set; without it the flows stay off and nothing changes.
// Every successful send is written to email_log when an AccessStore is provided.

export type EmailTemplate =
  | "invite"
  | "invite_reminder"
  | "invite_accepted_admin"
  | "welcome"
  | "verification"
  | "password_reset"
  | "access_request"
  | "invite_request"
  | "new_sign_in"
  | "security_alert"
  | "security_code"
  | "email_change"
  | "recovery"
  | "support"
  | "weekly_summary"
  | "product_update"
  | "other";

export interface Mail {
  to: string;
  subject: string;
  heading: string;
  body: string;
  action: { label: string; url: string };
  /** Something a person typed to go with it. Always shown as theirs, never as LifeSmart's words. */
  note?: { from: string; text: string };
  template?: EmailTemplate;
  /** Which wording it came from, so an edited version can take its place when it is sent. */
  wording?: { id: WordingId; vars: Record<string, string>; organisationId: string | null };
  /** Where to turn this kind of email off. Set as it is sent, for the kinds that can be. */
  stop?: { page: string; oneClick: string };
  /** Whose name, logo and colour it carries. LifeSmart's own when absent. */
  brand?: MailBrand;
}

export interface MailBrand {
  name: string;
  /** Full address: emails are read somewhere else. */
  logo: string | null;
  colour: string | null;
  replyTo: string | null;
}

/** Pre-rendered HTML + text (welcome email and other richer templates). */
export interface RenderedMail {
  to: string;
  subject: string;
  html: string;
  text: string;
  template: EmailTemplate;
}

export interface SendMailResult {
  id: string | null;
  from: string;
  template: EmailTemplate;
}

const DEFAULT_FROM = "LifeSmart <accounts@lifesmartfinance.com>";

export function emailEnabled(env: Env): boolean {
  return Boolean(env.RESEND_API_KEY?.trim());
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export function templateFromSubject(subject: string): EmailTemplate {
  const s = subject.toLowerCase();
  if (s.includes("welcome")) return "welcome";
  if (s.includes("reminder") && s.includes("invite")) return "invite_reminder";
  if (s.includes("accepted") && s.includes("invite")) return "invite_accepted_admin";
  if (s.includes("asked for access") || s.includes("access request")) return "access_request";
  if (s.includes("asked for a new invite") || s.includes("invite request")) return "invite_request";
  if (s.includes("invited") || s.includes("invite")) return "invite";
  if (s.includes("confirm")) return "verification";
  if (s.includes("reset")) return "password_reset";
  if (s.includes("new sign-in") || s.includes("wasn't me")) return "new_sign_in";
  return "other";
}

export function renderMail(mail: Mail): { html: string; text: string } {
  // LifeSmart brand (packages/tokens): cream page, ink text, green pill button. Inline styles
  // only, so it renders the same in Gmail, Outlook and Apple Mail.
  const { brand } = mail;
  const face = brand?.logo
    ? `<img src="${esc(brand.logo)}" alt="${esc(brand.name)}" height="48" style="display:block;height:48px;width:auto;max-width:220px;margin:0 0 18px">`
    : `<p style="margin:0 0 18px;font-family:Impact,'Arial Black',sans-serif;font-size:22px;letter-spacing:.5px;color:#06081a">${esc(brand?.name ?? "LifeSmart")}</p>`;
  const accent = brand?.colour
    ? accents(brand.colour).light
    : { accent: "#1fcb6a", text: "#06081a" };
  const { note } = mail;
  const quoted = note
    ? `<blockquote style="margin:20px 0 0;padding:2px 0 2px 16px;border-left:3px solid #ddd8d0"><p style="line-height:1.55;font-size:16px;margin:0">${esc(note.text).replace(/\n/g, "<br>")}</p><p style="color:#4f5368;font-size:13px;margin:6px 0 0">${esc(note.from)}</p></blockquote>`
    : "";
  const stop = mail.stop
    ? `<p style="color:#4f5368;font-size:13px;margin:10px 0 0"><a href="${esc(mail.stop.page)}" style="color:#14616e">Choose which emails you get</a></p>`
    : "";
  const html = `<!doctype html><html lang="en-GB"><body style="margin:0;background:#faf7f3;font-family:'Hanken Grotesk',system-ui,-apple-system,'Segoe UI',Arial,sans-serif;color:#06081a">
<div style="max-width:520px;margin:0 auto;padding:28px 16px">
${face}
<div style="background:#ffffff;border:1px solid #ddd8d0;border-radius:22px;padding:32px">
<h1 style="font-size:22px;line-height:1.25;margin:0 0 14px;color:#06081a">${esc(mail.heading)}</h1>
<p style="line-height:1.55;font-size:16px;margin:0">${esc(mail.body)}</p>${quoted}
<p style="margin:28px 0"><a href="${esc(mail.action.url)}" style="display:inline-block;background:${accent.accent};color:${accent.text};padding:14px 24px;border-radius:999px;text-decoration:none;font-weight:800;font-size:16px">${esc(mail.action.label)}</a></p>
<p style="color:#4f5368;font-size:13px;line-height:1.5;margin:0 0 10px">If the button doesn't work, paste this link into your browser:<br><span style="word-break:break-all">${esc(mail.action.url)}</span></p>
<p style="color:#4f5368;font-size:13px;margin:0">If you weren't expecting this email, you can ignore it.</p>${stop}
</div>
<p style="color:#4f5368;font-size:12px;text-align:center;margin:18px 0 0">${brand ? `Sent by LifeSmart for ${esc(brand.name)}` : "LifeSmart"} · <a href="https://lifesmartfinance.com" style="color:#14616e">lifesmartfinance.com</a></p>
</div></body></html>`;
  const text = `${mail.heading}\n\n${mail.body}\n\n${note ? `${note.from} says:\n${note.text}\n\n` : ""}${mail.action.label}: ${mail.action.url}\n\nIf you weren't expecting this email, you can ignore it.\n${mail.stop ? `\nChoose which emails you get: ${mail.stop.page}\n` : ""}`;
  return { html, text };
}

async function postResend(
  env: Env,
  payload: {
    to: string;
    subject: string;
    html: string;
    text: string;
    template: EmailTemplate;
    replyTo?: string | null;
    stop?: string;
  },
  fetchImpl: typeof fetch,
): Promise<SendMailResult> {
  const from = env.EMAIL_FROM?.trim() || DEFAULT_FROM;
  const res = await fetchImpl("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      authorization: `Bearer ${env.RESEND_API_KEY}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({
      from,
      to: [payload.to],
      subject: payload.subject,
      html: payload.html,
      text: payload.text,
      ...(payload.replyTo ? { reply_to: payload.replyTo } : {}),
      // Gmail, Outlook and Apple Mail show their own unsubscribe button for these.
      ...(payload.stop
        ? {
            headers: {
              "List-Unsubscribe": `<${payload.stop}>`,
              "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
            },
          }
        : {}),
    }),
  });
  if (!res.ok) throw new Error(`email send failed (${res.status})`);
  let id: string | null = null;
  try {
    const body = (await res.json()) as { id?: unknown };
    if (typeof body.id === "string" && body.id) id = body.id;
  } catch {
    id = null;
  }
  return { id, from, template: payload.template };
}

export async function sendMail(
  env: Env,
  mail: Mail,
  fetchImpl: typeof fetch,
): Promise<SendMailResult> {
  const { html, text } = renderMail(mail);
  const template = mail.template ?? templateFromSubject(mail.subject);
  const replyTo = mail.brand?.replyTo;
  return postResend(
    env,
    {
      to: mail.to,
      subject: mail.subject,
      html,
      text,
      template,
      replyTo,
      stop: mail.stop?.oneClick,
    },
    fetchImpl,
  );
}

export async function sendRenderedMail(
  env: Env,
  mail: RenderedMail,
  fetchImpl: typeof fetch,
): Promise<SendMailResult> {
  return postResend(
    env,
    {
      to: mail.to,
      subject: mail.subject,
      html: mail.html,
      text: mail.text,
      template: mail.template,
    },
    fetchImpl,
  );
}

async function logSend(
  access: AccessStore | undefined,
  mail: { to: string; subject: string },
  result: SendMailResult,
  meta?: Record<string, unknown> | null,
  status = "sent",
) {
  if (!access) return;
  const row: EmailLogInput = {
    toEmail: mail.to,
    fromEmail: result.from,
    subject: mail.subject,
    template: result.template,
    resendId: result.id,
    status,
    meta: meta ?? null,
  };
  try {
    await access.recordEmail(row);
  } catch {
    // Logging must not break sign-up, reset or invites.
  }
}

/** Writing to an address that bounces hurts delivery for everyone, so it stops here. */
async function held(
  env: Env,
  access: AccessStore | undefined,
  mail: { to: string; subject: string },
  template: EmailTemplate,
  meta?: Record<string, unknown> | null,
) {
  if (!(await access?.isSuppressed?.(mail.to).catch(() => false))) return false;
  const from = env.EMAIL_FROM?.trim() || DEFAULT_FROM;
  await logSend(access, mail, { id: null, from, template }, meta, "suppressed");
  return true;
}

async function withEdits(env: Env, unbranded: Mail, access?: AccessStore): Promise<Mail> {
  if (!unbranded.wording || !access?.emailWording) return unbranded;
  const { id, vars, organisationId } = unbranded.wording;
  const own = organisationId && (await access.orgBrand?.(organisationId).catch(() => null));
  const mail: Mail = own
    ? {
        ...unbranded,
        brand: { ...own, logo: own.logo && new URL(own.logo, env.ACCOUNTS_URL).href },
      }
    : unbranded;
  // Edited wording is a nicety. The email goes out either way.
  const edited = await access.emailWording(id, organisationId).catch(() => null);
  if (!edited) return mail;
  const { button, ...words } = applyWording(edited, vars);
  return { ...mail, ...words, action: { ...mail.action, label: button } };
}

/** Send, then record a row in email_log. A log failure never fails the send. */
export async function sendAndLogMail(
  env: Env,
  mail: Mail,
  fetchImpl: typeof fetch,
  access?: AccessStore,
  meta?: Record<string, unknown> | null,
): Promise<SendMailResult> {
  const template = mail.template ?? templateFromSubject(mail.subject);
  if (await held(env, access, mail, template, meta)) return { id: null, from: "", template };
  const choice = OPTIONAL_EMAILS[template];
  let stop: Mail["stop"];
  if (choice && access?.wantsEmail) {
    const inviteId = typeof meta?.inviteId === "string" ? meta.inviteId : null;
    const { wanted, who } = await access.wantsEmail(mail.to, choice, inviteId);
    if (!wanted) return { id: null, from: "", template };
    if (who) stop = await choicesLinks(env, who, choice);
  }
  const worded = { ...(await withEdits(env, mail, access)), stop };
  const result = await sendMail(env, worded, fetchImpl);
  await logSend(access, worded, result, meta);
  return result;
}

export async function sendAndLogRenderedMail(
  env: Env,
  mail: RenderedMail,
  fetchImpl: typeof fetch,
  access?: AccessStore,
  meta?: Record<string, unknown> | null,
): Promise<SendMailResult> {
  if (await held(env, access, mail, mail.template, meta)) {
    return { id: null, from: "", template: mail.template };
  }
  const result = await sendRenderedMail(env, mail, fetchImpl);
  await logSend(access, mail, result, meta);
  return result;
}

/** Notify an organisation admin that someone asked for an app. */
export function accessRequestMail(input: {
  to: string;
  requesterEmail: string;
  requesterName: string | null;
  appName: string;
  orgName: string | null;
  accountsUrl: string;
  /** Where the person reading it can answer. */
  path?: string;
  reason?: string;
}): Mail {
  const who = input.requesterName?.trim()
    ? `${input.requesterName.trim()} (${input.requesterEmail})`
    : input.requesterEmail;
  const org = input.orgName?.trim() ? ` in ${input.orgName.trim()}` : "";
  return wordedMail("access_request", {
    to: input.to,
    url: input.accountsUrl.replace(/\/$/, "") + (input.path ?? "/admin/requests"),
    vars: {
      who,
      app: input.appName,
      place: org,
      reason: input.reason ? ` They said: ${input.reason}` : "",
    },
  });
}

/** Notify an inviter or admin that someone needs a fresh invitation. */
export function inviteRequestMail(input: {
  to: string;
  requesterEmail: string;
  accountsUrl: string;
}): Mail {
  return wordedMail("invite_request", {
    to: input.to,
    url: input.accountsUrl.replace(/\/$/, "") + "/admin/invites",
    vars: { email: input.requesterEmail },
  });
}

/** Rank so a later "sent" event cannot overwrite delivered/bounced. */
export const EMAIL_STATUS_RANK: Record<string, number> = {
  queued: 0,
  scheduled: 0,
  sent: 1,
  delivery_delayed: 2,
  delivered: 3,
  opened: 3,
  clicked: 3,
  bounced: 4,
  complained: 4,
  failed: 4,
  suppressed: 4,
};

export function shouldUpdateEmailStatus(current: string, next: string): boolean {
  const a = EMAIL_STATUS_RANK[current] ?? 0;
  const b = EMAIL_STATUS_RANK[next] ?? 0;
  return b > a || (b === a && current !== next && b >= 3);
}

export function statusFromResendEvent(event: string): string {
  return event.startsWith("email.") ? event.slice("email.".length) : event;
}

export interface ResendEmailStatus {
  id: string;
  lastEvent: string | null;
  messageId: string | null;
}

export async function fetchResendEmail(
  env: Env,
  resendId: string,
  fetchImpl: typeof fetch,
): Promise<ResendEmailStatus | null> {
  const key = env.RESEND_API_KEY?.trim();
  if (!key) return null;
  const res = await fetchImpl(`https://api.resend.com/emails/${encodeURIComponent(resendId)}`, {
    headers: { authorization: `Bearer ${key}` },
  });
  if (!res.ok) return null;
  const body = (await res.json()) as {
    id?: unknown;
    last_event?: unknown;
    lastEvent?: unknown;
  };
  const id = typeof body.id === "string" ? body.id : resendId;
  const last = body.last_event ?? body.lastEvent;
  return {
    id,
    lastEvent: typeof last === "string" ? last : null,
    messageId: null,
  };
}

function b64(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
}

function parseWhsec(secret: string): Uint8Array | null {
  const raw = secret.trim();
  const payload = raw.startsWith("whsec_") ? raw.slice("whsec_".length) : raw;
  try {
    const bin = atob(payload);
    return Uint8Array.from(bin, (c) => c.charCodeAt(0));
  } catch {
    return null;
  }
}

/** Svix-compatible verification of a Resend webhook (svix-* or webhook-* headers). */
export async function verifyResendWebhook(
  secret: string,
  headers: Headers,
  body: string,
  now = Date.now(),
): Promise<boolean> {
  const id = headers.get("svix-id") ?? headers.get("webhook-id") ?? "";
  const timestamp = headers.get("svix-timestamp") ?? headers.get("webhook-timestamp") ?? "";
  const signature = headers.get("svix-signature") ?? headers.get("webhook-signature") ?? "";
  if (!id || !timestamp || !signature) return false;
  const ts = Number(timestamp);
  if (!Number.isFinite(ts) || Math.abs(now / 1000 - ts) > 5 * 60) return false;
  const key = parseWhsec(secret);
  if (!key) return false;
  const signed = new TextEncoder().encode(`${id}.${timestamp}.${body}`);
  const keyBuf = new ArrayBuffer(key.byteLength);
  new Uint8Array(keyBuf).set(key);
  const cryptoKey = await crypto.subtle.importKey(
    "raw",
    keyBuf,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const expected = b64(new Uint8Array(await crypto.subtle.sign("HMAC", cryptoKey, signed)));
  return signature.split(" ").some((part) => {
    const value = part.includes(",")
      ? part.split(",").slice(1).join(",")
      : part.replace(/^v1[=,]/, "");
    return value === expected;
  });
}
