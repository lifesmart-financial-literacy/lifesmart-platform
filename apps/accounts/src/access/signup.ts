import type { AccessStore, Invite, InviteStatus } from "./types";
import type { Env } from "../env";
import { wordedMail } from "../email-wording";

// Who may create a LifeSmart account, invitations, allowed domains and the admin audit log.
// Enforced inside Better Auth (databaseHooks.user.create.before in auth.ts), so every way of
// creating an account (email sign-up, first Google sign-in) goes through signupDecision().

export type SignupMode = "invite" | "open";

/** SIGNUP_MODE var. Anything other than "open" (including unset) means invite-only. */
export function signupMode(env: Env): SignupMode {
  return env.SIGNUP_MODE?.trim().toLowerCase() === "open" ? "open" : "invite";
}

export const INVITE_TTL_SECONDS = 7 * 24 * 60 * 60;

/** Header the invite page sends with POST /api/auth/sign-up/email. */
export const INVITE_HEADER = "x-lifesmart-invite";

export function inviteStatus(invite: Invite, now = Date.now()): InviteStatus {
  if (invite.acceptedAt) return "accepted";
  if (invite.revokedAt) return "revoked";
  if (invite.expiresAt.getTime() <= now) return "expired";
  return "pending";
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function emailDomain(email: string): string {
  return normalizeEmail(email).split("@").pop() ?? "";
}

const DOMAIN_RE = /^(?=.{3,253}$)([a-z0-9]([a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/;

export function normalizeDomain(domain: string): string | null {
  const d = domain.trim().toLowerCase().replace(/^@/, "");
  return DOMAIN_RE.test(d) ? d : null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function isEmail(email: string): boolean {
  return EMAIL_RE.test(email.trim()) && email.length <= 254;
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function newInviteToken(): string {
  return b64url(crypto.getRandomValues(new Uint8Array(32)));
}

export async function hashInviteToken(token: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return b64url(new Uint8Array(digest));
}

/** A pending invite for this link token, or null (unknown, used, revoked or expired). */
export async function inviteForToken(store: AccessStore, token: string): Promise<Invite | null> {
  if (!token || token.length > 200) return null;
  const invite = await store.findInviteByTokenHash(await hashInviteToken(token));
  return invite && inviteStatus(invite) === "pending" ? invite : null;
}

export type SignupDecision =
  | {
      ok: true;
      reason: "open" | "invite" | "domain" | "legacy" | "org-domain";
      emailVerified?: boolean;
    }
  | { ok: false; code: "INVITE_REQUIRED" | "INVITE_INVALID" | "EMAIL_NOT_PROVEN" };

/**
 * May a new account be created for `email`? `path` is the Better Auth route creating it.
 * - "/sign-in/email": a legacy Home (Firebase) user proved their password: always allowed.
 * - An invite link token (email sign-up) must match the email; it also proves the email.
 * - "/callback/*" (Google etc.; the provider verified the email): a pending invite for the email.
 * - Any route: the email's domain is allow-listed, or SIGNUP_MODE is "open".
 */
export async function signupDecision(
  store: AccessStore,
  env: Env,
  input: {
    email: string;
    path?: string;
    inviteToken?: string | null;
    /** False: the company they signed in with does not vouch for the address. */
    proven?: boolean;
  },
): Promise<SignupDecision> {
  const email = normalizeEmail(input.email);
  const path = input.path ?? "";
  if (path === "/sign-in/email") return { ok: true, reason: "legacy" };
  if (input.inviteToken) {
    const invite = await inviteForToken(store, input.inviteToken);
    if (invite && invite.email === email)
      return { ok: true, reason: "invite", emailVerified: true };
    if (signupMode(env) !== "open") return { ok: false, code: "INVITE_INVALID" };
  }
  const org = await store.orgs.findSignupDomain(emailDomain(email));
  if (org && org.status === "active" && org.signupPolicy === "domain") {
    return { ok: true, reason: "org-domain" };
  }
  if (signupMode(env) === "open") return { ok: true, reason: "open" };
  if (path.startsWith("/callback/") && (await store.findPendingInviteByEmail(email))) {
    // Otherwise anyone could take up an invitation by typing its address into their own account.
    if (input.proven === false) return { ok: false, code: "EMAIL_NOT_PROVEN" };
    return { ok: true, reason: "invite" };
  }
  // A domain attached to an organisation is not a staff allowlist, even if it
  // is still listed in allowed_domain.
  if (org) return { ok: false, code: "INVITE_REQUIRED" };
  if (await store.isDomainAllowed(emailDomain(email))) return { ok: true, reason: "domain" };
  return { ok: false, code: "INVITE_REQUIRED" };
}

/** The branded invitation email (also used by scripts/sso-admin.mjs). */
export function inviteMail(
  _env: Env,
  opts: {
    to: string;
    name: string | null;
    inviter: string;
    url: string;
    days?: number;
    organisation?: { id: string; name: string } | null;
    message?: string | null;
  },
) {
  const days = Math.max(1, Math.round(opts.days ?? INVITE_TTL_SECONDS / 86400));
  const mail = wordedMail("invite", {
    to: opts.to,
    url: opts.url,
    organisationId: opts.organisation?.id,
    vars: {
      place: opts.organisation?.name ?? "LifeSmart",
      greeting: opts.name ? `${opts.name}, you're` : "You're",
      inviter: opts.inviter,
      days: String(days),
    },
  });
  return opts.message ? { ...mail, note: { from: opts.inviter, text: opts.message } } : mail;
}

export function inviteUrl(env: Env, token: string): string {
  const url = new URL("/invite", env.ACCOUNTS_URL);
  url.searchParams.set("token", token);
  return url.toString();
}
