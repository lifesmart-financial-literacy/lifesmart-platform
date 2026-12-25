/**
 * Global staff profile helpers: public JSON, OIDC claim packing, auth resolution.
 * Staff accounts only (accounts.lifesmartfinance.com users). Pupils and guests
 * live in other apps and are out of scope.
 *
 * Admin edits of other people are gated by accounts.users.staff (access-levels
 * catalogue; Owners match via wildcard * through hasKey).
 */

import type { Auth } from "./auth";
import type { AccessStore } from "./access";
import type { Env } from "./env";
import {
  mergeStaffProfile,
  parseEmployeeType,
  parseJobTitle,
  parseNotifyFlag,
  parseOrganisation,
  parseThemePreference,
  parseTimezone,
  toLifeSmartProfileClaim,
  type LifeSmartProfileClaim,
  type StaffProfile,
  type ThemePreference,
} from "./staff";

export const LIFESMART_PROFILE_CLAIM = "lifesmart_profile";

export type ProfileUser = {
  id: string;
  email: string;
  name: string;
  image?: string | null;
  role?: string | null;
  banned?: boolean | null;
};

export type PublicProfile = LifeSmartProfileClaim & {
  id: string;
  email: string;
  email_verified?: boolean;
};

export function publicProfile(
  user: ProfileUser & { emailVerified?: boolean },
  profile: StaffProfile,
): PublicProfile {
  const claim = toLifeSmartProfileClaim({
    name: user.name,
    email: user.email,
    image: user.image,
    profile,
  });
  return {
    id: user.id,
    email: user.email,
    ...(user.emailVerified !== undefined ? { email_verified: user.emailVerified } : {}),
    ...claim,
  };
}

export type ProfilePatch = Partial<{
  name: string;
  image: string | null;
  jobTitle: string | null;
  employeeType: StaffProfile["employeeType"];
  organisation: string | null;
  timezone: string | null;
  themePreference: ThemePreference;
  notifyEmailProduct: boolean;
  notifyEmailSecurity: boolean;
  notifyEmailInvites: boolean;
  notifyEmailWeekly: boolean;
}>;

export type ProfileParseError = { error: string; field?: string };

const IMAGE_MAX = 500 * 1024;

/**
 * A photo address we are willing to store. Data URLs must be complete: a cut-off
 * base64 string is how the profile form used to corrupt an uploaded picture.
 * Returns null to clear the photo, undefined when the value must be rejected.
 */
