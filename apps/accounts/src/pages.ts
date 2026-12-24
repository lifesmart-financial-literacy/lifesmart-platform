// Server-rendered pages for accounts.lifesmartfinance.com. No framework: plain HTML, one
// app script per page (CSP script-src 'self', plus Google/Cloudflare hosts when analytics
// ids are set), LifeSmart brand tokens inline (packages/tokens: Marketing-Site palette,
// type and radii), self-hosted brand fonts, light and dark mode, mobile first, labelled
// controls and live regions.

import { APP_VERSION_LABEL, APP_VERSION_TITLE } from "./app-version";
import { CSS } from "./ui-css";
import {
  EMPLOYEE_TYPES,
  EMPLOYEE_TYPE_LABELS,
  THEME_PREFERENCES,
  listTimeZones,
  pictureForUser,
} from "./staff";
import type { EmployeeType, ThemePreference } from "./staff";

export { ACCOUNT_JS as CLIENT_JS } from "./client";

export type Kind =
  | "sign-in"
  | "sign-up"
  | "sign-out"
  | "account"
  | "apps"
  | "security"
  | "privacy"
  | "consent"
  | "forgot-password"
  | "reset-password"
  | "invite"
  | "check-email"
  | "error"
  | "admin"
  | "profile"
  | "access";

import type { MfaStatus } from "./mfa";

