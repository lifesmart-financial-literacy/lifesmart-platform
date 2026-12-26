import { mcpCaller } from "./mcp/identity";
import { m, t } from "./i18n";
import { currentSecret } from "./secrets";
import { wordedMail } from "./email-wording";
import { errorFields, log } from "./observability";
import type { AccessStore } from "./access";
import type { Auth } from "./auth";
import { emailEnabled, sendAndLogMail } from "./email";
import type { Env } from "./env";
import { sessionIsOver, type Rules } from "./orgs/security";
import { clientIp } from "./rate-limit";
import { relativeTimeUk } from "./labels";

/** Browser sessions for people who are not staff admins. */
export const MEMBER_SESSION_EXPIRES_SEC = 60 * 60 * 24 * 30;
export const MEMBER_SESSION_IDLE_SEC = 60 * 60 * 24 * 14;
/** Staff admin sessions are shorter. */
export const ADMIN_SESSION_EXPIRES_SEC = 60 * 60 * 12;
export const ADMIN_SESSION_IDLE_SEC = 60 * 60 * 2;

export const NOT_ME_TTL_SEC = 60 * 60 * 24 * 7;

export type DeviceKind = "phone" | "tablet" | "laptop";

export interface GeoLocation {
  city: string | null;
  country: string | null;
}

export interface StoredSession {
  id: string;
  token?: string | null;
  userId?: string | null;
  expiresAt: Date | string;
  createdAt: Date | string;
  updatedAt: Date | string;
  ipAddress?: string | null;
  userAgent?: string | null;
  city?: string | null;
  country?: string | null;
  deviceName?: string | null;
}

export interface PublicSession {
  id: string;
  current: boolean;
  deviceKind: DeviceKind;
  /** The person's own name for it, or a description from the browser. */
  deviceLabel: string;
  named: boolean;
  lastActiveAt: string;
  lastActiveLabel: string;
  location: string;
  createdAt: string;
  expiresAt: string;
  ipAddress?: string;
}

export type SessionStore = {
  findMany: (opts: {
    model: string;
    where: { field: string; value: string }[];
  }) => Promise<StoredSession[]>;
  update: (opts: {
    model: string;
    where: { field: string; value: string }[];
    update: Record<string, unknown>;
  }) => Promise<unknown>;
};

export type SessionAdapter = SessionStore & {
  /** Deletes the session and tells the apps it signed in to. */
  endSession: (token: string) => Promise<unknown>;
};

function asDate(value: Date | string | null | undefined): Date | null {
  if (!value) return null;
  const d = value instanceof Date ? value : new Date(value);
  return Number.isNaN(d.getTime()) ? null : d;
}

function b64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromB64url(text: string): string {
  const pad = text.replace(/-/g, "+").replace(/_/g, "/");
  const padded = pad + "=".repeat((4 - (pad.length % 4)) % 4);
  return atob(padded);
}

function timingEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let x = 0;
  for (let i = 0; i < a.length; i++) x |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return x === 0;
}

async function hmacSha256(secret: string, data: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret) as BufferSource,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const sig = await crypto.subtle.sign("HMAC", key, new TextEncoder().encode(data) as BufferSource);
  return b64url(new Uint8Array(sig));
}

export function deviceKindFromUa(ua: string | null | undefined): DeviceKind {
  const s = ua || "";
  if (/iPad|Android(?!.*Mobile)|Tablet/i.test(s)) return "tablet";
  if (/iPhone|Android|Mobile|webOS|BlackBerry/i.test(s)) return "phone";
  return "laptop";
}

export function deviceLabelFromUa(ua: string | null | undefined): string {
  const s = ua || "";
  const browser = /Edg\//.test(s)
    ? "Edge"
    : /Chrome\//.test(s)
      ? "Chrome"
      : /Firefox\//.test(s)
        ? "Firefox"
        : /Safari\//.test(s)
          ? "Safari"
          : "Browser";
  const os = /iPhone|iPad/.test(s)
    ? "iOS"
    : /Android/.test(s)
      ? "Android"
      : /Windows/.test(s)
        ? "Windows"
        : /Mac OS X/.test(s)
          ? "macOS"
          : /Linux/.test(s)
            ? "Linux"
            : "";
  return browser + (os ? " on " + os : "");
}

