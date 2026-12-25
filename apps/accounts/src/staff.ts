/** Staff profile fields for LifeSmart accounts. Staff only (not pupils/guests). */

export const EMPLOYEE_TYPES = [
  "intern",
  "full-time",
  "part-time",
  "fractional",
  "contractor",
] as const;

export type EmployeeType = (typeof EMPLOYEE_TYPES)[number];

export const EMPLOYEE_TYPE_LABELS: Record<EmployeeType, string> = {
  intern: "Intern",
  "full-time": "Full-time",
  "part-time": "Part-time",
  fractional: "Fractional",
  contractor: "Contractor",
};

export const EMPLOYEE_TYPE_OPTIONS = EMPLOYEE_TYPES.map((value) => ({
  value,
  label: EMPLOYEE_TYPE_LABELS[value],
}));

export const THEME_PREFERENCES = ["system", "light", "dark"] as const;
export type ThemePreference = (typeof THEME_PREFERENCES)[number];

export interface StaffProfile {
  jobTitle: string | null;
  employeeType: EmployeeType | null;
  organisation: string | null;
  timezone: string | null;
  themePreference: ThemePreference;
  notifyEmailProduct: boolean;
  notifyEmailSecurity: boolean;
  notifyEmailInvites: boolean;
  notifyEmailWeekly: boolean;
}

export const EMPTY_STAFF_PROFILE: StaffProfile = {
  jobTitle: null,
  employeeType: null,
  organisation: null,
  timezone: null,
  themePreference: "system",
  notifyEmailProduct: true,
  notifyEmailSecurity: true,
  notifyEmailInvites: true,
  notifyEmailWeekly: false,
};

export function isEmployeeType(value: string): value is EmployeeType {
  return (EMPLOYEE_TYPES as readonly string[]).includes(value);
}

export function parseEmployeeType(value: unknown): EmployeeType | null | undefined {
  if (value == null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const v = value.trim().toLowerCase();
  return isEmployeeType(v) ? v : undefined;
}

export function parseJobTitle(value: unknown): string | null | undefined {
  if (value == null) return null;
  if (typeof value !== "string") return undefined;
  const v = value.trim().slice(0, 120);
  return v || null;
}

export function parseOrganisation(value: unknown): string | null | undefined {
  if (value == null) return null;
  if (typeof value !== "string") return undefined;
  const v = value.trim().slice(0, 160);
  return v || null;
}

export function parseTimezone(value: unknown): string | null | undefined {
  if (value == null || value === "") return null;
  if (typeof value !== "string") return undefined;
  const v = value.trim().slice(0, 80);
  if (!v) return null;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: v });
    return v;
  } catch {
    return undefined;
  }
}

/** Used when Intl.supportedValuesOf is missing (older runtimes). */
export const FALLBACK_TIMEZONES = [
  "UTC",
  "Europe/London",
  "Europe/Dublin",
  "Europe/Paris",
  "Europe/Berlin",
  "Europe/Madrid",
  "Europe/Rome",
  "Europe/Amsterdam",
  "Europe/Warsaw",
  "America/New_York",
  "America/Chicago",
  "America/Denver",
  "America/Los_Angeles",
  "America/Toronto",
  "America/Vancouver",
  "America/Sao_Paulo",
  "America/Mexico_City",
  "Australia/Sydney",
  "Australia/Melbourne",
  "Pacific/Auckland",
  "Asia/Dubai",
  "Asia/Kolkata",
  "Asia/Singapore",
  "Asia/Hong_Kong",
  "Asia/Tokyo",
  "Asia/Seoul",
  "Africa/Johannesburg",
  "Africa/Lagos",
  "Africa/Cairo",
  "Atlantic/Reykjavik",
] as const;

/** IANA zone names for the profile timezone picker. */
export function listTimeZones(): string[] {
  try {
    const supported = (
      Intl as unknown as { supportedValuesOf?: (key: string) => string[] }
    ).supportedValuesOf?.("timeZone");
    if (Array.isArray(supported) && supported.length > 0) return supported;
  } catch {
    // Older runtimes reject supportedValuesOf.
  }
  return [...FALLBACK_TIMEZONES];
}

export function parseThemePreference(value: unknown): ThemePreference | undefined {
  if (value == null || value === "") return "system";
  if (typeof value !== "string") return undefined;
  const v = value.trim().toLowerCase();
  return (THEME_PREFERENCES as readonly string[]).includes(v) ? (v as ThemePreference) : undefined;
}

