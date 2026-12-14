/**
 * Tiny, dependency-free client for the LifeSmart global staff profile.
 *
 * Prefer OIDC userinfo (Buzzer, networth, dashboard / analytics) when you already
 * hold an access token. On *.lifesmartfinance.com you can also call
 * GET /api/profile/me with the shared session cookie.
 *
 * Staff accounts only. Pupils and guests are out of scope.
 */

export const ACCOUNTS_URLS = {
  production: "https://accounts.lifesmartfinance.com",
  staging: "https://staging-accounts.lifesmartfinance.com",
} as const;

export type AccountsEnvironment = keyof typeof ACCOUNTS_URLS;

export const LIFESMART_PROFILE_CLAIM = "lifesmart_profile";

export interface LifeSmartProfile {
  display_name: string;
  picture: string;
  job_title: string | null;
  employee_type: string | null;
  organisation: string | null;
  principal?: "employee" | "external";
  org_id?: string;
  org_role?: string | null;
  entitlements?: string[];
  timezone: string | null;
  theme: "system" | "light" | "dark" | string;
  notify_email?: {
    product: boolean;
    security: boolean;
  };
}

export interface ProfileChipOptions {
  /** CSS class prefix. Defaults to "ls-profile". */
  classPrefix?: string;
  /** Show job title under the name when present. Default true. */
  showTitle?: boolean;
  /** Link the chip (for example to accounts /profile). */
  href?: string;
}

export type ProfileSource =
  | { kind: "userinfo"; accessToken: string; userinfoUrl?: string }
  | { kind: "session"; accountsUrl?: string | AccountsEnvironment }
  | { kind: "claims"; claims: Record<string, unknown> };

export function resolveAccountsUrl(value: string | AccountsEnvironment | undefined): string {
  if (!value) return ACCOUNTS_URLS.production;
  if (value === "production" || value === "staging") return ACCOUNTS_URLS[value];
  return new URL(value).origin;
}

export function profileFromClaims(
  claims: Record<string, unknown> | null | undefined,
): LifeSmartProfile | null {
  if (!claims) return null;
  const nested = claims[LIFESMART_PROFILE_CLAIM];
  if (nested && typeof nested === "object") {
    const p = nested as Partial<LifeSmartProfile>;
    const name = String(p.display_name || claims.name || "").trim();
    if (!name) return null;
    return {
      display_name: name,
      picture: String(p.picture || claims.picture || ""),
      job_title: (p.job_title as string | null) ?? null,
      employee_type: (p.employee_type as string | null) ?? null,
      organisation: (p.organisation as string | null) ?? null,
      ...(p.principal === "employee" || p.principal === "external"
        ? { principal: p.principal }
        : {}),
      ...(typeof p.org_id === "string" ? { org_id: p.org_id } : {}),
      ...(p.org_role === null || typeof p.org_role === "string" ? { org_role: p.org_role } : {}),
      ...(Array.isArray(p.entitlements)
        ? { entitlements: p.entitlements.filter((k) => typeof k === "string") }
        : {}),
      timezone:
        (p.timezone as string | null) ??
        (typeof claims.zoneinfo === "string" ? claims.zoneinfo : null),
      theme: (p.theme as LifeSmartProfile["theme"]) || "system",
      notify_email: p.notify_email,
    };
  }
  const name = String(claims.name || "").trim();
  if (!name) return null;
  return {
    display_name: name,
    picture: String(claims.picture || ""),
    job_title: typeof claims.job_title === "string" ? claims.job_title : null,
    employee_type: typeof claims.employee_type === "string" ? claims.employee_type : null,
    organisation: null,
    timezone: typeof claims.zoneinfo === "string" ? claims.zoneinfo : null,
    theme: "system",
  };
}

export async function fetchProfile(
  source: ProfileSource,
  fetchImpl: typeof fetch = (...args) => globalThis.fetch(...args),
): Promise<LifeSmartProfile | null> {
  if (source.kind === "claims") return profileFromClaims(source.claims);

  if (source.kind === "session") {
    const base = resolveAccountsUrl(source.accountsUrl);
    const res = await fetchImpl(`${base}/api/profile/me`, {
      method: "GET",
      credentials: "include",
      headers: { accept: "application/json" },
      cache: "no-store",
    });
    if (res.status === 401) return null;
    if (!res.ok) throw new Error(`Profile fetch failed (${res.status})`);
    const body = (await res.json()) as { profile?: LifeSmartProfile };
    return body.profile ?? null;
  }

  const url = source.userinfoUrl || `${ACCOUNTS_URLS.production}/api/auth/oauth2/userinfo`;
  const res = await fetchImpl(url, {
    method: "GET",
    headers: {
      accept: "application/json",
      authorization: `Bearer ${source.accessToken}`,
    },
    cache: "no-store",
  });
  if (res.status === 401) return null;
  if (!res.ok) throw new Error(`Userinfo failed (${res.status})`);
  const claims = (await res.json()) as Record<string, unknown>;
  return profileFromClaims(claims);
}

export function initialsFromName(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return ((parts[0]?.[0] ?? "") + (parts[parts.length - 1]?.[0] ?? "")).toUpperCase();
  }
  return (parts[0] || "?").slice(0, 2).toUpperCase();
}

/** Build a DOM chip (avatar + name). Framework-free. */
export function renderProfileChip(
  profile: LifeSmartProfile,
  options: ProfileChipOptions = {},
): HTMLElement {
  const prefix = options.classPrefix || "ls-profile";
  const showTitle = options.showTitle !== false;
  const root = document.createElement(options.href ? "a" : "span");
  root.className = `${prefix}-chip`;
  if (options.href && root instanceof HTMLAnchorElement) {
    root.href = options.href;
  }

  const avatar = document.createElement("span");
  avatar.className = `${prefix}-avatar`;
  avatar.setAttribute("aria-hidden", "true");
  if (profile.picture) {
    const img = document.createElement("img");
    img.src = profile.picture;
    img.alt = "";
    img.width = 28;
    img.height = 28;
    avatar.appendChild(img);
  } else {
    avatar.textContent = initialsFromName(profile.display_name);
  }

  const text = document.createElement("span");
  text.className = `${prefix}-text`;
  const name = document.createElement("span");
  name.className = `${prefix}-name`;
  name.textContent = profile.display_name;
  text.appendChild(name);
  if (showTitle && profile.job_title) {
    const title = document.createElement("span");
    title.className = `${prefix}-title`;
    title.textContent = profile.job_title;
    text.appendChild(title);
  }

  root.appendChild(avatar);
  root.appendChild(text);
  return root;
}

/** Minimal CSS string apps can inject once. */
export const PROFILE_CHIP_CSS = `
.ls-profile-chip{display:inline-flex;align-items:center;gap:8px;min-height:40px;padding:4px 10px 4px 4px;border-radius:999px;text-decoration:none;color:inherit;font:600 13px/1.2 system-ui,sans-serif}
.ls-profile-avatar{width:28px;height:28px;border-radius:50%;overflow:hidden;display:inline-flex;align-items:center;justify-content:center;background:#14616e;color:#faf7f3;font-size:11px;font-weight:700;flex:0 0 28px}
.ls-profile-avatar img{width:100%;height:100%;object-fit:cover;display:block}
.ls-profile-text{display:flex;flex-direction:column;gap:1px;min-width:0}
.ls-profile-name{white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:12rem}
.ls-profile-title{font-weight:500;opacity:.7;font-size:11px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:12rem}
`;