/** A label from deviceLabelFromUa in the reader's language. It is stored and compared in English. */
export function deviceWords(label: string): string {
  const [name = label, os] = label.split(" on ");
  const browser = name === "Browser" ? t("Browser") : name;
  return os ? t`${browser} on ${os}` : browser;
}

export function locationFromHeaders(headers?: Headers | null): GeoLocation {
  if (!headers) return { city: null, country: null };
  const city = (headers.get("cf-ipcity") || "").trim() || null;
  let country = (headers.get("cf-ipcountry") || "").trim() || null;
  if (country === "XX" || country === "T1") country = null;
  return { city, country };
}

export function locationFromRequest(request?: Request | null): GeoLocation {
  if (!request) return { city: null, country: null };
  const cf = (request as Request & { cf?: { city?: string; country?: string } }).cf;
  const fromCf: GeoLocation = {
    city: (cf?.city || "").trim() || null,
    country: (cf?.country || "").trim() || null,
  };
  if (fromCf.country === "XX" || fromCf.country === "T1") fromCf.country = null;
  if (fromCf.city || fromCf.country) return fromCf;
  return locationFromHeaders(request.headers);
}

export function countryDisplayName(code: string | null | undefined): string | null {
  const raw = (code || "").trim().toUpperCase();
  if (!raw || raw.length !== 2) return code?.trim() || null;
  try {
    const name = new Intl.DisplayNames(["en-GB"], { type: "region" }).of(raw);
    return name || raw;
  } catch {
    return raw;
  }
}

export function formatLocation(
  city: string | null | undefined,
  country: string | null | undefined,
): string {
  const place = (city || "").trim();
  const nation = countryDisplayName(country);
  if (place && nation) return `${place}, ${nation}`;
  if (place) return place;
  if (nation) return nation;
  return "Unknown location";
}

export function sessionFingerprint(input: {
  userAgent?: string | null;
  city?: string | null;
  country?: string | null;
}): string {
  return [
    deviceLabelFromUa(input.userAgent),
    (input.city || "").trim().toLowerCase(),
    (input.country || "").trim().toUpperCase(),
  ].join("|");
}

/** True for staff who can open Accounts admin: they get the shorter session. */
export function usesAdminSessionPolicy(input: { permissions?: readonly string[] }): boolean {
  const perms = input.permissions ?? [];
  if (perms.includes("*")) return true;
  return perms.some((key) => key.startsWith("accounts."));
}

export function sessionPolicy(admin: boolean): {
  expiresSec: number;
  idleSec: number;
  expiresLabel: string;
  idleLabel: string;
} {
  if (admin) {
    return {
      expiresSec: ADMIN_SESSION_EXPIRES_SEC,
      idleSec: ADMIN_SESSION_IDLE_SEC,
      expiresLabel: m("12 hours"),
      idleLabel: m("2 hours"),
    };
  }
  return {
    expiresSec: MEMBER_SESSION_EXPIRES_SEC,
    idleSec: MEMBER_SESSION_IDLE_SEC,
    expiresLabel: m("30 days"),
    idleLabel: m("14 days"),
  };
}

export function sessionLifetimeCopy(admin: boolean): string {
  const p = sessionPolicy(admin);
  return t`You stay signed in for up to ${t(p.expiresLabel)}, or until you have not used it for ${t(p.idleLabel)}.`;
}

export function isSessionIdle(row: StoredSession, idleSec: number, now = new Date()): boolean {
  const updated = asDate(row.updatedAt) ?? asDate(row.createdAt);
  if (!updated) return false;
  return now.getTime() - updated.getTime() > idleSec * 1000;
}