export interface PageOptions {
  redirect: string;
  google: boolean;
  email?: string;
  name?: string;
  /** OIDC client id (never shown for registered clients). */
  client?: string;
  /** Letter or short mark for the consent app icon. */
  appIcon?: string | null;
  /** Password reset and verification emails are available. */
  mail?: boolean;
  /** Account page: whether the email is verified. */
  emailVerified?: boolean;
  /** Reset / invite page: token from the email link. */
  token?: string;
  error?: string;
  /** "Continue to <App>". */
  appName?: string | null;
  /** SIGNUP_MODE is invite-only. */
  inviteOnly?: boolean;
  privacyUrl?: string;
  termsUrl?: string;
  /** Strong sign-in policy for the signed-in person (banner on the account pages). */
  mfa?: MfaStatus;
  /** Account page. */
  isAdmin?: boolean;
  image?: string | null;
  jobTitle?: string;
  employeeType?: EmployeeType;
  organisation?: string | null;
  timezone?: string | null;
  themePreference?: ThemePreference;
  notifyEmailProduct?: boolean;
  notifyEmailSecurity?: boolean;
  roleNames?: string[];
  permissions?: string[];
  /** External accounts with more than one organisation. */
  organisations?: { id: string; name: string; role: string }[];
  activeOrganisationId?: string;
  /** Profile page: admin editing someone else. */
  profileUserId?: string;
  profileEditingOther?: boolean;
  /** Lock work fields for pupils or admin-assigned organisation. */
  jobTitleLocked?: boolean;
  organisationLocked?: boolean;
  workLockReason?: string;
  /** One-off banner on the account page (e.g. "Email confirmed"). */
  notice?: string;
  /** Security page: how long this account's sessions last. */
  sessionLifetime?: string;
  /** Error page. */
  errorTitle?: string;
  errorBody?: string;
  errorAction?: { label: string; href: string };
  errorSecondary?: { label: string; href: string };
  /** Expired-invite recovery: in-app form instead of a second Sign in button. */
  showInviteRequest?: boolean;
  /** Public origin for canonical and Open Graph URLs (ACCOUNTS_URL). */
  siteUrl?: string;
  /** Pathname for canonical (no query string). */
  path?: string;
  /** Consent-gated GA4 measurement ID (empty / unset = GA off). */
  ga4MeasurementId?: string;
  /** Optional Cloudflare Web Analytics beacon token. */
  cfBeaconToken?: string;
  /** Share ls_consent across subdomains, e.g. `.lifesmartfinance.com`. */
  consentCookieDomain?: string;
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const TITLES: Record<Kind, string> = {
  "sign-in": "Sign in",
  "sign-up": "Create your account",
  "sign-out": "Signing you out",
  account: "Your LifeSmart account",
  apps: "Your apps",
  security: "Security",
  privacy: "Privacy and data",
  consent: "Allow access to your LifeSmart account?",
  "forgot-password": "Reset your password",
  "reset-password": "Choose a new password",
  invite: "Set up your account",
  "check-email": "Check your email",
  error: "Something went wrong",
  admin: "LifeSmart accounts admin",
  profile: "Your profile",
  access: "What you can do",
};

const DESCRIPTIONS: Record<Kind, string> = {
  "sign-in": "Sign in to your LifeSmart account to use every LifeSmart tool.",
  "sign-up": "Create your LifeSmart account. Most people join with an invitation.",
  "sign-out": "Signing you out of your LifeSmart account.",
  account: "Manage your LifeSmart apps, profile, and account settings.",
  apps: "Open every LifeSmart app connected to your account.",
  security: "Manage your email, password, connected accounts, and devices.",
  privacy: "Manage analytics preferences, data requests, and account deletion.",
  consent: "Allow an app to access your LifeSmart account.",
  "forgot-password": "Reset the password for your LifeSmart account.",
  "reset-password": "Choose a new password for your LifeSmart account.",
  invite: "Set up your LifeSmart account from an invitation.",
  "check-email": "Check your email to continue with your LifeSmart account.",
  error: "Something went wrong with your LifeSmart account. Please try again.",
  admin: "Manage LifeSmart users, invites, roles and access.",
  profile: "Edit how you appear across LifeSmart tools.",
  access: "See what this LifeSmart account can do, in plain English.",
};

const INDEXABLE = new Set<Kind>(["sign-in", "sign-up", "forgot-password"]);

export function pathFor(kind: Kind): string {
  if (kind === "account") return "/";
  if (kind === "error") return "/error";
  return `/${kind}`;
}

const ICONS = {
  home: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z"/></svg>`,
  apps: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/></svg>`,
  users: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.6 19c.4-3 2.7-5 5.4-5s5 2 5.4 5"/><circle cx="17" cy="9" r="2.4"/><path d="M20.6 19c-.3-2.4-1.9-4.1-4-4.6"/></svg>`,
  invites: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5h16v11H4z"/><path d="m4 7 8 6 8-6"/></svg>`,
  roles: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 19 6v5.2c0 4.3-2.9 7.4-7 8.8-4.1-1.4-7-4.5-7-8.8V6z"/></svg>`,
  keys: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="14" r="3.2"/><path d="M10.5 12.5 20 3m-5 1 2 2M14 7l2 2"/></svg>`,
  more: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="6" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18" cy="12" r="1.7"/></svg>`,
  search: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  close: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>`,
  profile: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.2"/><path d="M5.5 20c.6-3.4 3.2-6 6.5-6s5.9 2.6 6.5 6"/></svg>`,
  mail: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16v10H4z"/><path d="m4 8 8 5 8-5"/></svg>`,
  globe: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.2 2.4 3.3 5.1 3.3 8S14.2 17.6 12 20c-2.2-2.4-3.3-5.1-3.3-8S9.8 6.4 12 4z"/></svg>`,
  list: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 7h11M9 12h11M9 17h11"/><path d="M5 7h.01M5 12h.01M5 17h.01"/></svg>`,
  spark: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 13.6 9 19 10.5 13.6 12 12 17.5 10.4 12 5 10.5 10.4 9z"/></svg>`,
  lock: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`,
  brief: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5.5A1.5 1.5 0 0 1 9.5 4h5A1.5 1.5 0 0 1 16 5.5V7M3 12h18"/></svg>`,
  building: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V6.5L12 3l8 3.5V20"/><path d="M9 20v-4h6v4M4 20h16M9 9h.01M12 9h.01M15 9h.01M9 13h.01M12 13h.01M15 13h.01"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l3 2"/></svg>`,
  camera: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-2h6l2 2h3v10H4z"/><circle cx="12" cy="13" r="3.2"/></svg>`,
  phone: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 17h2"/></svg>`,
  tablet: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M11 17h2"/></svg>`,
  laptop: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M3 18h18"/></svg>`,
};

const FIELD_ICON: Record<string, string> = {
  email: ICONS.mail,
  newEmail: ICONS.mail,
  inviteEmail: ICONS.mail,
  name: ICONS.profile,
  inviteName: ICONS.profile,
  password: ICONS.lock,
  currentPassword: ICONS.lock,
  newPassword: ICONS.lock,
  deletePassword: ICONS.lock,
  confirm: ICONS.lock,
  jobTitle: ICONS.brief,
  inviteTitle: ICONS.brief,
  organisation: ICONS.building,
  timezone: ICONS.clock,
  image: ICONS.camera,
  domain: ICONS.globe,
  roleName: ICONS.roles,
  roleDescription: ICONS.list,
  note: ICONS.list,
  q: ICONS.search,
};

function slot(name: string, control: string) {
  const icon = FIELD_ICON[name];
  return `<div class="slot">${icon ? `<span class="slot-icon" aria-hidden="true">${icon}</span>` : ""}${control}</div>`;
}

const WORDMARK = `<a class="wordmark" href="/" data-tooltip="LifeSmart Accounts home"><img class="mark" src="/brand/icon-192.png" width="22" height="22" alt="">LifeSmart<span>Accounts</span></a>`;

function orgSwitcher(opts: PageOptions): string {
  if (!opts.organisations || opts.organisations.length < 2) return "";
  return `<label class="sr" for="org-switch">Organisation</label>
    <select id="org-switch" class="app-org" data-tooltip="Switch organisation">${opts.organisations
      .map(
        (org) =>
          `<option value="${esc(org.id)}"${org.id === opts.activeOrganisationId ? " selected" : ""}>${esc(org.name)}</option>`,
      )
      .join("")}</select>`;
}

function whoChip(opts: PageOptions, href: string): string {
  const picture = pictureForUser({
    image: opts.image,
    name: opts.name,
    email: opts.email,
  });
  const first = greetingName(opts.name);
  const label = first === "there" ? opts.email || "You" : first;
  return `<a class="app-who" href="${esc(href)}" data-tooltip="Your account">
      <img class="app-who-avatar" src="${esc(picture)}" width="32" height="32" alt="">
      <span class="app-who-name">${esc(label)}</span>
    </a>`;
}

function signedInAppBar(opts: PageOptions, title: string, extra = ""): string {
  return `<header class="app-bar">
    ${WORDMARK}
    <p class="app-title"${extra}>${esc(title)}</p>
    ${orgSwitcher(opts)}
    ${whoChip(opts, "/profile")}
  </header>`;
}

function moreLink(opts: {
  href: string;
  can?: string;
  icon: string;
  title: string;
  meta: string;
  badgeId?: string;
}): string {
  const can = opts.can ? ` data-can="${opts.can}"` : "";
  const close = opts.href.startsWith("#") ? " data-close-sheet" : "";
  const badge = opts.badgeId
    ? `<span class="nav-badge" id="${opts.badgeId}" hidden></span>`
    : "";
  return `<a href="${opts.href}" class="item-card more-link"${can}${close} data-tip="${esc(opts.title)}"><span class="avatar more-ico" aria-hidden="true">${opts.icon}</span><span class="item-main"><span class="item-title">${esc(opts.title)}</span><span class="item-meta">${esc(opts.meta)}</span></span>${badge}</a>`;
}

function authAside(kind: Kind): string {
  const scenes: Partial<Record<Kind, { title: string; points: string[] }>> = {
    "sign-in": {
      title: "One account for every LifeSmart tool.",
      points: ["Profile, photo and job", "Password and Google", "Apps and signed-in devices"],
    },
    "sign-up": {
      title: "Create the account your tools share.",
      points: [
        "Invitation or a work email",
        "Confirm the address we send",
        "Then open any LifeSmart tool",
      ],
    },
    invite: {
      title: "Your invitation is ready.",
      points: ["The email address is already set", "Choose a password", "Or finish with Google"],
    },
    "forgot-password": {
      title: "Reset the password, not the account.",
      points: ["We email a link", "It works for one hour", "Sign in again when you have saved it"],
    },
    "reset-password": {
      title: "Choose a new password.",
      points: [
        "Eight characters or more",
        "Other devices are signed out",
        "Then sign in with the new one",
      ],
    },
    "check-email": {
      title: "The link is in your inbox.",
      points: [
        "It can take a minute",
        "Check spam if it is quiet",
        "You can continue and confirm later",
      ],
    },
    consent: {
      title: "An app wants to use your account.",
      points: [
        "It can see your name and email",
        "It cannot see your password",
        "Cancel if you do not recognise it",
      ],
    },
    error: {
      title: "Sign-in did not finish.",
      points: ["The note on the right says why", "You can try again", "Or contact LifeSmart"],
    },
    "sign-out": {
      title: "Signing you out.",
      points: [
        "This browser leaves every LifeSmart tool",
        "Your account stays",
        "Sign in again whenever you need",
      ],
    },
  };
  const scene = scenes[kind] ?? scenes["sign-in"]!;
  return `<aside class="auth-panel">
  <a class="wordmark" href="/"><img class="mark" src="/brand/icon-192.png" width="28" height="28" alt="">LifeSmart<span>Accounts</span></a>
  <div class="auth-copy">
    <p class="auth-panel-title">${esc(scene.title)}</p>
    <ul class="auth-points">${scene.points.map((point) => `<li>${esc(point)}</li>`).join("")}</ul>
  </div>
</aside>`;
}

/** Phone-only help block so short auth pages are not a heading floating above empty space. */
function authHelp(kind: "consent" | "error"): string {
  if (kind === "consent") {
    return `<div class="auth-help">
      <p class="auth-help-title">What happens if you Allow?</p>
      <p>The app can greet you and open the right tools. It cannot see your password. Cancel if you did not start this.</p>
      <p class="hint"><a href="https://lifesmartfinance.com/contact" data-tip="Ask LifeSmart for help">Need help?</a></p>
    </div>`;
  }
  return `<div class="auth-help">
      <p class="auth-help-title">Stuck?</p>
      <p>If this keeps happening, ask whoever invited you, or contact LifeSmart. Existing accounts can still sign in.</p>
      <p class="hint"><a href="https://lifesmartfinance.com/contact" data-tip="Ask LifeSmart for help">Contact LifeSmart</a></p>
    </div>`;
}

function siteHead(kind: Kind, opts: PageOptions, title: string): string {
  const origin = (opts.siteUrl || "https://accounts.lifesmartfinance.com").replace(/\/$/, "");
  const path = opts.path || pathFor(kind);
  const url = `${origin}${path.startsWith("/") ? path : `/${path}`}`;
  const description =
    kind === "error" && opts.errorBody
      ? opts.errorBody.replace(/\s+/g, " ").trim().slice(0, 200)
      : DESCRIPTIONS[kind];
  const robots = INDEXABLE.has(kind) ? "index,follow" : "noindex,nofollow";
  const og = `${origin}/brand/og-image.png`;
  const fullTitle = `${title} · LifeSmart Accounts`;
  return `<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content">
<meta name="description" content="${esc(description)}">
<meta name="robots" content="${robots}">
<meta name="theme-color" content="#dfe6ea" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#0c1612" media="(prefers-color-scheme: dark)">
<meta name="mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-capable" content="yes">
<meta name="apple-mobile-web-app-title" content="LifeSmart Accounts">
<link rel="canonical" href="${esc(url)}">
<meta property="og:type" content="website">
<meta property="og:site_name" content="LifeSmart Accounts">
<meta property="og:title" content="${esc(fullTitle)}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:url" content="${esc(url)}">
<meta property="og:image" content="${esc(og)}">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="LifeSmart Accounts">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${esc(fullTitle)}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(og)}">
<title>${esc(fullTitle)}</title>
<link rel="icon" href="/favicon.ico" sizes="any">
<link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-32.png">
<link rel="icon" type="image/png" sizes="16x16" href="/brand/favicon-16.png">
<link rel="apple-touch-icon" href="/brand/apple-touch-icon.png">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="preload" href="/assets/fonts/hanken-grotesk-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="preload" href="/assets/fonts/schibsted-grotesk-700.woff2" as="font" type="font/woff2" crossorigin>
<style>${CSS}</style>`;
}

function passwordField(opts: {
  name: string;
  label: string;
  autocomplete: string;
  meter?: boolean;
  hint?: string;
}) {
  const id = `f-${opts.name}`;
  return `<div class="field">
      <label for="${id}">${esc(opts.label)}</label>
      ${slot(
        opts.name,
        `<div class="pw">
        <input id="${id}" name="${opts.name}" type="password" minlength="8" maxlength="128" autocomplete="${opts.autocomplete}" enterkeyhint="go" required aria-describedby="${id}-hint ${id}-err"${opts.meter ? ` data-meter="${id}-meter"` : ""}>
        <button type="button" class="reveal" aria-controls="${id}" aria-pressed="false">Show</button>
      </div>`,
      )}
      ${opts.meter ? `<div class="meter" id="${id}-meter" aria-live="polite"><span class="bar"><i></i></span><span class="label">Use 8 or more characters</span></div>` : ""}
      <p class="hint" id="${id}-hint">${esc(opts.hint ?? "")}</p>
      <p class="field-ok" id="${id}-ok" hidden></p>
      <p class="field-error" id="${id}-err" hidden></p>
    </div>`;
}

function field(opts: {
  name: string;
  label: string;
  type?: string;
  autocomplete?: string;
  value?: string;
  readonly?: boolean;
  hint?: string;
  required?: boolean;
  inputmode?: string;
  autocapitalize?: string;
  enterkeyhint?: string;
  maxLength?: number;
}) {
  const id = `f-${opts.name}`;
  const type = opts.type ?? "text";
  const inputmode =
    opts.inputmode ?? (type === "email" ? "email" : type === "search" ? "search" : undefined);
  const autocapitalize =
    opts.autocapitalize ??
    (opts.autocomplete === "name" ? "words" : type === "email" ? "off" : undefined);
  const enterkeyhint = opts.enterkeyhint ?? "next";
  return `<div class="field">
      <label for="${id}">${esc(opts.label)}</label>
      ${slot(opts.name, `<input id="${id}" name="${opts.name}" type="${type}"${opts.autocomplete ? ` autocomplete="${opts.autocomplete}"` : ""}${inputmode ? ` inputmode="${inputmode}"` : ""}${autocapitalize ? ` autocapitalize="${autocapitalize}"` : ""}${enterkeyhint ? ` enterkeyhint="${enterkeyhint}"` : ""}${opts.value ? ` value="${esc(opts.value)}"` : ""}${opts.readonly ? " readonly" : ""}${opts.required === false ? "" : " required"} maxlength="${opts.maxLength ?? 254}" aria-describedby="${id}-hint ${id}-err">`)}
      <p class="hint" id="${id}-hint">${esc(opts.hint ?? "")}</p>
      <p class="field-ok" id="${id}-ok" hidden></p>
      <p class="field-error" id="${id}-err" hidden></p>
    </div>`;
}

function _selectField(opts: {
  name: string;
  label: string;
  required?: boolean;
  hint?: string;
  value?: string | null;
  options: { value: string; label: string }[];
}) {
  const id = `f-${opts.name}`;
  const selected = opts.value ?? "";
  const choices = [
    `<option value="">${opts.required === false ? "Not set" : "Choose…"}</option>`,
    ...opts.options.map((o) => {
      const sel = selected === o.value ? " selected" : "";
      return `<option value="${esc(o.value)}"${sel}>${esc(o.label)}</option>`;
    }),
  ].join("");
  return `<div class="field">
      <label for="${id}">${esc(opts.label)}</label>
      ${slot(opts.name, `<select id="${id}" name="${opts.name}"${opts.required === false ? "" : " required"} aria-describedby="${id}-hint ${id}-err">${choices}</select>`)}
      <p class="hint" id="${id}-hint">${esc(opts.hint ?? "")}</p>
      <p class="field-error" id="${id}-err" hidden></p>
    </div>`;
}

function choiceSet(
  name: string,
  legend: string,
  hint: string,
  options: { value: string; label: string; swatch?: string; tooltip?: string }[],
  value: string,
) {
  return `<fieldset class="choice-set span-all">
      <legend>${esc(legend)}</legend>
      <div class="choices">${options
        .map((option) => {
          const checked = option.value === value ? " checked" : "";
          const swatch = option.swatch
            ? `<span class="swatch swatch-${esc(option.swatch)}" aria-hidden="true"></span>`
            : "";
          const tip = option.tooltip ?? option.label;
          return `<label class="choice"><input type="radio" name="${esc(name)}" value="${esc(option.value)}"${checked} data-tooltip="${esc(tip)}"><span class="choice-face">${swatch}<span>${esc(option.label)}</span></span></label>`;
        })
        .join("")}</div>
      <p class="hint">${esc(hint)}</p>
    </fieldset>`;
}

function employeeTypeField(name: string, _required = false, value?: string | null) {
  return choiceSet(
    name,
    "Employee type",
    "How you work at LifeSmart. This is separate from admin permissions.",
    [
      { value: "", label: "Not set", tooltip: "Clear employee type" },
      ...EMPLOYEE_TYPES.map((v) => ({
        value: v,
        label: EMPLOYEE_TYPE_LABELS[v],
        tooltip: `Set type to ${EMPLOYEE_TYPE_LABELS[v]}`,
      })),
    ],
    value ?? "",
  );
}

function photoUrlField(image: string | null | undefined) {
  const stored = (image || "").trim();
  const link = stored.startsWith("https://") || stored.startsWith("http://");
  return field({
    name: "image",
    label: "Photo URL",
    type: "text",
    required: false,
    maxLength: 2048,
    value: link ? stored : "",
    hint: link
      ? "An HTTPS image address. Clear it and save to go back to initials."
      : stored
        ? "Your uploaded photo stays as it is. Paste an HTTPS address only to replace it."
        : "Optional HTTPS image address. Leave blank to use initials.",
  });
}

function themeField(value: ThemePreference) {
  const labels: Record<ThemePreference, string> = {
    system: "Match system",
    light: "Light",
    dark: "Dark",
  };
  return choiceSet(
    "themePreference",
    "Theme",
    "Match system follows this device. Light or Dark applies straight away. Save to keep it.",
    THEME_PREFERENCES.map((v) => ({
      value: v,
      label: labels[v],
      swatch: v,
      tooltip: v === "system" ? "Follow this device" : `Use ${labels[v].toLowerCase()} theme`,
    })),
    value,
  );
}

function timezoneField(value: string) {
  const selected = value.trim();
  const zones = listTimeZones();
  const options = zones
    .map((zone) => {
      const sel = zone === selected ? " selected" : "";
      return `<option value="${esc(zone)}"${sel}>${esc(zone.replace(/_/g, " "))}</option>`;
    })
    .join("");
  const extra =
    selected && !zones.includes(selected)
      ? `<option value="${esc(selected)}" selected>${esc(selected.replace(/_/g, " "))}</option>`
      : "";
  return `<div class="field span-all tz-picker">
      <label for="tz-search">Timezone</label>
      ${slot("timezone", `<input id="tz-search" type="search" autocomplete="off" spellcheck="false" inputmode="search" enterkeyhint="search" placeholder="Search cities or regions" aria-controls="tz-list" aria-expanded="false" aria-autocomplete="list" data-tooltip="Search for a city or region" value="${esc(selected.replace(/_/g, " "))}">`)}
      <select id="f-timezone" name="timezone" class="tz-select" aria-label="Timezone" data-tooltip="Choose your timezone">${extra}${options}</select>
      <button type="button" id="tz-device" class="btn btn-outline btn-small" data-tooltip="Set timezone from this device">Use this device's timezone</button>
      <p class="hint" id="f-timezone-hint">Search by city or region.</p>
      <p class="field-error" id="f-timezone-err" hidden></p>
    </div>`;
}

function consent(opts: PageOptions) {
  const privacy = opts.privacyUrl || "https://lifesmartfinance.com/privacy";
  const terms = opts.termsUrl
    ? ` and the <a class="nowrap" href="${esc(opts.termsUrl)}" target="_blank" rel="noopener">Terms of use</a>`
    : "";
  return `<div class="field check">
      <label class="check-row" for="f-consent">
        <input id="f-consent" name="consent" type="checkbox" required aria-describedby="f-consent-err">
        <span>I agree to the <a class="nowrap" href="${esc(privacy)}" target="_blank" rel="noopener">Privacy policy</a>${terms}.</span>
      </label>
      <p class="field-ok" id="f-consent-ok" hidden></p>
      <p class="field-error" id="f-consent-err" hidden></p>
    </div>`;
}

const googleButton = (label: string) =>
  `<button id="google" type="button" class="btn btn-outline"><svg aria-hidden="true" width="18" height="18" viewBox="0 0 48 48"><path fill="#FFC107" d="M43.6 20.5H42V20H24v8h11.3C33.7 32.7 29.2 36 24 36c-6.6 0-12-5.4-12-12s5.4-12 12-12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 12.9 4 4 12.9 4 24s8.9 20 20 20 20-8.9 20-20c0-1.2-.1-2.3-.4-3.5z"/><path fill="#FF3D00" d="m6.3 14.7 6.6 4.8C14.7 15.1 19 12 24 12c3 0 5.8 1.1 7.9 3l5.7-5.7C34 6.1 29.3 4 24 4 16.3 4 9.7 8.3 6.3 14.7z"/><path fill="#4CAF50" d="M24 44c5.2 0 9.9-2 13.4-5.2l-6.2-5.2C29.2 35.1 26.7 36 24 36c-5.2 0-9.6-3.3-11.3-8l-6.5 5C9.5 39.6 16.2 44 24 44z"/><path fill="#1976D2" d="M43.6 20.5H42V20H24v8h11.3c-.8 2.2-2.2 4.2-4.1 5.6l6.2 5.2C37 39.2 44 34 44 24c0-1.2-.1-2.3-.4-3.5z"/></svg>${esc(label)}</button>`;

const divider = `<p class="or" aria-hidden="true"><span>or</span></p>`;

function continueTo(opts: PageOptions) {
  return opts.appName
    ? `<p class="lead">to continue to <strong>${esc(opts.appName)}</strong></p>`
    : "";
}

function body(kind: Kind, opts: PageOptions): string {
  const redirectQs = opts.redirect ? `?redirect=${encodeURIComponent(opts.redirect)}` : "";
  switch (kind) {
    case "sign-in":
      return `${opts.appName ? continueTo(opts) : `<p class="lead lead-generic">One account for every LifeSmart tool.</p>`}
      ${opts.notice ? `<p class="notice" role="status">${esc(opts.notice)}</p>` : ""}
      ${opts.google ? `${googleButton("Continue with Google")}${divider}` : ""}
      <form id="auth-form" method="post" data-mode="sign-in" novalidate>
        ${field({ name: "email", label: "Email", type: "email", autocomplete: "username webauthn" })}
        ${passwordField({ name: "password", label: "Password", autocomplete: "current-password" })}
        ${opts.mail ? `<p class="aside"><a href="/forgot-password${esc(redirectQs)}">Forgot your password?</a></p>` : ""}
        <button type="submit" class="btn btn-primary" data-tooltip="Sign in with email and password">Sign in</button>
        <p id="error" class="form-error" role="alert" hidden></p>
      </form>
      <p class="helper">Existing LifeSmart Home users can sign in with their usual email and password.</p>
      <button type="button" id="passkey-signin" class="btn btn-outline" hidden>Sign in with a passkey</button>
      <form id="mfa-form" method="post" novalidate hidden>
        <p class="lead" id="mfa-lead">Enter the 6 digit code from your authenticator app.</p>
        ${field({ name: "code", label: "Code", autocomplete: "one-time-code", hint: "The code changes every 30 seconds." })}
        <button type="submit" class="btn btn-primary">Verify and sign in</button>
        <p class="aside"><button type="button" id="mfa-backup-toggle" class="link">Use a backup code instead</button></p>
        <p id="mfa-error" class="form-error" role="alert" hidden></p>
      </form>
      <p class="switch">New to LifeSmart? <a href="/sign-up${esc(redirectQs)}">Create an account</a></p>`;
    case "sign-up":
      return `${continueTo(opts)}
      ${opts.inviteOnly ? `<p class="invite-note" role="note">Have an invite link? Open it from your email.</p><p class="hint">LifeSmart accounts are by invitation.</p>` : ""}
      ${opts.google ? `${googleButton("Sign up with Google")}${divider}` : ""}
      <form id="auth-form" method="post" data-mode="sign-up" novalidate>
        ${field({ name: "name", label: "Full name", autocomplete: "name" })}
        ${field({ name: "email", label: "Email", type: "email", autocomplete: "email", hint: "We'll send a link to confirm it." })}
        ${passwordField({ name: "password", label: "Password", autocomplete: "new-password", meter: true, hint: "8 or more characters. A short phrase is easy to remember and hard to guess." })}
        ${consent(opts)}
        <button type="submit" class="btn btn-primary">Create account</button>
        <p id="error" class="form-error" role="alert" hidden></p>
      </form>
      <p class="switch">Already have an account? <a href="/sign-in${esc(redirectQs)}">Sign in</a></p>`;
    case "invite":
      return `<p class="lead">You've been invited to LifeSmart. Choose a password to finish setting up your account.</p>
      <form id="auth-form" method="post" data-mode="invite" data-token="${esc(opts.token ?? "")}" novalidate>
        ${field({ name: "name", label: "Full name", autocomplete: "name", value: opts.name })}
        ${field({ name: "email", label: "Email", type: "email", autocomplete: "email", value: opts.email, readonly: true, hint: "Your invitation is for this address." })}
        ${passwordField({ name: "password", label: "Password", autocomplete: "new-password", meter: true, hint: "8 or more characters." })}
        ${consent(opts)}
        <button type="submit" class="btn btn-primary">Create account</button>
        <p id="error" class="form-error" role="alert" hidden></p>
      </form>
      ${opts.google ? `${divider}${googleButton("Use Google instead")}<p class="hint small">Use the Google account for ${esc(opts.email ?? "")}.</p>` : ""}
      <p class="switch">Already have an account? <a href="/sign-in">Sign in</a></p>`;
    case "check-email":
      return `<p class="lead">We sent a confirmation link to <strong id="check-email" data-email="${esc(opts.email ?? "")}">${esc(opts.email ?? "your email")}</strong>. Open it on this device to confirm your address.</p>
      <p class="mail-apps-label">Open your email app</p>
      <div class="mail-shortcuts">
        <a class="btn btn-outline btn-small" href="https://mail.google.com" target="_blank" rel="noopener noreferrer" data-tooltip="Open Gmail in a new tab">Gmail</a>
        <a class="btn btn-outline btn-small" href="https://outlook.office.com/mail" target="_blank" rel="noopener noreferrer" data-tooltip="Open Outlook in a new tab">Outlook</a>
      </div>
      <ul class="tips"><li>It can take a minute to arrive.</li><li>Check your spam or junk folder.</li><li>The link works for 24 hours.</li></ul>
      <button id="resend-verification" type="button" class="btn btn-primary" data-tooltip="Send another confirmation email">Send the email again</button>
      <p id="resend-countdown" class="helper" role="status">You can send again in 30s</p>
      <p id="verify-sent" class="notice" role="status" hidden>Sent. Check your inbox.</p>
      <p id="error" class="form-error" role="alert" hidden></p>
      <p class="switch">Wrong address? <a href="/sign-up${esc(redirectQs)}" data-tooltip="Go back and use a different email">Use a different email</a></p>
      <a class="btn btn-outline" href="${esc(opts.redirect)}" data-tooltip="Continue without confirming yet">${opts.appName ? `Continue to ${esc(opts.appName)}` : "Continue anyway"}</a>
      <p class="hint">Some tools only work once your email is confirmed.</p>`;
    case "forgot-password":
      return `<form id="forgot-form" novalidate>
        <p class="lead">Enter the email for your LifeSmart account and we'll send you a link to choose a new password.</p>
        ${field({ name: "email", label: "Email", type: "email", autocomplete: "username webauthn" })}
        <button type="submit" class="btn btn-primary">Email me a reset link</button>
        <p id="error" class="form-error" role="alert" hidden></p>
      </form>
      <p id="sent" class="notice" role="status" hidden>If that email has a LifeSmart account, a reset link is on its way. It works for one hour.</p>
      <p class="switch"><a href="/sign-in${esc(redirectQs)}">Back to sign in</a></p>`;
    case "reset-password":
      return opts.token
        ? `<form id="reset-form" method="post" data-token="${esc(opts.token)}" novalidate>
        ${passwordField({ name: "password", label: "New password", autocomplete: "new-password", meter: true, hint: "8 or more characters." })}
        <button type="submit" class="btn btn-primary">Save password</button>
        <p id="error" class="form-error" role="alert" hidden></p>
      </form>
      <p id="done" class="notice" role="status" hidden>Password changed and other devices signed out. Taking you back…</p>`
        : `<p class="lead">That reset link has expired or was already used.</p>
      <a class="btn btn-primary" href="/forgot-password">Send a new link</a>`;
    case "consent": {
      const known = Boolean(opts.appName);
      const displayApp = opts.appName || "Unknown app";
      const mark = esc((opts.appIcon || displayApp.charAt(0) || "L").slice(0, 2));
      const unknownWarn = known
        ? ""
        : `<p class="notice notice-warn" role="note">Unknown app. Only continue if you started this sign-in yourself.</p>`;
      const who = opts.email
        ? `<p class="hint">Signing in as <strong>${esc(opts.email)}</strong>. <a href="/sign-out" data-tip="Sign out and pick another account">Not you?</a></p>`
        : `<p class="hint">You need to be signed in to allow this app. <a href="/sign-in" data-tip="Open sign in">Sign in first</a></p>`;
      return `<div class="consent-app" aria-hidden="true"><span class="consent-mark">${mark}</span></div>
      <p class="lead"><strong>${esc(displayApp)}</strong> wants to sign you in with your LifeSmart account.</p>
      ${unknownWarn}
      ${who}
      <p class="sub">This app will see:</p>
      <ul class="tips">
        <li><strong>Your name</strong>, so it can greet you.</li>
        <li><strong>Your email address</strong>, so it can match your account.</li>
        <li><strong>Your role</strong>, so it can show the right tools.</li>
      </ul>
      <div class="consent-actions">
        <button id="consent-allow" type="button" class="btn btn-primary" data-tip="Share your name, email and role with this app">Allow</button>
        <button id="consent-deny" type="button" class="btn btn-outline" data-tip="Go back without sharing">Cancel</button>
      </div>
      <p id="error" class="form-error" role="alert" hidden></p>
      ${authHelp("consent")}`;
    }
    case "sign-out":
      return `<p id="sign-out" data-mode="sign-out" role="status">Signing you out of every LifeSmart tool…</p>`;
    case "error": {
      const inviteForm = opts.showInviteRequest
        ? `<form id="invite-request-form" method="post" novalidate${opts.token ? ` data-token="${esc(opts.token)}"` : ""}>
        ${field({ name: "email", label: "Your email", type: "email", autocomplete: "email", hint: "We'll tell the team who invited you, without sending you a new link from here." })}
        <button type="submit" class="btn btn-primary" data-tip="Ask the team to send a fresh invitation">Ask for a new invite</button>
        <p id="error" class="form-error" role="alert" hidden></p>
      </form>
      <p id="invite-request-sent" class="notice" role="status" hidden>We've passed this on. If someone can invite you, they'll send a new link to that email.</p>`
        : "";
      const primary = opts.errorAction
        ? `<a class="btn btn-primary" href="${esc(opts.errorAction.href)}" data-tip="${esc(opts.errorAction.label)}">${esc(opts.errorAction.label)}</a>`
        : "";
      const secondary = opts.errorSecondary
        ? `<p class="switch"><a href="${esc(opts.errorSecondary.href)}" data-tip="${esc(opts.errorSecondary.label)}">${esc(opts.errorSecondary.label)}</a></p>`
        : "";
      return `<p class="lead">${esc(opts.errorBody ?? "Please try again.")}</p>
      ${inviteForm}
      ${primary}
      ${secondary}
      ${authHelp("error")}`;
    }
    case "account":
      return accountBody(opts);
    case "apps":
      return appsBody(opts);
    case "security":
      return securityBody(opts);
    case "privacy":
      return privacyBody(opts);
    case "profile":
      return profileBody(opts);
    case "access":
      return accessBody(opts);
    case "admin":
      return adminBody(opts);
  }
}

function staffFromOpts(opts: PageOptions) {
  return {
    jobTitle: opts.jobTitle ?? null,
    employeeType: opts.employeeType ?? null,
    organisation: opts.organisation ?? null,
    timezone: opts.timezone ?? null,
    themePreference: opts.themePreference ?? "system",
    notifyEmailProduct: opts.notifyEmailProduct ?? true,
    notifyEmailSecurity: opts.notifyEmailSecurity ?? true,
  };
}

function profileBody(opts: PageOptions): string {
  const picture = pictureForUser({
    image: opts.image,
    name: opts.name,
    email: opts.email,
  });
  const adminNote = opts.profileEditingOther
    ? `<p class="notice" role="status">Editing profile for <strong>${esc(opts.email ?? "")}</strong>. Changes apply to their LifeSmart account.</p>`
    : "";
  const photoActions = opts.profileUserId
    ? `<p class="hint span-all">Photos are uploaded by the account owner.</p>`
    : `<div class="photo-actions span-all">
      <label class="file-slot" for="profile-avatar-file" data-tooltip="Pick a photo from this device">
        <span class="slot-icon" aria-hidden="true">${ICONS.camera}</span>
        <span>Choose a photo<span class="hint" id="profile-avatar-hint">We square-crop and shrink camera photos before upload</span></span>
        <input id="profile-avatar-file" name="avatar" type="file" accept="image/png,image/jpeg,image/webp,image/*" aria-describedby="profile-avatar-hint">
      </label>
      <label class="file-slot file-slot-camera" for="profile-avatar-camera" data-tooltip="Open the camera">
        <span class="slot-icon" aria-hidden="true">${ICONS.camera}</span>
        <span>Take a photo</span>
        <input id="profile-avatar-camera" type="file" accept="image/*" capture="user">
      </label>
      <p class="form-status" id="profile-photo-status" role="status"></p>
    </div>`;
  const workHint = opts.workLockReason
    ? `<p class="hint">${esc(opts.workLockReason)}</p>`
    : "";
  return `${adminNote}
  <p id="profile-toast" class="toast" role="status" hidden></p>
  <section aria-labelledby="h-profile-edit" class="card-section profile-stage">
    <div class="profile-hero motion-safe-enter">
      <h2 id="h-profile-edit">How you appear</h2>
      <div class="profile-avatar-row">
        <img class="profile-avatar" src="${esc(picture)}" width="72" height="72" alt="">
        <p class="hint">This picture and name show up in Buzzer, Analytics, and other LifeSmart tools.</p>
      </div>
    </div>
    <form id="profile-form" class="grid-form" novalidate${opts.profileUserId ? ` data-user-id="${esc(opts.profileUserId)}"` : ""}>
      <section class="form-block" aria-labelledby="h-photo-name">
        <h3 id="h-photo-name">Photo and name</h3>
        ${photoActions}
        ${field({ name: "name", label: "Display name", autocomplete: "name", value: opts.name })}
        <details class="advanced-photo span-all">
          <summary data-tooltip="Paste an image address">Advanced</summary>
          ${photoUrlField(opts.image)}
        </details>
      </section>
      <section class="form-block" aria-labelledby="h-work">
        <h3 id="h-work">Work details</h3>
        ${workHint}
        ${field({
          name: "jobTitle",
          label: "Job title",
          autocomplete: "organization-title",
          required: false,
          value: opts.jobTitle ?? "",
          readonly: !!opts.jobTitleLocked,
          hint: opts.jobTitleLocked
            ? (opts.workLockReason ?? "An admin set this job title.")
            : "",
        })}
        ${employeeTypeField("employeeType", false, opts.employeeType ?? null)}
        ${field({
          name: "organisation",
          label: "Organisation",
          autocomplete: "organization",
          required: false,
          value: opts.organisation ?? "",
          readonly: !!opts.organisationLocked,
          hint: opts.organisationLocked
            ? (opts.workLockReason ?? "This comes from your organisation membership.")
            : "School, trust, or company name",
        })}
        ${timezoneField(opts.timezone ?? "")}
      </section>
      <section class="form-block" aria-labelledby="h-appearance">
        <h3 id="h-appearance">Appearance</h3>
        ${themeField(opts.themePreference ?? "system")}
      </section>
      <section class="form-block" aria-labelledby="h-notify">
        <h3 id="h-notify">Notifications</h3>
        <fieldset class="field span-all">
          <legend class="label">Email notifications</legend>
          <label class="check"><input type="checkbox" name="notifyEmailProduct"${opts.notifyEmailProduct !== false ? " checked" : ""} data-tooltip="Email product updates"><span>Product updates and tips</span></label>
          <label class="check"><input type="checkbox" name="notifyEmailSecurity"${opts.notifyEmailSecurity !== false ? " checked" : ""} data-tooltip="Email security alerts"><span>Security alerts</span></label>
          <p class="form-status" id="notify-status" role="status"></p>
        </fieldset>
      </section>
      <div id="profile-save-bar" class="profile-save-bar" hidden>
        <button type="button" id="profile-discard" class="btn btn-secondary" data-tooltip="Revert unsaved edits">Discard</button>
        <button type="submit" class="btn btn-primary" data-tooltip="Save profile changes">Save</button>
      </div>
      <p class="form-status" role="status"></p>
    </form>
  </section>
  <p class="switch"><a href="/" data-tooltip="Account home">Home</a> · <a href="/privacy" data-tooltip="Privacy settings">Privacy and data</a>${opts.isAdmin ? ` · <a href="/admin" data-tooltip="Staff admin">Admin</a>` : ""}</p>
  ${opts.profileEditingOther ? "" : `<section class="card-section" aria-labelledby="h-signout"><h2 id="h-signout">Session</h2><p><button type="button" class="btn btn-outline" id="sign-out-here" data-tooltip="Sign out of this browser">Sign out</button></p></section>`}
  ${confirmSheet()}
  ${accountDock("profile", opts.isAdmin)}`;
}

function accountDock(
  active: "home" | "apps" | "security" | "profile" | "none",
  isAdmin?: boolean,
): string {
  const cls = (tab: string) => (tab === active ? ' class="is-active" aria-current="page"' : "");
  return `<nav class="dock" aria-label="Account">
    <a class="rail-brand wordmark" href="/" data-tooltip="LifeSmart Accounts home"><img class="mark" src="/brand/icon-192.png" width="22" height="22" alt="">LifeSmart<span>Accounts</span></a>
    <a href="/"${cls("home")} data-tooltip="Account home">${ICONS.home}<span>Home</span></a>
    <a href="/apps"${cls("apps")} data-tooltip="Open LifeSmart apps">${ICONS.apps}<span>Apps</span></a>
    <a href="/security"${cls("security")} data-tooltip="Sign-in and devices">${ICONS.lock}<span>Security</span></a>
    <a href="/profile"${cls("profile")} data-tooltip="Name and photo">${ICONS.profile}<span>Profile</span></a>
    ${isAdmin ? `<a href="/admin" data-tooltip="Staff admin">${ICONS.roles}<span>Admin</span></a>` : ""}
  </nav>`;
}

function launcherChrome(opts: { search: boolean }): string {
  const toolbar = opts.search
    ? `<div class="apps-toolbar">
      <label for="app-search" class="sr">Search apps</label>
      <input id="app-search" type="search" placeholder="Search apps" autocomplete="off" maxlength="80" data-tooltip="Filter the app list">
      <button type="button" id="apps-view-toggle" class="btn btn-outline btn-small" aria-pressed="false" data-tooltip="Switch between grid and list">List view</button>
    </div>`
    : `<div class="apps-toolbar apps-toolbar-home">
      <button type="button" id="apps-view-toggle" class="btn btn-outline btn-small" aria-pressed="false" data-tooltip="Switch between grid and list">List view</button>
    </div>`;
  return `
  <section id="apps-shortcuts-wrap" aria-labelledby="h-apps-shortcuts" class="card-section plate" hidden>
    <h2 id="h-apps-shortcuts">Pinned and recent</h2>
    <ul id="apps-shortcuts" class="app-grid"></ul>
  </section>
  ${toolbar}
  <p id="a2hs" class="notice a2hs" hidden>
    <span id="a2hs-copy">Add LifeSmart to your home screen for one-tap apps.</span>
    <button type="button" id="a2hs-btn" class="btn btn-secondary btn-small" data-tooltip="Install LifeSmart Accounts">Add to home screen</button>
  </p>
  <div id="app-access-backdrop" class="backdrop" hidden></div>
  <div id="app-access-sheet" class="sheet" role="dialog" aria-modal="true" aria-labelledby="app-access-title" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tooltip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="app-access-title">Not available</h2>
    <p id="app-access-body"></p>
    <p id="app-access-ask" class="hint"></p>
    <form id="app-access-form" class="confirm-actions">
      <button type="button" class="btn btn-secondary" id="app-access-cancel" data-close-sheet data-tooltip="Close this panel">Close</button>
      <button type="submit" class="btn btn-primary" id="app-access-submit" data-tooltip="Notify your organisation admin">Request access</button>
    </form>
    <p class="form-status" id="app-access-status" role="status"></p>
  </div>`;
}

function confirmSheet(): string {
  return `<div id="account-confirm-backdrop" class="backdrop" hidden></div>
  <div id="account-confirm" class="sheet" role="dialog" aria-modal="true" aria-labelledby="account-confirm-title" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tooltip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="account-confirm-title">Confirm</h2>
    <p id="account-confirm-body"></p>
    <form id="account-confirm-form" class="invite-form" novalidate>
      <div class="sheet-actions confirm-actions">
        <button type="button" class="btn btn-secondary" id="account-confirm-cancel" data-close-sheet data-tooltip="Keep things as they are">Cancel</button>
        <button type="submit" class="btn btn-primary" id="account-confirm-submit" data-tooltip="Confirm this action">Confirm</button>
      </div>
    </form>
  </div>`;
}

function plainEnglishCapabilities(opts: PageOptions): string[] {
  const items = ["Open LifeSmart apps available to your account."];
  if (opts.organisation) items.push(`View content shared with ${opts.organisation}.`);
  items.push("Update your profile, theme, and notification preferences.");
  if (opts.isAdmin) items.push("Open the staff admin area to manage accounts and settings.");
  return items;
}

/** Requirement banner for people whose role needs two-step sign-in or a passkey. */
function mfaBanner(opts: PageOptions): string {
  const m = opts.mfa;
  if (!m || (m.state !== "grace" && m.state !== "blocked")) return "";
  if (m.state === "blocked") {
    return `<p class="notice notice-warn" role="alert" id="mfa-banner"><strong>Your admin access is blocked.</strong> Your role requires two-step sign-in or a passkey and the 14 day grace period has ended. <a href="/security#2fa">Set one up now</a> to get access back.</p>`;
  }
  const days = m.daysLeft ?? 0;
  const deadline = m.deadline
    ? new Date(m.deadline).toLocaleDateString("en-GB", {
        day: "numeric",
        month: "long",
        year: "numeric",
        timeZone: "UTC",
      })
    : "";
  return `<p class="notice notice-warn" role="status" id="mfa-banner"><strong>Two-step sign-in is required for your role.</strong> Add a passkey or an authenticator app within ${days} ${days === 1 ? "day" : "days"}${deadline ? ` (by ${esc(deadline)})` : ""} or your admin access will be blocked. <a href="/security#2fa">Set it up</a></p>`;
}

function greetingName(name?: string): string {
  const trimmed = (name ?? "").trim();
  if (!trimmed) return "there";
  return trimmed.split(/\s+/)[0] ?? "there";
}

function accountBody(opts: PageOptions): string {
  const picture = pictureForUser({
    image: opts.image,
    name: opts.name,
    email: opts.email,
  });
  return `
  ${opts.notice ? `<p class="notice" role="status">${esc(opts.notice)}</p>` : ""}
  <section aria-labelledby="h-greeting" class="card-section identity greeting">
    <div class="profile-avatar-row">
      <img class="profile-avatar identity-photo" src="${esc(picture)}" width="56" height="56" alt="">
      <div class="item-main">
        <h2 id="h-greeting" class="identity-name">Hi, ${esc(greetingName(opts.name))}</h2>
        <p class="hint">Your LifeSmart account</p>
      </div>
    </div>
  </section>
  <section id="welcome-checklist" class="card-section onboarding-card" hidden aria-labelledby="h-checklist">
    <div class="panel-head">
      <h2 id="h-checklist">Next step</h2>
      <button type="button" id="dismiss-checklist" class="btn btn-outline btn-small">Dismiss</button>
    </div>
    <p class="hint">A few quick steps so your LifeSmart account feels ready.</p>
    <ul id="checklist-items" class="checklist"></ul>
    <div id="checklist-resources" class="resource-links" hidden></div>
  </section>
  <section aria-labelledby="h-apps-home" class="card-section plate">
    <div class="panel-head">
      <h2 id="h-apps-home">Your apps</h2>
      <a href="/apps" data-tooltip="Search and pin every LifeSmart tool">All apps</a>
    </div>
    <p class="hint">Tap an app to open it already signed in.</p>
    ${launcherChrome({ search: true })}
    <ul id="apps-grid" class="app-grid" aria-busy="true">
      <li class="skeleton app-tile-sk" aria-hidden="true"></li>
      <li class="skeleton app-tile-sk" aria-hidden="true"></li>
      <li class="skeleton app-tile-sk" aria-hidden="true"></li>
    </ul>
  </section>
  <nav class="card-section group-list" aria-label="Account sections">
    <a class="group-row" href="/apps"><span class="group-title">Apps</span><span class="group-meta">Open every LifeSmart tool</span><span class="role-chevron" aria-hidden="true"></span></a>
    <a class="group-row" href="/security"><span class="group-title">Security</span><span class="group-meta">Email, password, devices, 2FA</span><span class="role-chevron" aria-hidden="true"></span></a>
    <a class="group-row" href="/profile"><span class="group-title">Profile</span><span class="group-meta">Name, photo, theme, sign out</span><span class="role-chevron" aria-hidden="true"></span></a>
    <a class="group-row" href="/privacy"><span class="group-title">Privacy and data</span><span class="group-meta">Consents, export, delete account</span><span class="role-chevron" aria-hidden="true"></span></a>
    <a class="group-row" href="/access"><span class="group-title">What you can do</span><span class="group-meta">${opts.isAdmin ? "Summary and permission keys" : "A plain-English summary"}</span><span class="role-chevron" aria-hidden="true"></span></a>
    ${opts.isAdmin ? `<a class="group-row" href="/admin"><span class="group-title">Admin</span><span class="group-meta">Users, invites, roles and keys</span><span class="role-chevron" aria-hidden="true"></span></a>` : ""}
  </nav>
  ${accountDock("home", opts.isAdmin)}`;
}

function appsBody(opts: PageOptions): string {
  return `
  <section aria-labelledby="h-apps" class="card-section plate">
    <div class="panel-head">
      <h2 id="h-apps">LifeSmart apps</h2>
      <span id="apps-dir-level" class="hint"></span>
    </div>
    <p class="hint">Tap any app to open it signed in with your LifeSmart account.</p>
    ${launcherChrome({ search: true })}
    <ul id="apps-grid" class="app-grid" aria-busy="true">
      <li class="skeleton app-tile-sk" aria-hidden="true"></li>
      <li class="skeleton app-tile-sk" aria-hidden="true"></li>
      <li class="skeleton app-tile-sk" aria-hidden="true"></li>
      <li class="skeleton app-tile-sk" aria-hidden="true"></li>
    </ul>
  </section>
  ${accountDock("apps", opts.isAdmin)}`;
}

function securityBody(opts: PageOptions): string {
  const verify = opts.emailVerified
    ? `<span class="badge ok">Confirmed</span>`
    : `<span class="badge warn">Not confirmed</span>`;
  return `
  <nav class="card-section group-list" aria-label="Security sections">
    <a class="group-row" href="#email"><span class="group-title">Email</span><span class="group-meta">Address and confirmation</span><span class="role-chevron" aria-hidden="true"></span></a>
    <a class="group-row" href="#password"><span class="group-title">Password</span><span class="group-meta">Change or add a password</span><span class="role-chevron" aria-hidden="true"></span></a>
    <a class="group-row" href="#2fa"><span class="group-title">Two-step and passkeys</span><span class="group-meta">Authenticator app or Face ID</span><span class="role-chevron" aria-hidden="true"></span></a>
    ${opts.google ? `<a class="group-row" href="#connected"><span class="group-title">Connected accounts</span><span class="group-meta">Google</span><span class="role-chevron" aria-hidden="true"></span></a>` : ""}
    <a class="group-row" href="#sessions"><span class="group-title">Devices</span><span class="group-meta">Where you're signed in</span><span class="role-chevron" aria-hidden="true"></span></a>
  </nav>
  <div class="account-security">
  <section id="email" aria-labelledby="h-email" class="card-section plate">
    <h2 id="h-email">Email</h2>
    <p><strong id="account-email" data-email="${esc(opts.email ?? "")}">${esc(opts.email ?? "")}</strong> ${verify}</p>
    ${!opts.emailVerified && opts.mail ? `<p id="verify"><button id="resend-verification" type="button" class="btn btn-outline btn-small">Send confirmation email</button></p><p id="verify-sent" class="notice" role="status" hidden>Check your inbox for the confirmation link.</p>` : ""}
    ${
      opts.mail
        ? `<details><summary>Change email</summary>
    <form id="email-form" class="inline-form" novalidate>
      ${field({ name: "newEmail", label: "New email", type: "email", autocomplete: "email", hint: "We'll send a confirmation link to the new address. Your email only changes once you click it." })}
      <button type="submit" class="btn btn-secondary">Send confirmation link</button>
      <p class="form-status" role="status"></p>
    </form></details>`
        : ""
    }
  </section>
  <section id="password" aria-labelledby="h-password" class="card-section plate">
    <h2 id="h-password">Password</h2>
    <p class="hint">Change it here. If you only use Google, you can add a password from this card.</p>
    <div id="password-change" hidden>
      <details><summary>Change password</summary>
      <form id="password-form" method="post" class="inline-form" novalidate>
        ${passwordField({ name: "currentPassword", label: "Current password", autocomplete: "current-password" })}
        ${passwordField({ name: "newPassword", label: "New password", autocomplete: "new-password", meter: true, hint: "8 or more characters. Other devices will be signed out." })}
        <button type="submit" class="btn btn-secondary">Change password</button>
        <p class="form-status" role="status"></p>
      </form></details>
    </div>
    <div id="password-set" hidden>
      <p>You sign in with Google. ${opts.mail ? `To add a password, <button id="set-password" type="button" class="link">email me a link</button>.` : ""}</p>
      <p class="form-status" role="status"></p>
    </div>
  </section>
  <section id="2fa" aria-labelledby="h-2fa" class="card-section plate">
    <details id="2fa-details">
    <summary><span id="h-2fa">Two-step sign-in and passkeys</span></summary>
    <p class="hint" id="mfa-summary" role="status">Checking your sign-in options…</p>
    <h3 class="sub">Passkeys</h3>
    <p class="hint">Sign in with Face ID, a fingerprint or your screen lock. No password to type or steal.</p>
    <ul id="passkeys" class="list"></ul>
    <form id="passkey-form" class="inline-form" novalidate hidden>
      ${field({ name: "passkeyName", label: "Name this passkey (optional)", autocomplete: "off", hint: "For example: Work iPhone." })}
      <button type="submit" class="btn btn-secondary">Add a passkey</button>
      <p class="form-status" id="passkey-msg" role="status"></p>
    </form>
    <p class="hint" id="passkey-unsupported" hidden>This browser can't make passkeys. Try your phone, or use an authenticator app below.</p>
    <h3 class="sub">Authenticator app</h3>
    <div id="totp-off" hidden>
      <p class="hint">Use an app like Google Authenticator, 1Password or Authy to make a 6 digit code each time you sign in.</p>
      <form id="totp-start-form" class="inline-form" novalidate>
        ${passwordField({ name: "totpPassword", label: "Your password", autocomplete: "current-password" })}
        <button type="submit" class="btn btn-secondary">Turn on two-step sign-in</button>
        <p class="form-status" role="status"></p>
      </form>
    </div>
    <div id="totp-setup" hidden>
      <p><strong>1. Scan this with your authenticator app</strong></p>
      <div id="totp-qr" class="qr" aria-live="polite"></div>
      <p class="hint">On this phone? <a id="totp-open" href="#">Open it in your authenticator app</a>, or type this key in: <code id="totp-secret"></code></p>
      <form id="totp-verify-form" class="inline-form" novalidate>
        ${field({ name: "totpCode", label: "2. Enter the 6 digit code it shows", autocomplete: "one-time-code" })}
        <button type="submit" class="btn btn-primary">Turn on</button>
        <p class="form-status" role="status"></p>
      </form>
    </div>
    <div id="totp-on" hidden>
      <p>Two-step sign-in is <strong>on</strong>. You'll be asked for a code each time you sign in with your password.</p>
      <form id="totp-manage-form" class="inline-form" novalidate>
        ${passwordField({ name: "totpManagePassword", label: "Your password", autocomplete: "current-password", hint: "Needed to make new backup codes or turn this off." })}
        <button type="button" id="backup-regenerate" class="btn btn-outline btn-small">Make new backup codes</button>
        <button type="button" id="totp-disable" class="btn btn-outline btn-small">Turn off</button>
        <p class="form-status" role="status"></p>
      </form>
    </div>
    <div id="backup-codes" class="notice" hidden>
      <p><strong>Your backup codes.</strong> Keep them somewhere safe. Each one works once if you lose your phone. They won't be shown again.</p>
      <ol id="backup-list" class="codes"></ol>
      <button type="button" id="backup-copy" class="btn btn-outline btn-small">Copy codes</button>
    </div>
    </details>
  </section>
  ${
    opts.google
      ? `<section id="connected" aria-labelledby="h-connected" class="card-section plate">
    <h2 id="h-connected">Connected accounts</h2>
    <div class="row"><span>Google</span><span id="google-status" class="muted">Checking…</span><button id="google-link" type="button" class="btn btn-outline btn-small" hidden>Connect</button><button id="google-unlink" type="button" class="btn btn-outline btn-small" hidden>Disconnect</button></div>
    <p class="form-status" id="google-msg" role="status"></p>
  </section>`
      : ""
  }
  </div>
  <section id="sessions-card" aria-labelledby="h-sessions" class="card-section plate">
    <h2 id="h-sessions">Where you're signed in</h2>
    <p class="hint" id="session-lifetime">${esc(opts.sessionLifetime || "Sessions on this account last 30 days, and end after 14 days without activity.")}</p>
    <p id="session-toast" class="toast" role="status" hidden></p>
    <ul id="sessions" class="card-list"><li class="skeleton" aria-hidden="true"></li><li class="skeleton" aria-hidden="true"></li></ul>
    <div class="stacked-actions">
      <button id="sign-out-others" type="button" class="btn btn-outline" data-tooltip="Keep this device signed in">Sign out all other devices</button>
      <button id="sign-out-everywhere" type="button" class="btn btn-outline" data-tooltip="Sign out of every device, including this one">Sign out everywhere</button>
    </div>
  </section>
  <section id="connected-apps-card" aria-labelledby="h-connected-apps" class="card-section plate">
    <h2 id="h-connected-apps">Connected apps</h2>
    <p class="hint">Apps that can use your LifeSmart sign-in. Remove access if you no longer use the app, or a device was lost.</p>
    <ul id="connected-apps" class="card-list"><li class="skeleton" aria-hidden="true"></li></ul>
  </section>
  <div id="session-detail-backdrop" class="backdrop" hidden></div>
  <div id="session-detail" class="sheet" role="dialog" aria-modal="true" aria-labelledby="session-detail-title" hidden>
    <button type="button" class="icon-btn sheet-close" id="session-detail-close" data-tooltip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="session-detail-title">Device</h2>
    <p id="session-detail-meta" class="hint"></p>
    <p id="session-detail-error" class="form-error" role="alert" hidden></p>
    <div class="sheet-actions">
      <button type="button" id="session-detail-revoke" class="btn btn-danger" data-tooltip="Sign this device out of LifeSmart">Sign out this device</button>
    </div>
  </div>
  ${confirmSheet()}
  ${accountDock("security", opts.isAdmin)}`;
}

function privacyBody(opts: PageOptions): string {
  return `
  <section id="consents" aria-labelledby="h-consents" class="card-section plate">
    <h2 id="h-consents">Analytics preferences</h2>
    <p class="hint">Choose whether we may count anonymous page visits to improve LifeSmart. No ads are used.</p>
    <p><button type="button" id="open-consent-settings" class="btn btn-outline btn-small">Manage analytics choice</button></p>
    <p class="hint"><a href="${esc(opts.privacyUrl || "https://lifesmartfinance.com/privacy")}">Read the privacy policy</a></p>
  </section>
  <section id="export" aria-labelledby="h-export" class="card-section plate">
    <h2 id="h-export">Your data</h2>
    <p class="hint">Your LifeSmart account stores your sign-in details, profile, and organisation memberships. App data stays inside each app.</p>
    <p class="hint">To request a copy of your account data, contact <a href="https://lifesmartfinance.com/contact">LifeSmart support</a>.</p>
  </section>
  <section id="delete" aria-labelledby="h-delete" class="card-section danger">
    <h2 id="h-delete">Delete account</h2>
    <details><summary>Delete my LifeSmart account</summary>
    <form id="delete-form" method="post" class="inline-form" novalidate>
      <p>This deletes your LifeSmart sign-in. Data inside each app (for example your Net Worth Tool or Buzzer data) stays with that app; contact LifeSmart to remove it.</p>
      <div id="delete-password" hidden>${passwordField({ name: "deletePassword", label: "Your password", autocomplete: "current-password" })}</div>
      ${field({ name: "confirm", label: "Type DELETE to confirm", autocomplete: "off" })}
      <button type="submit" class="btn btn-danger">Delete account</button>
      <p class="form-status" role="status"></p>
    </form></details>
  </section>
  ${confirmSheet()}
  ${accountDock("none", opts.isAdmin)}`;
}

function accessBody(opts: PageOptions): string {
  const caps = plainEnglishCapabilities(opts);
  const keys = opts.isAdmin ? (opts.permissions ?? []) : [];
  return `
  <section aria-labelledby="h-access" class="card-section plate">
    <h2 id="h-access">What you can do</h2>
    <p class="hint">A plain-English summary of this account. Technical permission keys stay on this page for staff only.</p>
    <ul class="tips">${caps.map((line) => `<li>${esc(line)}</li>`).join("")}</ul>
    ${opts.roleNames?.length ? `<p class="hint">Roles: ${esc(opts.roleNames.join(", "))}</p>` : ""}
  </section>
  ${
    keys.length
      ? `<section aria-labelledby="h-keys" class="card-section plate">
    <h2 id="h-keys">Effective permissions</h2>
    <p class="hint">Raw keys used by LifeSmart apps and the admin area. Pupils and teachers do not see this list.</p>
    <ul class="list perm-keys">${keys.map((key) => `<li><code>${esc(key)}</code></li>`).join("")}</ul>
    <p class="hint"><a href="/admin">Manage roles and keys in Admin</a></p>
  </section>`
      : ""
  }
  ${accountDock("none", opts.isAdmin)}`;
}

function adminBody(opts: PageOptions): string {
  return `
  ${signedInAppBar(opts, "Home", ' id="admin-title"')}
  <p id="admin-status" class="toast" role="status" hidden></p>
  <section id="home" class="panel" aria-labelledby="h-home">
    <h2 id="h-home" class="panel-title">Overview</h2>
    <p class="list-fresh" id="home-fresh" hidden></p>
    <div class="stat-grid" id="home-stats"></div>
    <div class="home-block" data-can="invitesView">
      <div class="panel-head"><h3>Pending invites</h3><a href="#invites">See all</a></div>
      <div id="home-invites" class="card-list" aria-busy="true">    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div></div>
    </div>
    <div class="home-block" data-can="emailsView">
      <div class="panel-head"><h3>Recent email</h3><a href="#emails">See all</a></div>
      <div id="home-emails" class="card-list" aria-busy="true">    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div></div>
    </div>
    <div class="home-block" data-can="audit">
      <div class="panel-head"><h3>Recent activity</h3><a href="#audit">See all</a></div>
      <div id="home-audit" class="card-list" aria-busy="true">    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div></div>
    </div>
  </section>
  <section id="users" class="panel" aria-labelledby="h-users">
    <h2 id="h-users" class="sr">Users</h2>
    <form id="user-search" class="filters" role="search">
      <div class="search-inline">
        <label for="f-q" class="sr">Search users</label>
        <input id="f-q" name="q" type="search" autocomplete="off" inputmode="search" enterkeyhint="search" placeholder="Search name or email" maxlength="254">
        <button type="button" id="f-q-clear" class="icon-btn search-clear" data-tip="Clear search" aria-label="Clear search" hidden>&times;</button>
        <button type="submit" class="icon-btn" data-tip="Search now" aria-label="Search">${ICONS.search}</button>
      </div>
      <div class="user-toolbar">
        <div class="chips" id="user-filters" role="toolbar" aria-label="Filter users">
          <button type="button" class="chip is-on" data-filter="all" data-tip="Show every person" aria-pressed="true">All</button>
          <button type="button" class="chip" data-filter="active" data-tip="Show active accounts" aria-pressed="false">Active</button>
          <button type="button" class="chip" data-filter="disabled" data-tip="Show disabled accounts" aria-pressed="false">Disabled</button>
        </div>
        <label for="f-sort" class="sr">Sort users</label>
        <select id="f-sort" class="sort-select" data-tip="Change sort order" aria-label="Sort users">
          <option value="newest">Newest</option>
          <option value="name">Name</option>
          <option value="last-active">Last active</option>
        </select>
        <button type="button" id="users-select-toggle" class="btn btn-outline btn-small" data-tip="Select several people" aria-pressed="false">Select</button>
        <button type="button" class="btn btn-primary btn-small" id="open-invite-users" data-can="invitesSend" data-tip="Invite someone">Invite</button>
      </div>
      <div class="user-extra-filters">
        <label class="sr" for="f-role">Role</label>
        <select id="f-role" class="filter-select" data-tip="Filter by role" aria-label="Filter by role">
          <option value="">Any role</option>
        </select>
        <label class="sr" for="f-type">Employee type</label>
        <select id="f-type" class="filter-select" data-tip="Filter by employee type" aria-label="Filter by employee type">
          <option value="">Any type</option>
          <option value="intern">Intern</option>
          <option value="full-time">Full-time</option>
          <option value="part-time">Part-time</option>
          <option value="fractional">Fractional</option>
          <option value="contractor">Contractor</option>
        </select>
        <label class="sr" for="f-org">Organisation</label>
        <select id="f-org" class="filter-select" data-tip="Filter by organisation" aria-label="Filter by organisation">
          <option value="">Any organisation</option>
        </select>
        <button type="button" id="f-unconfirmed" class="chip" data-tip="Only unconfirmed emails" aria-pressed="false">Unconfirmed</button>
      </div>
    </form>
    <div id="user-active-filters" class="chips filter-chips" hidden></div>
    <p class="list-fresh" id="users-fresh" hidden></p>
    <div class="ptr" id="users-ptr" aria-hidden="true">Release to refresh</div>
    <p id="user-count" class="hint user-count" aria-live="polite" hidden></p>
    <div id="users-bulk" class="users-bulk" hidden>
      <p id="users-bulk-count" class="hint">0 selected</p>
      <button type="button" id="users-bulk-disable" class="btn btn-outline btn-small" data-tip="Disable selected accounts">Disable</button>
      <button type="button" id="users-bulk-enable" class="btn btn-secondary btn-small" data-tip="Enable selected accounts">Enable</button>
      <button type="button" id="users-bulk-resend" class="btn btn-secondary btn-small" data-tip="Resend invite or confirmation">Resend</button>
      <button type="button" id="users-bulk-clear" class="btn btn-outline btn-small" data-tip="Clear the selection">Clear</button>
    </div>
    <div class="colhead" aria-hidden="true"><span></span><span>Person</span><span>Status</span></div>
    <div id="user-rows" class="card-list" aria-busy="true">    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div></div>
    <div id="users-sentinel" class="scroll-sentinel" aria-hidden="true"></div>
    <p class="users-foot"><button type="button" id="users-more" class="btn btn-outline" hidden>Load more</button><button type="button" id="users-top" class="btn btn-secondary btn-small" data-tip="Jump to the top of the list" hidden>Back to top</button></p>
  </section>
  <section id="invites" class="panel" aria-labelledby="h-invites-list">
    <div class="panel-head">
      <h2 id="h-invites-list">Invites</h2>
      <button type="button" class="btn btn-primary btn-small" id="open-invite" data-can="invitesSend">New invite</button>
    </div>
    <p class="list-fresh" id="invites-fresh" hidden></p>
    <div class="ptr" id="invite-ptr" aria-hidden="true">Release to refresh</div>
    <div class="chips" id="invite-filters" role="toolbar" aria-label="Filter invites">
      <button type="button" class="chip is-on" data-filter="all" aria-pressed="true">All</button>
      <button type="button" class="chip" data-filter="pending" aria-pressed="false">Pending</button>
      <button type="button" class="chip" data-filter="accepted" aria-pressed="false">Accepted</button>
      <button type="button" class="chip" data-filter="expired" aria-pressed="false">Expired</button>
      <button type="button" class="chip" data-filter="revoked" aria-pressed="false">Revoked</button>
    </div>
    <div class="colhead" aria-hidden="true"><span></span><span>Invitation</span><span>Status</span></div>
    <div id="invite-rows" class="card-list" aria-busy="true">    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div></div>
    <div id="invites-sentinel" class="scroll-sentinel" aria-hidden="true"></div>
    <p class="users-foot"><button type="button" id="invites-more" class="btn btn-outline" hidden>Load more</button></p>
  </section>
  <section id="roles" class="panel" aria-labelledby="h-roles">
    <div class="panel-head">
      <h2 id="h-roles">Roles and permissions</h2>
      <button type="button" class="btn btn-primary btn-small" id="open-role-create" data-can="rolesManage">New role</button>
    </div>
    <p class="hint panel-hint">A person can have more than one role. Per-person grants and denials (deny wins) are edited on each user. The Admin role always has every permission.</p>
    <div id="role-cards"><p class="muted">Loading…</p></div>
  </section>
  <section id="overrides" class="panel" aria-labelledby="h-overrides">
    <div class="panel-head"><h2 id="h-overrides">Overrides</h2></div>
    <p class="hint panel-hint">Per-person grants and denials. Deny wins over a role. Tap a person to edit.</p>
    <div class="colhead" aria-hidden="true"><span></span><span>Person</span><span>Effect</span></div>
    <div id="override-rows" class="card-list" aria-busy="true">    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div></div>
  </section>
  <section id="emails" class="panel" aria-labelledby="h-emails">
    <div class="panel-head">
      <h2 id="h-emails">Email log</h2>
      <button type="button" id="refresh-emails" class="btn btn-secondary btn-small" data-tip="Pull latest status from Resend">Refresh</button>
    </div>
    <p class="hint panel-hint">Every email this site sends. Pull or tap Refresh to update statuses from Resend. Tap a row for details.</p>
    <p class="list-fresh" id="emails-fresh" hidden></p>
    <div class="ptr" id="email-ptr" aria-hidden="true">Release to refresh</div>
    <form id="email-search" class="filters" role="search">
      <div class="search-inline">
        <label for="email-q" class="sr">Search emails</label>
        <input id="email-q" name="q" type="search" autocomplete="off" inputmode="search" enterkeyhint="search" placeholder="Search address or subject" maxlength="200">
        <button type="submit" class="icon-btn" data-tip="Search emails" aria-label="Search emails">${ICONS.search}</button>
      </div>
    </form>
    <div class="chips" id="email-filters" role="toolbar" aria-label="Filter emails">
      <button type="button" class="chip is-on" data-filter="all" data-tip="Show every email" aria-pressed="true">All</button>
      <button type="button" class="chip" data-filter="bounced" data-tip="Only bounced mail" aria-pressed="false">Bounced</button>
      <button type="button" class="chip" data-filter="delayed" data-tip="Only delayed mail" aria-pressed="false">Delayed</button>
      <button type="button" class="chip" data-filter="complained" data-tip="Only complaints" aria-pressed="false">Complained</button>
      <button type="button" class="chip" id="email-open-filters" data-filter="" data-tip="More email filters">Filters</button>
      <button type="button" class="chip" id="email-export" data-can="emailsExport" data-tip="Download this filter as CSV">Export CSV</button>
    </div>
    <div id="email-active-filters" class="chips filter-chips" hidden></div>
    <div class="colhead colhead-log" aria-hidden="true"><span>Message</span><span>When</span></div>
    <div id="email-rows" class="card-list" aria-busy="true">    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div></div>
    <div id="emails-sentinel" class="scroll-sentinel" aria-hidden="true"></div>
    <p class="users-foot"><button type="button" id="emails-more" class="btn btn-outline" hidden>Load more</button></p>
  </section>
  <section id="domains" class="panel" aria-labelledby="h-domains">
    <div class="panel-head"><h2 id="h-domains">Allowed email domains</h2></div>
    <p class="hint panel-hint">Anyone with an email at these domains can create a staff account without an invite. A domain attached to an organisation does not: it belongs to that organisation.</p>
    <form id="domain-form" class="grid-form" novalidate>
      ${field({ name: "domain", label: "Domain", autocomplete: "off", hint: "e.g. school.org.uk", autocapitalize: "off", enterkeyhint: "next" })}
      ${field({ name: "note", label: "Note (optional)", autocomplete: "off", required: false })}
      <button type="submit" class="btn btn-secondary">Add domain</button>
    </form>
    <ul id="domain-rows" class="list"><li class="muted">Loading…</li></ul>
  </section>
  <section id="audit" class="panel" aria-labelledby="h-audit">
    <div class="panel-head">
      <h2 id="h-audit">Audit log</h2>
      <button type="button" id="refresh-audit" class="btn btn-secondary btn-small" data-tip="Reload the audit log">Refresh</button>
    </div>
    <p class="hint panel-hint">Admin and CLI actions. Tap a row for before and after values. Pull to refresh.</p>
    <p class="list-fresh" id="audit-fresh" hidden></p>
    <div class="ptr" id="audit-ptr" aria-hidden="true">Release to refresh</div>
    <form id="audit-search" class="filters" role="search">
      <div class="search-inline">
        <label for="audit-q" class="sr">Search audit log</label>
        <input id="audit-q" name="q" type="search" autocomplete="off" inputmode="search" enterkeyhint="search" placeholder="Search actor, action or target" maxlength="200">
        <button type="submit" class="icon-btn" data-tip="Search the audit log" aria-label="Search the audit log">${ICONS.search}</button>
      </div>
    </form>
    <div class="chips" id="audit-filters" role="toolbar" aria-label="Filter audit log">
      <button type="button" class="chip is-on" data-range="all" data-tip="Any date" aria-pressed="true">Any time</button>
      <button type="button" class="chip" data-range="7d" data-tip="Only the last 7 days" aria-pressed="false">Last 7 days</button>
      <button type="button" class="chip" id="audit-open-filters" data-tip="Actor, action and date filters">Filters</button>
      <button type="button" class="chip" id="audit-export" data-can="auditExport" data-tip="Download this filter as CSV">Export CSV</button>
    </div>
    <div id="audit-active-filters" class="chips filter-chips" hidden></div>
    <form id="audit-retention" class="log-retention" data-can="auditExport" hidden>
      <label for="audit-keep-days">Keep audit rows (days)</label>
      <input id="audit-keep-days" type="number" min="30" max="3650" step="1" value="365">
      <label for="email-keep-days">Keep email rows (days)</label>
      <input id="email-keep-days" type="number" min="30" max="3650" step="1" value="180">
      <button type="submit" class="btn btn-secondary btn-small" data-tip="Save how long logs are kept">Save retention</button>
    </form>
    <div class="colhead colhead-log" aria-hidden="true"><span>Action</span><span>When</span></div>
    <div id="audit-rows" class="card-list" aria-busy="true">    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div></div>
    <div id="audit-sentinel" class="scroll-sentinel" aria-hidden="true"></div>
    <p class="users-foot"><button type="button" id="audit-more" class="btn btn-outline" hidden>Load more</button></p>
  </section>
  <section id="onboarding" class="panel" aria-labelledby="h-onboarding" data-can="onboardingManage">
    <div class="panel-head"><h2 id="h-onboarding">Onboarding</h2></div>
    <p class="hint panel-hint">Global staff onboarding features. Turn each one on or off for everyone. Changes apply to new invites and first logins.</p>
    <form id="onboarding-form" class="onboarding-form" novalidate>
      <label class="check"><input type="checkbox" name="welcomeEmail" id="ob-welcomeEmail"><span>Welcome email when an invite is accepted</span></label>
      <label class="check"><input type="checkbox" name="checklist" id="ob-checklist"><span>First-login welcome checklist</span></label>
      <label class="check"><input type="checkbox" name="appsDirectory" id="ob-appsDirectory"><span>Apps you can access directory</span></label>
      <label class="check"><input type="checkbox" name="adminNotification" id="ob-adminNotification"><span>Email admins when an invite is accepted</span></label>
      <label class="check"><input type="checkbox" name="inviteReminders" id="ob-inviteReminders"><span>Reminders for pending invites</span></label>
      <label class="check"><input type="checkbox" name="inviteExpiry" id="ob-inviteExpiry"><span>Configurable invite expiry</span></label>
      <div class="field" id="ob-expiry-days-wrap">
        <label for="ob-inviteExpiryDays">Invite expiry (days)</label>
        <input id="ob-inviteExpiryDays" name="inviteExpiryDays" type="number" min="1" max="90" step="1" value="7">
      </div>
      <div class="field">
        <label for="ob-resource-links">Resource links (one per line: Label | https://…)</label>
        <textarea id="ob-resource-links" name="resourceLinks" rows="4" placeholder="Staff handbook | https://example.com/handbook"></textarea>
        <p class="hint">Shown in the welcome email and checklist.</p>
      </div>
      <div class="sheet-actions" style="margin-top:12px">
        <button type="submit" class="btn btn-primary">Save onboarding settings</button>
        <button type="button" class="btn btn-secondary" id="ob-test-welcome">Send me a test welcome email</button>
      </div>
      <p class="form-status" id="ob-status" role="status"></p>
    </form>
  </section>
  <section id="orgs" class="panel" aria-labelledby="h-orgs" data-can="orgsView">
    <div class="panel-head">
      <h2 id="h-orgs">Organisations</h2>
      <button type="button" class="btn btn-primary btn-small" id="org-new" data-can="orgsManage">New organisation</button>
    </div>
    <p class="hint panel-hint">Schools, businesses and partners. Their people only receive the tools you turn on for that organisation. A trust does not inherit a school's tools.</p>
    <div id="org-list" class="card-list"></div>
    <div id="org-detail" hidden></div>
  </section>
  <section id="keys" class="panel" aria-labelledby="h-keys" data-can="apiKeysManage">
    <div class="panel-head">
      <h2 id="h-keys">API keys</h2>
      <button type="button" class="btn btn-primary btn-small" id="open-key-create">New key</button>
    </div>
    <p class="hint panel-hint">Central Analytics API keys for every LifeSmart app. Hashes only are stored. Create and rotate show the secret once - copy it, then push with <code>npm run keys -- push</code>.</p>
    <div class="chips" id="key-app-filters" role="toolbar" aria-label="Filter by app"></div>
    <div class="colhead" aria-hidden="true"><span></span><span>Key</span><span>State</span></div>
    <div id="key-rows" class="card-list" aria-busy="true">    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div>
    <div class="skeleton-row" aria-hidden="true"><span class="skeleton avatar-sk"></span><span class="skeleton-lines"><span class="skeleton line"></span><span class="skeleton line short"></span></span><span class="skeleton line chip"></span></div></div>
    <div class="home-block" style="margin-top:1.25rem">
      <div class="panel-head"><h3>Key audit</h3></div>
      <div id="key-audit-rows" class="card-list"></div>
    </div>
  </section>
  <nav class="dock" aria-label="Admin">
    <a class="rail-brand wordmark" href="/admin" data-tip="Admin home"><img class="mark" src="/brand/icon-192.png" width="22" height="22" alt="">LifeSmart<span>Accounts</span></a>
    <a href="#home" class="is-active" aria-current="page" data-tip="Admin home">${ICONS.home}<span>Home</span></a>
    <a href="#users" data-can="usersView" data-tip="People in LifeSmart">${ICONS.users}<span>Users</span></a>
    <a href="#invites" data-can="invitesView" data-tip="Pending invites">${ICONS.invites}<span>Invites</span><span class="nav-badge" id="dock-invites-badge" hidden></span></a>
    <a href="#orgs" data-can="orgsView" data-tip="Schools and organisations">${ICONS.globe}<span>Organisations</span></a>
    <a href="#roles" class="rail-only" data-can="rolesManage" data-tip="Roles and permissions">${ICONS.roles}<span>Roles</span></a>
    <a href="#onboarding" class="rail-only" data-can="onboardingManage" data-tip="Onboarding settings">${ICONS.spark}<span>Onboarding</span></a>
    <a href="#keys" class="rail-only" data-can="apiKeysManage" data-tip="API keys">${ICONS.keys}<span>API keys</span></a>
    <a href="#overrides" class="rail-only" data-can="usersRoles" data-tip="Permission overrides">${ICONS.roles}<span>Overrides</span></a>
    <a href="#domains" class="rail-only" data-can="domains" data-tip="Allowed email domains">${ICONS.globe}<span>Domains</span></a>
    <a href="#emails" class="rail-only" data-can="emailsView" data-tip="Email log">${ICONS.mail}<span>Email log</span></a>
    <a href="#audit" class="rail-only" data-can="audit" data-tip="Audit log">${ICONS.list}<span>Audit log</span></a>
    <a href="/" class="rail-only" data-tip="Your account">${ICONS.profile}<span>My account</span></a>
    <button type="button" id="dock-more" data-tip="More admin sections" aria-haspopup="dialog" aria-controls="more-sheet">${ICONS.more}<span>More</span><span class="nav-badge" id="dock-more-badge" hidden></span></button>
  </nav>
  <div id="sheet-backdrop" class="backdrop" hidden></div>
  <div id="invite-sheet" class="sheet" role="dialog" aria-labelledby="h-invites" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="h-invites">Invite someone</h2>
    <form id="invite-form" class="invite-form" novalidate>
      <div class="grid-2">
        ${field({ name: "inviteName", label: "Name", autocomplete: "name", required: false, autocapitalize: "words" })}
        ${field({ name: "inviteEmail", label: "Email", type: "email", autocomplete: "off" })}
        <div class="pair">
          ${field({ name: "inviteTitle", label: "Job title", autocomplete: "organization-title", required: false, autocapitalize: "words" })}
          ${employeeTypeField("inviteType", false)}
        </div>
      </div>
      <div class="field">
        <p class="label" id="invite-roles-label">Roles</p>
        <div id="invite-roles" class="role-chips" role="group" aria-labelledby="invite-roles-label">Loading roles…</div>
      </div>
      <div class="sheet-actions">
        <button type="submit" class="btn btn-primary">Send invite</button>
      </div>
    </form>
    <p class="hint small">They get a branded email with a link that works for 7 days. Resending makes a new link and stops the old one.</p>
  </div>
  <div id="user-sheet" class="sheet" role="dialog" aria-labelledby="user-sheet-title" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="user-sheet-title">User</h2>
    <div id="user-sheet-body"></div>
  </div>
  <div id="org-sheet" class="sheet" role="dialog" aria-labelledby="org-sheet-title" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="org-sheet-title">New organisation</h2>
    <form id="org-create" class="org-form" novalidate>
      <section class="form-block">
        <h3>Organisation</h3>
        ${field({ name: "orgName", label: "Name", autocomplete: "organization", autocapitalize: "words" })}
        <div class="field">
          <label for="org-kind">Kind</label>
          <select id="org-kind" name="orgKind" required>
            <option value="school">School</option>
            <option value="trust">Trust</option>
            <option value="business">Business</option>
            <option value="charity">Charity</option>
            <option value="partner">Partner</option>
          </select>
        </div>
        <div class="field">
          <label for="org-parent">Parent organisation</label>
          <select id="org-parent" name="orgParent"><option value="">None</option></select>
          <p class="hint">A parent only groups organisations. It does not share tools.</p>
        </div>
        ${field({ name: "orgCountry", label: "Country", required: false, autocomplete: "country-name" })}
      </section>
      <section class="form-block">
        <h3>Who can join</h3>
        <div class="field span-all">
          <label for="org-policy">Sign-up</label>
          <select id="org-policy" name="orgPolicy">
            <option value="invite">Invite only</option>
            <option value="domain">Anyone with an email at the domains below</option>
          </select>
        </div>
        <div class="span-all">${field({ name: "orgDomains", label: "Email domains", required: false, autocomplete: "off", hint: "Comma-separated, e.g. school.org.uk" })}</div>
      </section>
      <section class="form-block">
        <h3>Tools</h3>
        <fieldset class="field span-all choice-set">
          <legend>Turn on the tools this organisation should have</legend>
          <div class="choices">
            <label class="choice"><input type="checkbox" name="orgTool" value="live"><span class="choice-face">LifeSmart.live</span></label>
            <label class="choice"><input type="checkbox" name="orgTool" value="financial-quiz"><span class="choice-face">Financial Quiz</span></label>
            <label class="choice"><input type="checkbox" name="orgTool" value="networth"><span class="choice-face">Net Worth</span></label>
            <label class="choice"><input type="checkbox" name="orgTool" value="home"><span class="choice-face">LifeSmart Home</span></label>
          </div>
        </fieldset>
        <div class="field">
          <label for="org-tool-status">Status</label>
          <select id="org-tool-status" name="orgToolStatus">
            <option value="active">Active</option>
            <option value="trial">Trial</option>
          </select>
        </div>
        ${field({ name: "orgSeats", label: "Seat cap", type: "number", required: false, hint: "Leave blank for no cap. Counts members and pending invites." })}
        <div class="span-all">${field({ name: "orgEnds", label: "End date", type: "date", required: false })}</div>
      </section>
      <section class="form-block">
        <h3>First person</h3>
        <p class="hint">Optional. If they don't have an account yet, they get an invite.</p>
        ${field({ name: "orgFirstEmail", label: "Email", type: "email", required: false })}
        ${field({ name: "orgFirstName", label: "Name", required: false, autocomplete: "name" })}
        <div class="field">
          <label for="org-first-role">Their role</label>
          <select id="org-first-role" name="orgFirstRole">
            <option value="owner">Owner</option>
            <option value="admin">Admin</option>
            <option value="member">Member</option>
          </select>
        </div>
      </section>
      <div class="sheet-actions confirm-actions">
        <button type="submit" class="btn btn-primary">Create organisation</button>
        <button type="button" class="btn btn-secondary" id="org-create-cancel" data-close-sheet data-tip="Keep things as they are">Cancel</button>
      </div>
    </form>
  </div>
  <div id="role-sheet" class="sheet" role="dialog" aria-labelledby="role-sheet-title" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="role-sheet-title">Role</h2>
    <div id="role-sheet-body"></div>
  </div>
  <div id="more-sheet" class="sheet" role="dialog" aria-labelledby="h-more" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="h-more">More</h2>
    <nav class="more-nav" aria-label="More admin sections">
      <p class="more-heading">People</p>
      ${moreLink({ href: "#onboarding", can: "onboardingManage", icon: ICONS.spark, title: "Onboarding", meta: "Welcome email, checklist, invite reminders" })}
      <p class="more-heading">Access</p>
      ${moreLink({ href: "#roles", can: "rolesManage", icon: ICONS.roles, title: "Roles", meta: "What each role can do" })}
      ${moreLink({ href: "#keys", can: "apiKeysManage", icon: ICONS.keys, title: "API keys", meta: "Analytics keys for every app" })}
      ${moreLink({ href: "#overrides", can: "usersRoles", icon: ICONS.roles, title: "Overrides", meta: "Per-person grants and denials" })}
      ${moreLink({ href: "#domains", can: "domains", icon: ICONS.globe, title: "Domains", meta: "Allowed sign-up email domains" })}
      <p class="more-heading">System</p>
      ${moreLink({ href: "#emails", can: "emailsView", icon: ICONS.mail, title: "Email log", meta: "Invites, confirmation, password reset", badgeId: "more-emails-badge" })}
      ${moreLink({ href: "#audit", can: "audit", icon: ICONS.list, title: "Audit log", meta: "Recent admin actions" })}
      ${moreLink({ href: "/", icon: ICONS.profile, title: "My account", meta: "Profile, password, sign out" })}
    </nav>
  </div>
  <div id="key-sheet" class="sheet" role="dialog" aria-labelledby="h-key-create" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="h-key-create">New API key</h2>
    <form id="key-form" class="invite-form" novalidate>
      <div class="field">
        <label for="key-app">App</label>
        <select id="key-app" name="keyApp" required></select>
      </div>
      ${field({ name: "keyLabel", label: "Label", autocomplete: "off", required: false, hint: "e.g. analytics production" })}
      <div class="sheet-actions">
        <button type="submit" class="btn btn-primary">Create key</button>
      </div>
    </form>
    <div id="key-secret-box" class="hint" hidden>
      <p><strong>Copy this secret now.</strong> It will not be shown again.</p>
      <p><code id="key-secret-value" class="mono"></code></p>
      <button type="button" class="btn btn-secondary btn-small" id="copy-key-secret">Copy</button>
    </div>
  </div>
  <div id="user-actions-sheet" class="sheet" role="dialog" aria-labelledby="user-actions-title" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="user-actions-title">Actions</h2>
    <p id="user-actions-meta" class="hint panel-hint"></p>
    <div id="user-actions-body" class="sheet-actions stacked-actions"></div>
  </div>
  <div id="audit-filter-sheet" class="sheet" role="dialog" aria-labelledby="audit-filter-title" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="audit-filter-title">Audit filters</h2>
    <form id="audit-filter-form" class="invite-form" novalidate>
      <div class="field">
        <label for="audit-filter-actor">Actor</label>
        <input id="audit-filter-actor" name="actor" type="text" autocomplete="off" maxlength="254" placeholder="Email or user id">
      </div>
      <div class="field">
        <label for="audit-filter-action">Action type</label>
        <select id="audit-filter-action" name="action">
          <option value="">Any action</option>
        </select>
      </div>
      <div class="field">
        <label for="audit-filter-target">Target person or organisation</label>
        <input id="audit-filter-target" name="target" type="text" autocomplete="off" maxlength="254" placeholder="Email, user id or organisation">
      </div>
      <div class="field">
        <label for="audit-filter-from">From</label>
        <input id="audit-filter-from" name="from" type="datetime-local">
      </div>
      <div class="field">
        <label for="audit-filter-to">To</label>
        <input id="audit-filter-to" name="to" type="datetime-local">
      </div>
      <div class="sheet-actions">
        <button type="button" class="btn btn-secondary" id="audit-filter-clear" data-tip="Clear every audit filter">Clear</button>
        <button type="submit" class="btn btn-primary" data-tip="Apply these audit filters">Apply filters</button>
      </div>
    </form>
  </div>
  <div id="email-filter-sheet" class="sheet" role="dialog" aria-labelledby="email-filter-title" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="email-filter-title">Email filters</h2>
    <form id="email-filter-form" class="invite-form" novalidate>
      <div class="field">
        <label for="email-filter-to">To address</label>
        <input id="email-filter-to" name="to" type="email" autocomplete="off" maxlength="254" placeholder="person@school.org.uk">
      </div>
      <div class="field">
        <label for="email-filter-from">From</label>
        <input id="email-filter-from" name="from" type="datetime-local">
      </div>
      <div class="field">
        <label for="email-filter-until">To</label>
        <input id="email-filter-until" name="until" type="datetime-local">
      </div>
      <div class="sheet-actions">
        <button type="button" class="btn btn-secondary" id="email-filter-clear" data-tip="Clear every email filter">Clear</button>
        <button type="submit" class="btn btn-primary" data-tip="Apply these email filters">Apply filters</button>
      </div>
    </form>
  </div>
  <div id="log-detail-sheet" class="sheet" role="dialog" aria-labelledby="log-detail-title" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="log-detail-title">Entry</h2>
    <div id="log-detail-body"></div>
  </div>
  <div id="confirm-sheet" class="sheet" role="dialog" aria-labelledby="confirm-title" aria-modal="true" hidden>
    <div class="sheet-handle" aria-hidden="true"></div>
    <button type="button" class="icon-btn sheet-close" data-close-sheet data-tip="Close this panel" aria-label="Close">${ICONS.close}</button>
    <h2 id="confirm-title">Confirm</h2>
    <p id="confirm-body" class="hint panel-hint"></p>
    <form id="confirm-form" class="invite-form" novalidate>
      <div id="confirm-reason-field" class="field" hidden>
        <label for="confirm-reason">Reason (optional)</label>
        <textarea id="confirm-reason" name="reason" rows="3" maxlength="200" placeholder="Shown in the audit log"></textarea>
      </div>
      <div class="sheet-actions confirm-actions">
        <button type="button" class="btn btn-secondary" data-close-sheet id="confirm-cancel" data-tip="Keep things as they are">Cancel</button>
        <button type="submit" class="btn btn-primary" id="confirm-submit" data-tip="Confirm this action">Confirm</button>
      </div>
    </form>
  </div>`;
}

export function page(kind: Kind, opts: PageOptions): string {
  const title = kind === "error" && opts.errorTitle ? opts.errorTitle : TITLES[kind];
  const isAccountShell =
    kind === "account" ||
    kind === "apps" ||
    kind === "security" ||
    kind === "privacy" ||
    kind === "profile" ||
    kind === "access";
  const width = kind === "admin" ? "wide" : isAccountShell ? "wide-ish" : "";
  const script = kind === "admin" ? "/assets/admin.js" : "/assets/accounts.js";
  const shell = kind === "admin" ? "admin" : isAccountShell ? "account" : "auth";
  const userIdAttr =
    kind === "profile" && opts.profileUserId ? ` data-user-id="${esc(opts.profileUserId)}"` : "";
  const appBarTitles: Record<string, string> = {
    account: "Home",
    apps: "Your apps",
    security: "Security",
    privacy: "Privacy and data",
    profile: "Your profile",
    access: "What you can do",
  };
  const appBar = isAccountShell
    ? signedInAppBar(opts, appBarTitles[kind] ?? "Account")
    : kind === "admin"
      ? ""
      : `<header class="top">${WORDMARK}</header>`;
  const suiteAnalytics = Boolean(opts.ga4MeasurementId || opts.cfBeaconToken);
  const themeAttr =
    opts.themePreference === "light" || opts.themePreference === "dark"
      ? ` data-theme="${opts.themePreference}"`
      : "";
  const htmlAttrs = [
    `lang="en-GB"${themeAttr}`,
    opts.ga4MeasurementId ? `data-ga4="${esc(opts.ga4MeasurementId)}"` : "",
    opts.cfBeaconToken ? `data-cf-beacon="${esc(opts.cfBeaconToken)}"` : "",
    opts.consentCookieDomain ? `data-consent-domain="${esc(opts.consentCookieDomain)}"` : "",
    `data-privacy-url="${esc(opts.privacyUrl || "https://lifesmartfinance.com/privacy")}"`,
  ]
    .filter(Boolean)
    .join(" ");
  const analyticsScripts = suiteAnalytics
    ? `<script type="module" src="/assets/analytics-boot.js"></script>`
    : "";
  return `<!doctype html>
<html ${htmlAttrs}>
<head>
${siteHead(kind, opts, title)}
</head>
<body class="${shell}">
<a class="skip" href="#content">Skip to content</a>
${shell === "auth" ? authAside(kind) : ""}
${appBar}
<main id="content" class="${width}" data-redirect="${esc(opts.redirect)}" data-page="${kind}"${userIdAttr}>
  ${
    shell === "auth"
      ? `<div class="auth-card"><h1>${esc(title)}</h1>${body(kind, opts)}</div>`
      : `<h1${kind === "admin" ? ' class="page-title" id="desk-title"' : kind === "account" || kind === "profile" ? ' class="page-title"' : ""}>${kind === "admin" ? "Home" : esc(title)}</h1>${isAccountShell ? mfaBanner(opts) : ""}${body(kind, opts)}`
  }
</main>
<footer><a href="https://lifesmartfinance.com">lifesmartfinance.com</a> · <a href="${esc(opts.privacyUrl || "https://lifesmartfinance.com/privacy")}">Privacy</a> · <a href="https://lifesmartfinance.com/contact">Help</a> · <span title="${esc(APP_VERSION_TITLE)}">${esc(APP_VERSION_LABEL)}</span></footer>
${analyticsScripts}
<script src="${script}" defer></script>
</body>
</html>`;
}

export interface AuthErrorCopy {
  title: string;
  body: string;
  action?: { label: string; href: string };
  secondary?: { label: string; href: string };
  showInviteRequest?: boolean;
}

const SIGN_IN = { label: "Sign in", href: "/sign-in" };
const CONTACT = { label: "Contact LifeSmart", href: "https://lifesmartfinance.com/contact" };

/** Canonical Better Auth and LifeSmart error codes, with aliases merged in errorCopy(). */
export const AUTH_ERROR_COPY: Record<string, AuthErrorCopy> = {
  invite_required: {
    title: "You need an invitation",
    body: "LifeSmart accounts are by invitation. Ask your teacher or your LifeSmart contact to invite you, then use the link in the invitation email. If you already have an account, sign in instead.",
    action: SIGN_IN,
  },
  signup_disabled: {
    title: "You need an invitation",
    body: "New accounts cannot be created from here. Use the link in an invitation email, or sign in if you already have an account.",
    action: SIGN_IN,
  },
  new_user_signup_disabled: {
    title: "You need an invitation",
    body: "New accounts cannot be created from here. Use the link in an invitation email, or sign in if you already have an account.",
    action: SIGN_IN,
  },
  invite_invalid: {
    title: "This invitation has expired",
    body: "The link is too old, was replaced by a newer invite, or was already used. Ask whoever invited you to send a fresh invitation.",
    showInviteRequest: true,
    secondary: { label: "I already have an account", href: "/sign-in" },
  },
  invite_expired: {
    title: "This invitation has expired",
    body: "The link is too old, was replaced by a newer invite, or was already used. Ask whoever invited you to send a fresh invitation.",
    showInviteRequest: true,
    secondary: { label: "I already have an account", href: "/sign-in" },
  },
  banned_user: {
    title: "This account is disabled",
    body: "Your LifeSmart account has been switched off. Contact LifeSmart if you think this is a mistake.",
    action: CONTACT,
  },
  banned: {
    title: "This account is disabled",
    body: "Your LifeSmart account has been switched off. Contact LifeSmart if you think this is a mistake.",
    action: CONTACT,
  },
  invalid_token: {
    title: "This link has expired",
    body: "Email links work for a limited time and only once. Sign in and ask for a new one from your account page.",
    action: SIGN_IN,
  },
  token_expired: {
    title: "This link has expired",
    body: "Email links work for a limited time and only once. Sign in and ask for a new one from your account page.",
    action: SIGN_IN,
  },
  expired_token: {
    title: "This link has expired",
    body: "Email links work for a limited time and only once. Sign in and ask for a new one from your account page.",
    action: SIGN_IN,
  },
  account_not_linked: {
    title: "Sign in with your password first",
    body: "There's already a LifeSmart account with this email. Sign in with your email and password, confirm your email, then connect Google from your account page.",
    action: SIGN_IN,
  },
  social_account_already_linked: {
    title: "That Google account is already connected",
    body: "This Google account is linked to a different LifeSmart user. Sign in with the account you already use, or contact LifeSmart.",
    action: SIGN_IN,
    secondary: CONTACT,
  },
  access_denied: {
    title: "Sign-in cancelled",
    body: "You cancelled signing in. You can try again any time.",
    action: SIGN_IN,
  },
  not_found: {
    title: "Not found",
    body: "That page or person does not exist, or you do not have permission to view it.",
    action: { label: "Your account", href: "/" },
  },
  user_not_found: {
    title: "No account for that email",
    body: "We could not find a LifeSmart account with those details. Check the address, or ask for an invite if you are new.",
    action: SIGN_IN,
  },
  user_already_exists: {
    title: "That email already has an account",
    body: "Sign in with that email instead of creating a new account.",
    action: SIGN_IN,
  },
  user_already_exists_use_another_email: {
    title: "That email already has an account",
    body: "Sign in with that email instead of creating a new account.",
    action: SIGN_IN,
  },
  invalid_email: {
    title: "Check that email address",
    body: "That does not look like a valid email. Try again with an address like name@school.org.",
    action: SIGN_IN,
  },
  invalid_email_or_password: {
    title: "Email and password do not match",
    body: "Check both, or reset your password if you have forgotten it.",
    action: SIGN_IN,
    secondary: { label: "Forgot your password?", href: "/forgot-password" },
  },
  invalid_password: {
    title: "That password did not work",
    body: "Try again, or reset your password from the sign-in page.",
    action: SIGN_IN,
    secondary: { label: "Forgot your password?", href: "/forgot-password" },
  },
  password_too_short: {
    title: "Password is too short",
    body: "Use at least 8 characters. A short phrase is easy to remember and hard to guess.",
    action: { label: "Create an account", href: "/sign-up" },
  },
  password_too_long: {
    title: "Password is too long",
    body: "Use a shorter password, up to a few hundred characters.",
    action: { label: "Create an account", href: "/sign-up" },
  },
  email_not_verified: {
    title: "Confirm your email first",
    body: "Open the confirmation link we sent, or ask for a new one from the check-email page.",
    action: { label: "Check your email", href: "/check-email" },
  },
  session_expired: {
    title: "Your session has ended",
    body: "Sign in again to keep going. This happens after a period of inactivity.",
    action: SIGN_IN,
  },
  failed_to_create_user: {
    title: "We could not create your account",
    body: "Please try again in a moment. If it keeps happening, contact LifeSmart.",
    action: { label: "Try again", href: "/sign-up" },
    secondary: CONTACT,
  },
  unable_to_create_user: {
    title: "We could not create your account",
    body: "Please try again in a moment. If it keeps happening, contact LifeSmart.",
    action: { label: "Try again", href: "/sign-up" },
    secondary: CONTACT,
  },
  failed_to_create_session: {
    title: "We could not start a session",
    body: "Refresh and sign in again. If it keeps happening, contact LifeSmart.",
    action: SIGN_IN,
  },
  failed_to_get_session: {
    title: "We could not read your session",
    body: "Sign in again. If this keeps happening, try another browser or contact LifeSmart.",
    action: SIGN_IN,
  },
  failed_to_get_user_info: {
    title: "Google did not return your details",
    body: "Try signing in with Google again, or use email and password instead.",
    action: SIGN_IN,
  },
  user_email_not_found: {
    title: "Google did not share an email",
    body: "Allow email access on the Google screen, or sign in with email and password.",
    action: SIGN_IN,
  },
  provider_not_found: {
    title: "That sign-in method is not available",
    body: "Use email and password, or contact LifeSmart if you expected Google sign-in.",
    action: SIGN_IN,
  },
  oauth_provider_not_found: {
    title: "That sign-in method is not available",
    body: "Use email and password, or contact LifeSmart if you expected Google sign-in.",
    action: SIGN_IN,
  },
  credential_account_not_found: {
    title: "No password on this account",
    body: "This account was created with Google. Continue with Google, or add a password from your account page after you sign in.",
    action: SIGN_IN,
  },
  account_not_found: {
    title: "That connected account was not found",
    body: "Sign in again and try the connection from your account page.",
    action: SIGN_IN,
  },
  failed_to_unlink_last_account: {
    title: "Keep at least one sign-in method",
    body: "You cannot remove the last way into this account. Add another method first.",
    action: { label: "Your account", href: "/" },
  },
  user_already_has_password: {
    title: "This account already has a password",
    body: "Sign in with your existing password, or reset it if you have forgotten it.",
    action: SIGN_IN,
  },
  email_can_not_be_updated: {
    title: "That email cannot be changed here",
    body: "Contact LifeSmart if you need a different address on this account.",
    action: CONTACT,
  },
  id_token_not_supported: {
    title: "This sign-in method is not supported",
    body: "Use the LifeSmart sign-in page instead of an ID token from another app.",
    action: SIGN_IN,
  },
  missing_or_null_origin: {
    title: "This request was blocked",
    body: "Open Accounts in the browser and try again from this site, not from a bookmarklet or another origin.",
    action: SIGN_IN,
  },
  invalid_origin: {
    title: "This request was blocked",
    body: "Open Accounts in the browser and try again from this site.",
    action: SIGN_IN,
  },
  too_many_requests: {
    title: "Too many attempts",
    body: "Wait a minute, then try again.",
    action: SIGN_IN,
  },
  invalid_callback_request: {
    title: "Sign-in did not finish",
    body: "The return from Google was incomplete. Start sign-in again from this site.",
    action: SIGN_IN,
  },
  state_mismatch: {
    title: "Sign-in did not finish",
    body: "The sign-in session did not match. Close extra tabs and try again.",
    action: SIGN_IN,
  },
  invalid_request: {
    title: "That sign-in request was not valid",
    body: "Start again from the app you were opening.",
    action: SIGN_IN,
  },
  unauthorized_client: {
    title: "This app is not allowed to sign you in",
    body: "The app is not registered for LifeSmart sign-in. Contact whoever gave you the link.",
    action: CONTACT,
  },
  unsupported_response_type: {
    title: "This app used an unsupported sign-in flow",
    body: "Ask the app team to use the LifeSmart authorization-code flow.",
    action: CONTACT,
  },
  invalid_scope: {
    title: "This app asked for access we cannot grant",
    body: "Start again from the app. If it keeps happening, contact LifeSmart.",
    action: SIGN_IN,
    secondary: CONTACT,
  },
  server_error: {
    title: "Something went wrong on our side",
    body: "Please try again. If it keeps happening, contact LifeSmart.",
    action: SIGN_IN,
    secondary: CONTACT,
  },
  temporarily_unavailable: {
    title: "Sign-in is briefly unavailable",
    body: "Wait a minute and try again.",
    action: SIGN_IN,
  },
  invalid_client: {
    title: "This app is not recognised",
    body: "The app is missing or misconfigured. Contact whoever sent you here.",
    action: CONTACT,
  },
  invalid_grant: {
    title: "That sign-in code has expired",
    body: "Start sign-in again from the app. Codes only work once and for a short time.",
    action: SIGN_IN,
  },
  unsupported_grant_type: {
    title: "This app used an unsupported sign-in flow",
    body: "Ask the app team to use the LifeSmart authorization-code flow.",
    action: CONTACT,
  },
  not_me: {
    title: "That device was signed out",
    body: "We've signed that device out of your LifeSmart account. If email is set up, check your inbox for a link to choose a new password.",
    action: { label: "Choose a new password", href: "/forgot-password" },
  },
};

export function knownAuthErrorCodes(): string[] {
  return Object.keys(AUTH_ERROR_COPY);
}

/** Friendly copy for /error?error=CODE (Better Auth and our own codes, any case). */
export function errorCopy(code: string): AuthErrorCopy {
  const c = code.trim().toLowerCase().replace(/-/g, "_");
  return (
    AUTH_ERROR_COPY[c] ?? {
      title: "Something went wrong",
      body: "Please try again. If it keeps happening, contact LifeSmart.",
      action: { label: "Back to sign in", href: "/sign-in" },
      secondary: CONTACT,
    }
  );
}