export function parseNotifyFlag(value: unknown, fallback: boolean): boolean | undefined {
  if (value == null) return fallback;
  if (typeof value === "boolean") return value;
  if (value === "true" || value === "1" || value === "on") return true;
  if (value === "false" || value === "0" || value === "off") return false;
  return undefined;
}

export function staffSummary(profile: StaffProfile): string {
  const title = profile.jobTitle?.trim() || "";
  const type = profile.employeeType ? EMPLOYEE_TYPE_LABELS[profile.employeeType] : "";
  const org = profile.organisation?.trim() || "";
  return [title, type, org].filter(Boolean).join(" · ");
}

/** Two-letter initials for avatar fallbacks. */
export function initialsFromName(name: string | null | undefined, email?: string | null): string {
  const cleaned = (name || "").trim();
  if (cleaned) {
    const parts = cleaned.split(/\s+/).filter(Boolean);
    if (parts.length >= 2) {
      return ((parts[0]?.[0] ?? "") + (parts[parts.length - 1]?.[0] ?? "")).toUpperCase();
    }
    return cleaned.slice(0, 2).toUpperCase();
  }
  const local = (email || "").split("@")[0] || "?";
  return local.slice(0, 2).toUpperCase();
}

/** Tiny SVG data-URL avatar when no photo is set. */
export function initialsAvatarDataUrl(
  name: string | null | undefined,
  email?: string | null,
): string {
  const initials = initialsFromName(name, email).replace(/[<>&"']/g, "") || "?";
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="128" height="128" viewBox="0 0 128 128">` +
    `<rect width="128" height="128" rx="64" fill="#14616e"/>` +
    `<text x="64" y="64" dy=".35em" text-anchor="middle" fill="#faf7f3" ` +
    `font-family="Schibsted Grotesk,Hanken Grotesk,system-ui,sans-serif" font-size="48" font-weight="700">${initials}</text>` +
    `</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
}

export function pictureForUser(opts: {
  image: string | null | undefined;
  name: string | null | undefined;
  email?: string | null;
}): string {
  const image = (opts.image || "").trim();
  if (image) return image;
  return initialsAvatarDataUrl(opts.name, opts.email);
}

/** Public JSON shape for /api/profile/me and the lifesmart_profile claim. */
export interface LifeSmartProfileClaim {
  display_name: string;
  picture: string;
  job_title: string | null;
  employee_type: EmployeeType | null;
  organisation: string | null;
  timezone: string | null;
  theme: ThemePreference;
  notify_email: {
    product: boolean;
    security: boolean;
  };
  principal?: "employee" | "external";
  org_id?: string | null;
  org_role?: string | null;
  entitlements?: string[];
}

export function toLifeSmartProfileClaim(input: {
  name: string;
  email?: string | null;
  image?: string | null;
  profile: StaffProfile;
}): LifeSmartProfileClaim {
  const p = input.profile;
  return {
    display_name: input.name,
    picture: pictureForUser({ image: input.image, name: input.name, email: input.email }),
    job_title: p.jobTitle,
    employee_type: p.employeeType,
    organisation: p.organisation,
    timezone: p.timezone,
    theme: p.themePreference,
    notify_email: {
      product: p.notifyEmailProduct,
      security: p.notifyEmailSecurity,
    },
  };
}

export function mergeStaffProfile(
  current: StaffProfile,
  patch: Partial<StaffProfile>,
): StaffProfile {
  return {
    jobTitle: patch.jobTitle !== undefined ? patch.jobTitle : current.jobTitle,
    employeeType: patch.employeeType !== undefined ? patch.employeeType : current.employeeType,
    organisation: patch.organisation !== undefined ? patch.organisation : current.organisation,
    timezone: patch.timezone !== undefined ? patch.timezone : current.timezone,
    themePreference:
      patch.themePreference !== undefined ? patch.themePreference : current.themePreference,
    notifyEmailProduct:
      patch.notifyEmailProduct !== undefined
        ? patch.notifyEmailProduct
        : current.notifyEmailProduct,
    notifyEmailSecurity:
      patch.notifyEmailSecurity !== undefined
        ? patch.notifyEmailSecurity
        : current.notifyEmailSecurity,
    notifyEmailInvites: patch.notifyEmailInvites ?? current.notifyEmailInvites,
    notifyEmailWeekly: patch.notifyEmailWeekly ?? current.notifyEmailWeekly,
  };
}