export function toPublicSession(
  row: StoredSession,
  opts: { currentId?: string; includeIp?: boolean; now?: Date } = {},
): PublicSession {
  const last = asDate(row.updatedAt) ?? asDate(row.createdAt) ?? new Date(0);
  const created = asDate(row.createdAt) ?? last;
  const expires = asDate(row.expiresAt) ?? created;
  const out: PublicSession = {
    id: row.id,
    current: row.id === opts.currentId,
    deviceKind: deviceKindFromUa(row.userAgent),
    deviceLabel: row.deviceName || deviceLabelFromUa(row.userAgent),
    named: Boolean(row.deviceName),
    lastActiveAt: last.toISOString(),
    lastActiveLabel: relativeTimeUk(last.toISOString(), opts.now),
    location: formatLocation(row.city ?? null, row.country ?? null),
    createdAt: created.toISOString(),
    expiresAt: expires.toISOString(),
  };
  if (opts.includeIp && row.ipAddress) out.ipAddress = row.ipAddress;
  return out;
}

export async function listUserSessions(
  adapter: SessionStore,
  userId: string,
): Promise<StoredSession[]> {
  return adapter
    .findMany({ model: "session", where: [{ field: "userId", value: userId }] })
    .catch(() => [] as StoredSession[]);
}

export async function deleteSessionById(
  adapter: SessionAdapter,
  sessionId: string,
): Promise<boolean> {
  try {
    const [row] = await adapter.findMany({
      model: "session",
      where: [{ field: "id", value: sessionId }],
    });
    if (row?.token) await adapter.endSession(row.token);
    return true;
  } catch {
    return false;
  }
}

/**
 * Whether the session asking is one of the live ones. A change made through the MCP server has no
 * session: its token was checked, with the account behind it, when the request arrived.
 */
export const stillOpen = (live: StoredSession[], sessionId: string, headers: Headers): boolean =>
  Boolean(mcpCaller(headers)) || live.some((row) => row.id === sessionId);

/** Ends sessions that have been idle too long or outlived an organisation's rules. */
export async function openSessions(
  adapter: SessionAdapter,
  user: { id: string; role?: string | null },
  effective: { permissions: string[]; permissionsClaim: string[]; rules?: Rules },
  current?: { id: string; headers: Headers },
  /** When the caller read them alongside something else. */
  rows?: StoredSession[],
): Promise<{ live: StoredSession[]; adminPolicy: boolean }> {
  const adminPolicy = usesAdminSessionPolicy({
    permissions: effective.permissionsClaim ?? effective.permissions,
  });
  const { rules } = effective;
  const idleSec = Math.min(
    sessionPolicy(adminPolicy).idleSec,
    (rules?.idleMinutes ?? Infinity) * 60,
  );
  const live: StoredSession[] = [];
  for (const row of rows ?? (await listUserSessions(adapter, user.id))) {
    const ip = current?.id === row.id ? clientIp(current.headers) : undefined;
    const over =
      isSessionIdle(row, idleSec) ||
      Boolean(rules && sessionIsOver(rules, { createdAt: row.createdAt, ip }));
    if (over) await deleteSessionById(adapter, row.id);
    else live.push(row);
  }
  return { live, adminPolicy };
}

export async function signNotMeToken(
  secret: string,
  userId: string,
  sessionId: string,
  now = Date.now(),
): Promise<string> {
  const exp = Math.floor(now / 1000) + NOT_ME_TTL_SEC;
  const payload = `${userId}:${sessionId}:${exp}`;
  const sig = await hmacSha256(secret, payload);
  return `${b64url(new TextEncoder().encode(payload))}.${sig}`;
}

export async function verifyNotMeToken(
  secret: string,
  token: string,
  now = Date.now(),
): Promise<{ userId: string; sessionId: string } | null> {
  const parts = token.split(".");
  if (parts.length !== 2) return null;
  const [raw, sig] = parts;
  if (!raw || !sig) return null;
  let payload = "";
  try {
    payload = fromB64url(raw);
  } catch {
    return null;
  }
  const expected = await hmacSha256(secret, payload);
  if (!timingEqual(expected, sig)) return null;
  const bits = payload.split(":");
  if (bits.length !== 3) return null;
  const [userId, sessionId, expRaw] = bits;
  const exp = Number(expRaw);
  if (!userId || !sessionId || !Number.isFinite(exp) || exp < Math.floor(now / 1000)) return null;
  return { userId, sessionId };
}