export function profileImageValue(raw: string): string | null | undefined {
  const v = raw.trim();
  if (!v) return null;
  if (v.length > IMAGE_MAX) return undefined;
  if (v.startsWith("https://") || v.startsWith("http://")) {
    try {
      const url = new URL(v);
      if (url.protocol !== "https:" && url.protocol !== "http:") return undefined;
      return v;
    } catch {
      return undefined;
    }
  }
  if (/^data:image\/svg\+xml;utf8,/i.test(v)) {
    return /%3c%2fsvg/i.test(v) || v.includes("</svg>") ? v : undefined;
  }
  const data = /^data:image\/(?:png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(v);
  if (!data) return undefined;
  const payload = (data[1] ?? "").replace(/\s/g, "");
  // A real photo is far longer than this. The old form cut the address at 254
  // characters, which still looked like base64 and then failed to draw.
  if (payload.length < 1024 || payload.length % 4 === 1) return undefined;
  return v;
}

/** Parse a JSON body into a profile patch. Returns an error object when invalid. */
export function parseProfilePatch(body: Record<string, unknown>): ProfilePatch | ProfileParseError {
  const patch: ProfilePatch = {};

  if ("name" in body || "display_name" in body || "displayName" in body) {
    const raw = body.name ?? body.display_name ?? body.displayName;
    if (typeof raw !== "string" || !raw.trim()) return { error: "INVALID_NAME", field: "name" };
    patch.name = raw.trim().slice(0, 120);
  }

  if ("image" in body || "picture" in body || "avatarUrl" in body || "avatar_url" in body) {
    const raw = body.image ?? body.picture ?? body.avatarUrl ?? body.avatar_url;
    if (raw == null || raw === "") {
      patch.image = null;
    } else if (typeof raw !== "string") {
      return { error: "INVALID_IMAGE", field: "image" };
    } else {
      const image = profileImageValue(raw);
      if (image === undefined) return { error: "INVALID_IMAGE", field: "image" };
      patch.image = image;
    }
  }

  if ("jobTitle" in body || "job_title" in body) {
    const jobTitle = parseJobTitle(body.jobTitle ?? body.job_title);
    if (jobTitle === undefined) return { error: "INVALID_JOB_TITLE", field: "jobTitle" };
    patch.jobTitle = jobTitle;
  }

  if ("employeeType" in body || "employee_type" in body || "type" in body) {
    const employeeType = parseEmployeeType(body.employeeType ?? body.employee_type ?? body.type);
    if (employeeType === undefined)
      return { error: "INVALID_EMPLOYEE_TYPE", field: "employeeType" };
    patch.employeeType = employeeType;
  }

  if ("organisation" in body || "organization" in body || "school" in body) {
    const organisation = parseOrganisation(body.organisation ?? body.organization ?? body.school);
    if (organisation === undefined) return { error: "INVALID_ORGANISATION", field: "organisation" };
    patch.organisation = organisation;
  }

  if ("timezone" in body || "zoneinfo" in body) {
    const timezone = parseTimezone(body.timezone ?? body.zoneinfo);
    if (timezone === undefined) return { error: "INVALID_TIMEZONE", field: "timezone" };
    patch.timezone = timezone;
  }

  if ("themePreference" in body || "theme" in body || "theme_preference" in body) {
    const themePreference = parseThemePreference(
      body.themePreference ?? body.theme ?? body.theme_preference,
    );
    if (themePreference === undefined) return { error: "INVALID_THEME", field: "themePreference" };
    patch.themePreference = themePreference;
  }

  const notify = (body.notify_email ?? body.notifyEmail) as Record<string, unknown> | undefined;
  if (
    "notifyEmailProduct" in body ||
    "notify_email_product" in body ||
    notify?.product !== undefined
  ) {
    const v = parseNotifyFlag(
      body.notifyEmailProduct ?? body.notify_email_product ?? notify?.product,
      true,
    );
    if (v === undefined) return { error: "INVALID_NOTIFY", field: "notifyEmailProduct" };
    patch.notifyEmailProduct = v;
  }
  if (
    "notifyEmailSecurity" in body ||
    "notify_email_security" in body ||
    notify?.security !== undefined
  ) {
    const v = parseNotifyFlag(
      body.notifyEmailSecurity ?? body.notify_email_security ?? notify?.security,
      true,
    );
    if (v === undefined) return { error: "INVALID_NOTIFY", field: "notifyEmailSecurity" };
    patch.notifyEmailSecurity = v;
  }
  for (const field of ["notifyEmailInvites", "notifyEmailWeekly"] as const) {
    if (!(field in body)) continue;
    const v = parseNotifyFlag(body[field], true);
    if (v === undefined) return { error: "INVALID_NOTIFY", field };
    patch[field] = v;
  }

  return patch;
}

/** Members of an outside organisation do not have work details: their organisation decides those. */
export function withoutWorkFields(patch: ProfilePatch): ProfilePatch {
  const { jobTitle: _job, employeeType: _type, organisation: _org, ...rest } = patch;
  return rest;
}

export function applyProfilePatch(current: StaffProfile, patch: ProfilePatch): StaffProfile {
  return mergeStaffProfile(current, {
    jobTitle: patch.jobTitle,
    employeeType: patch.employeeType,
    organisation: patch.organisation,
    timezone: patch.timezone,
    themePreference: patch.themePreference,
    notifyEmailProduct: patch.notifyEmailProduct,
    notifyEmailSecurity: patch.notifyEmailSecurity,
    notifyEmailInvites: patch.notifyEmailInvites,
    notifyEmailWeekly: patch.notifyEmailWeekly,
  });
}

/**
 * Session cookie first; otherwise OIDC access token via Better Auth userinfo
 * (auth.handler, so tests and Workers do not need an outbound hop).
 */
export async function resolveProfileUser(
  auth: Auth,
  env: Env,
  headers: Headers,
): Promise<ProfileUser | null> {
  const session = await auth.api.getSession({ headers, query: { disableCookieCache: true } });
  if (session?.user) {
    const u = session.user as ProfileUser & { emailVerified?: boolean };
    return {
      id: u.id,
      email: u.email,
      name: u.name,
      image: u.image ?? null,
      role: u.role ?? null,
      banned: u.banned ?? null,
    };
  }

  const authz = headers.get("authorization") ?? "";
  const m = /^Bearer\s+(\S+)$/i.exec(authz);
  if (!m) return null;

  const res = await auth.handler(
    new Request(new URL("/api/auth/oauth2/userinfo", env.ACCOUNTS_URL), {
      method: "GET",
      headers: { authorization: `Bearer ${m[1]}`, accept: "application/json" },
    }),
  );
  if (!res.ok) return null;
  const body = (await res.json().catch(() => null)) as {
    sub?: string;
    email?: string;
    name?: string;
    picture?: string;
  } | null;
  if (!body?.sub) return null;
  return {
    id: body.sub,
    email: body.email ?? "",
    name: body.name ?? "",
    image: body.picture ?? null,
  };
}

/** Optional R2 avatar upload. Returns a public URL, or null when R2 is not configured. */
export async function storeAvatarInR2(
  env: Env,
  userId: string,
  bytes: ArrayBuffer,
  contentType: string,
): Promise<string | null> {
  const bucket = env.PROFILE_AVATARS;
  if (!bucket) return null;
  const safeType = contentType.startsWith("image/") ? contentType : "image/png";
  const ext =
    safeType.includes("jpeg") || safeType.includes("jpg")
      ? "jpg"
      : safeType.includes("webp")
        ? "webp"
        : safeType.includes("gif")
          ? "gif"
          : "png";
  const key = `avatars/${userId}/${Date.now()}.${ext}`;
  await bucket.put(key, bytes, {
    httpMetadata: { contentType: safeType, cacheControl: "public, max-age=31536000, immutable" },
  });
  const base = (env.PROFILE_AVATARS_PUBLIC_BASE || "").replace(/\/$/, "");
  if (base) return `${base}/${key}`;
  return null;
}

export async function loadPublicProfile(
  access: AccessStore,
  user: ProfileUser & { emailVerified?: boolean },
): Promise<PublicProfile> {
  const profile = await access.getStaffProfile(user.id);
  const pub = publicProfile(user, profile);
  const effective = await access.effectivePermissions(user.id, { email: user.email });
  if (effective.organisationName) pub.organisation = effective.organisationName;
  pub.principal = effective.principal;
  if (effective.principal === "external" && effective.org) {
    pub.org_id = effective.org.id;
    pub.org_role = effective.org.role;
    pub.entitlements = effective.entitlements;
  }
  return pub;
}

/**
 * Mark the onboarding checklist "Complete your profile" step done when the
 * person saved a display name (PR #59 / onboarding_progress.profile_done).
 */
export type PersistProfileResult =
  | { ok: true; user: ProfileUser & { emailVerified?: boolean } }
  | { ok: false; error: string; field?: string; status?: number };

/** Apply a parsed patch to staff profile columns and optional user.name / user.image. */
export async function persistProfilePatch(
  auth: Auth,
  access: AccessStore,
  userId: string,
  patch: ProfilePatch,
): Promise<PersistProfileResult> {
  const ctx = await auth.$context;
  const existing = await ctx.internalAdapter.findUserById(userId);
  if (!existing) return { ok: false, error: "NOT_FOUND", status: 404 };
  const before = await access.getStaffProfile(userId);
  const staff = applyProfilePatch(before, patch);
  await access.setStaffProfile(userId, staff);
  const userPatch: { name?: string; image?: string | null } = {};
  if (patch.name !== undefined) userPatch.name = patch.name;
  if (patch.image !== undefined) userPatch.image = patch.image;
  if (Object.keys(userPatch).length) await ctx.internalAdapter.updateUser(userId, userPatch);
  const updated = await ctx.internalAdapter.findUserById(userId);
  if (!updated) return { ok: false, error: "NOT_FOUND", status: 404 };
  return {
    ok: true,
    user: {
      id: updated.id,
      email: updated.email,
      name: updated.name,
      image: updated.image ?? null,
      role: (updated as { role?: string | null }).role ?? null,
      banned: (updated as { banned?: boolean | null }).banned ?? null,
      emailVerified: (updated as { emailVerified?: boolean }).emailVerified,
    },
  };
}

export async function markOnboardingProfileDone(
  access: AccessStore,
  userId: string,
  opts: { name?: string | null; image?: string | null },
): Promise<void> {
  const nameOk = Boolean((opts.name || "").trim());
  if (!nameOk) return;
  try {
    await access.setOnboardingProgress(userId, { profileDone: true });
  } catch {
    // Onboarding tables may be missing mid-deploy; never fail the profile save.
  }
}