export function newSignInMail(input: {
  to: string;
  deviceLabel: string;
  location: string;
  notMeUrl: string;
}) {
  return wordedMail("new_sign_in", {
    to: input.to,
    url: input.notMeUrl,
    vars: { device: input.deviceLabel, location: input.location },
  });
}

export async function finishNewSession(opts: {
  env: Env;
  access: AccessStore;
  fetchImpl: typeof fetch;
  adapter: SessionStore;
  session: StoredSession & { userId: string };
  user: { id: string; email: string; name?: string | null; role?: string | null };
  permissions?: readonly string[];
  path: string;
  request?: Request | null;
  headers?: Headers | null;
}): Promise<{ emailed: boolean; adminPolicy: boolean; newDevice: boolean }> {
  const geo = (() => {
    const fromReq = locationFromRequest(opts.request ?? null);
    if (fromReq.city || fromReq.country) return fromReq;
    return locationFromHeaders(opts.headers ?? opts.request?.headers ?? null);
  })();
  const adminPolicy = usesAdminSessionPolicy({
    permissions: opts.permissions,
  });
  const policy = sessionPolicy(adminPolicy);
  const expiresAt = new Date(Date.now() + policy.expiresSec * 1000);
  try {
    await opts.adapter.update({
      model: "session",
      where: [{ field: "id", value: opts.session.id }],
      update: {
        city: geo.city,
        country: geo.country,
        expiresAt,
      },
    });
  } catch (error) {
    log("error", "session_geo_update_failed", { ...errorFields(error) });
  }

  let emailed = false;
  let newDevice = false;
  if (!opts.path.includes("sign-up")) {
    const others = (await listUserSessions(opts.adapter, opts.user.id)).filter(
      (row) => row.id !== opts.session.id,
    );
    const mine = sessionFingerprint({
      userAgent: opts.session.userAgent,
      city: geo.city,
      country: geo.country,
    });
    const seen = others.some(
      (row) =>
        sessionFingerprint({
          userAgent: row.userAgent,
          city: row.city,
          country: row.country,
        }) === mine,
    );
    newDevice = !seen;
  }
  if (newDevice && emailEnabled(opts.env)) {
    try {
      const profile = await opts.access.getStaffProfile(opts.user.id);
      if (profile.notifyEmailSecurity) {
        const device = deviceLabelFromUa(opts.session.userAgent);
        const token = await signNotMeToken(currentSecret(opts.env), opts.user.id, opts.session.id);
        const notMeUrl = `${opts.env.ACCOUNTS_URL.replace(/\/$/, "")}/security/not-me?token=${encodeURIComponent(token)}`;
        await sendAndLogMail(
          opts.env,
          newSignInMail({
            to: opts.user.email,
            deviceLabel: device,
            location: formatLocation(geo.city, geo.country),
            notMeUrl,
          }),
          opts.fetchImpl,
          opts.access,
          { userId: opts.user.id, sessionId: opts.session.id },
        );
        emailed = true;
      }
    } catch (error) {
      log("error", "new_device_email_failed", { ...errorFields(error) });
    }
  }
  return { emailed, adminPolicy, newDevice };
}

export async function sessionAdapter(auth: Auth): Promise<SessionAdapter> {
  const ctx = await auth.$context;
  const adapter = ctx.adapter as SessionStore;
  return {
    findMany: (opts) => adapter.findMany(opts),
    update: (opts) => adapter.update(opts),
    endSession: (token) => auth.api.endSession({ body: { token } }),
  };
}

/** Ends every session someone has, here and in the apps they signed in to. */
export async function endUserSessions(auth: Auth, userId: string): Promise<void> {
  await auth.api.endUserSessions({ body: { userId } });
}
