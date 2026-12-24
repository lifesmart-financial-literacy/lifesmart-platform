import type { Env } from "./env";
import type { EmailTemplate } from "./email";

/** One configurable handbook / policy / wiki link shown in welcome email + checklist. */
export type ResourceLink = { label: string; url: string };

export interface OnboardingSettings {
  welcomeEmail: boolean;
  checklist: boolean;
  appsDirectory: boolean;
  adminNotification: boolean;
  inviteReminders: boolean;
  inviteExpiry: boolean;
  inviteExpiryDays: number;
  resourceLinks: ResourceLink[];
  remindersLastSweepAt: Date | null;
  updatedAt: Date;
  updatedBy: string | null;
}

export interface OnboardingProgress {
  userId: string;
  profileDone: boolean;
  securityDone: boolean;
  appsDone: boolean;
  dismissedAt: Date | null;
  updatedAt: Date;
}

export const DEFAULT_RESOURCE_LINKS: ResourceLink[] = [
  { label: "Staff handbook", url: "https://lifesmartfinance.com" },
  { label: "Safeguarding policy", url: "https://lifesmartfinance.com/privacy" },
];

export const DEFAULT_ONBOARDING_SETTINGS: OnboardingSettings = {
  welcomeEmail: true,
  checklist: true,
  appsDirectory: true,
  adminNotification: true,
  inviteReminders: true,
  inviteExpiry: true,
  inviteExpiryDays: 7,
  resourceLinks: [...DEFAULT_RESOURCE_LINKS],
  remindersLastSweepAt: null,
  updatedAt: new Date(0),
  updatedBy: null,
};

/** Fallback contact shown in the welcome email. */
export const ONBOARDING_CONTACT = {
  label: "LifeSmart team",
  email: "hello@lifesmartfinance.com",
  url: "https://lifesmartfinance.com/contact",
};

const DEFAULT_INVITE_DAYS = 7;
const MIN_INVITE_DAYS = 1;
const MAX_INVITE_DAYS = 90;
const REMINDER_SWEEP_COOLDOWN_MS = 15 * 60 * 1000;
/** Remind once the invite is at least this old (and before expiry). */
const REMINDER_AFTER_MS = 2 * 24 * 60 * 60 * 1000;
/** Do not remind the same invite again within this window. */
const REMINDER_REPEAT_MS = 3 * 24 * 60 * 60 * 1000;

export function clampInviteExpiryDays(value: unknown): number {
  const n = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(n)) return DEFAULT_INVITE_DAYS;
  return Math.min(MAX_INVITE_DAYS, Math.max(MIN_INVITE_DAYS, Math.round(n)));
}

export function inviteTtlSeconds(settings: OnboardingSettings): number {
  const days = settings.inviteExpiry ? settings.inviteExpiryDays : DEFAULT_INVITE_DAYS;
  return clampInviteExpiryDays(days) * 24 * 60 * 60;
}

export function shouldSweepReminders(settings: OnboardingSettings, now = Date.now()): boolean {
  if (!settings.inviteReminders) return false;
  if (!settings.remindersLastSweepAt) return true;
  return now - settings.remindersLastSweepAt.getTime() >= REMINDER_SWEEP_COOLDOWN_MS;
}

export function inviteNeedsReminder(
  invite: { createdAt: Date; expiresAt: Date; lastRemindedAt?: Date | null },
  now = Date.now(),
): boolean {
  if (invite.expiresAt.getTime() <= now) return false;
  if (now - invite.createdAt.getTime() < REMINDER_AFTER_MS) return false;
  if (invite.lastRemindedAt && now - invite.lastRemindedAt.getTime() < REMINDER_REPEAT_MS) {
    return false;
  }
  return true;
}

export function parseResourceLinks(value: unknown): ResourceLink[] {
  if (!Array.isArray(value)) return [];
  const out: ResourceLink[] = [];
  for (const item of value) {
    if (!item || typeof item !== "object") continue;
    const label = String((item as { label?: unknown }).label ?? "")
      .trim()
      .slice(0, 80);
    const url = String((item as { url?: unknown }).url ?? "")
      .trim()
      .slice(0, 500);
    if (!label || !url) continue;
    try {
      const parsed = new URL(url);
      if (parsed.protocol !== "https:" && parsed.protocol !== "http:") continue;
    } catch {
      continue;
    }
    out.push({ label, url });
    if (out.length >= 12) break;
  }
  return out;
}

export function parseOnboardingPatch(body: Record<string, unknown>): Partial<OnboardingSettings> {
  const patch: Partial<OnboardingSettings> = {};
  const bool = (key: string, target: keyof OnboardingSettings) => {
    if (key in body && typeof body[key] === "boolean") {
      (patch as Record<string, unknown>)[target] = body[key];
    }
  };
  bool("welcomeEmail", "welcomeEmail");
  bool("checklist", "checklist");
  bool("appsDirectory", "appsDirectory");
  bool("adminNotification", "adminNotification");
  bool("inviteReminders", "inviteReminders");
  bool("inviteExpiry", "inviteExpiry");
  if ("inviteExpiryDays" in body)
    patch.inviteExpiryDays = clampInviteExpiryDays(body.inviteExpiryDays);
  if ("resourceLinks" in body) patch.resourceLinks = parseResourceLinks(body.resourceLinks);
  return patch;
}

/** LifeSmart apps the accounts app knows about, for directory + welcome email. */
export type DirectoryApp = {
  id: string;
  name: string;
  url: string;
  blurb: string;
  /** Permission key prefixes that unlock this app. Empty = open to every signed-in staff member. */
  permissionPrefixes: string[];
  /** Exact permission keys that also unlock the app. */
  permissionKeys?: string[];
};

export const DIRECTORY_APPS: DirectoryApp[] = [
  {
    id: "home",
    name: "LifeSmart Home",
    url: "https://home.lifesmartfinance.com",
    blurb: "Your staff hub and starting point across LifeSmart.",
    permissionPrefixes: [],
  },
  {
    id: "buzzer",
    name: "Buzzer",
    url: "https://buzzer.lifesmartfinance.com",
    blurb: "Live classroom sessions and the LifeSmart.live staff tools.",
    permissionPrefixes: ["buzzer."],
  },
  {
    id: "financial-quiz",
    name: "Financial Quiz",
    url: "https://financial-quiz.lifesmartfinance.com",
    blurb: "Financial literacy quizzes for schools and organisations.",
    permissionPrefixes: ["fq."],
  },
  {
    id: "networth",
    name: "Net Worth Tool",
    url: "https://networthtool.lifesmartfinance.com",
    blurb: "Personal net-worth tracking for workshops and coaching.",
    permissionPrefixes: ["networth."],
  },
  {
    id: "spzero",
    name: "SPZero",
    url: "https://spzero.lifesmartfinance.com",
    blurb: "SPZero staff tools.",
    permissionPrefixes: ["spzero."],
  },
  {
    id: "cafe",
    name: "Keep the Cafe Open",
    url: "https://cafe.lifesmartfinance.com",
    blurb: "Lady Fatemah Trust capacity-building session. Phones join a room by QR.",
    permissionPrefixes: ["cafe."],
  },
  {
    id: "analytics",
    name: "Analytics",
    url: "https://analytics.lifesmartfinance.com",
    blurb: "Suite-wide visitors, pages and enquiry counts.",
    permissionPrefixes: [],
    permissionKeys: ["analytics.view"],
  },
  {
    id: "accounts",
    name: "Accounts admin",
    url: "https://accounts.lifesmartfinance.com/admin",
    blurb: "Invite people, manage roles and review access.",
    permissionPrefixes: ["accounts."],
  },
];

export function appsForPermissions(permissions: readonly string[]): DirectoryApp[] {
  return DIRECTORY_APPS.filter((app) => {
    if (!app.permissionPrefixes.length && !app.permissionKeys?.length) return true;
    if (app.permissionKeys?.some((k) => permissions.includes(k))) return true;
    return app.permissionPrefixes.some((prefix) => permissions.some((p) => p.startsWith(prefix)));
  });
}

const TENANT_DIRECTORY: Record<string, string> = {
  live: "buzzer",
  "financial-quiz": "financial-quiz",
  networth: "networth",
  home: "home",
  cafe: "cafe",
};

/** External people see Home and the other tools their organisation is entitled to. */
export function appsForIdentity(
  permissions: readonly string[],
  principal: "employee" | "external" | null | undefined,
  entitlements: readonly string[] = [],
): DirectoryApp[] {
  if (principal !== "external") return appsForPermissions(permissions);
  const ids = new Set<string>(["home"]);
  for (const id of entitlements) {
    const directoryId = TENANT_DIRECTORY[id];
    if (directoryId) ids.add(directoryId);
  }
  return DIRECTORY_APPS.filter((app) => ids.has(app.id));
}

export function accessLevelLabel(roleNames: string[]): string {
  if (!roleNames.length) return "Team member";
  if (roleNames.some((n) => /^admin$/i.test(n))) return "Admin";
  if (roleNames.some((n) => /leadership/i.test(n))) return "Leadership";
  if (roleNames.some((n) => /intern/i.test(n))) return "Intern";
  if (roleNames.some((n) => /staff/i.test(n))) return "Staff";
  return roleNames.join(", ");
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export interface WelcomeMailInput {
  to: string;
  name: string | null;
  roleNames: string[];
  permissions: string[];
  resourceLinks: ResourceLink[];
  accountsUrl: string;
  /** When true, mark the email as a test send in the subject. */
  test?: boolean;
}

export interface WelcomeMail {
  to: string;
  subject: string;
  html: string;
  text: string;
  template: EmailTemplate;
}

/**
 * Branded welcome email (HTML + plain text). Table layout for Outlook, dark-mode
 * media query for Apple Mail / iOS, hosted logo from accounts.lifesmartfinance.com.
 * Copy uses hyphens only (no em dashes).
 */
export function renderWelcomeMail(input: WelcomeMailInput): WelcomeMail {
  const first = (input.name || "").trim().split(/\s+/)[0] || "";
  const hello = first ? `Welcome aboard, ${first}` : "Welcome aboard";
  const level = accessLevelLabel(input.roleNames);
  const apps = appsForPermissions(input.permissions);
  const logo = new URL("/brand/icon-192.png", input.accountsUrl).toString();
  const accountUrl = new URL("/", input.accountsUrl).toString();
  const subject = input.test
    ? "[Test] Welcome to LifeSmart"
    : first
      ? `Welcome to LifeSmart, ${first}`
      : "Welcome to LifeSmart";

  const appRowsHtml = apps.length
    ? apps
        .map(
          (a) => `<tr>
  <td style="padding:10px 0;border-bottom:1px solid #ddd8d0;">
    <a href="${esc(a.url)}" style="color:#14616e;font-weight:700;text-decoration:none;font-size:15px">${esc(a.name)}</a>
    <div style="color:#4f5368;font-size:13px;line-height:1.45;margin-top:2px">${esc(a.blurb)}</div>
  </td>
</tr>`,
        )
        .join("")
    : `<tr><td style="padding:10px 0;color:#4f5368;font-size:14px">Your apps will appear on your account page once your roles are set.</td></tr>`;

  const resourceHtml = input.resourceLinks.length
    ? `<tr><td style="padding:22px 28px 8px;font-family:'Hanken Grotesk',system-ui,-apple-system,'Segoe UI',Arial,sans-serif">
        <p style="margin:0 0 8px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#4f5368;font-weight:700">Helpful links</p>
        <ul style="margin:0;padding:0 0 0 18px;color:#06081a;font-size:15px;line-height:1.6">
          ${input.resourceLinks.map((l) => `<li style="margin:0 0 4px"><a href="${esc(l.url)}" style="color:#14616e">${esc(l.label)}</a></li>`).join("")}
        </ul>
      </td></tr>`
    : "";

  const html = `<!doctype html>
<html lang="en-GB" xmlns="http://www.w3.org/1999/xhtml" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light dark">
<meta name="supported-color-schemes" content="light dark">
<title>${esc(subject)}</title>
<!--[if mso]><xml><o:OfficeDocumentSettings><o:PixelsPerInch>96</o:PixelsPerInch></o:OfficeDocumentSettings></xml><![endif]-->
<style>
  :root { color-scheme: light dark; supported-color-schemes: light dark; }
  @media (prefers-color-scheme: dark) {
    .ls-body { background:#06081a !important; }
    .ls-card { background:#0d1130 !important; border-color:#24324a !important; }
    .ls-ink { color:#faf7f3 !important; }
    .ls-muted { color:#a9bcc6 !important; }
    .ls-hero { background:#161b45 !important; }
    .ls-line { border-color:#24324a !important; }
    .ls-link { color:#86d0ac !important; }
  }
</style>
</head>
<body class="ls-body" style="margin:0;padding:0;background:#faf7f3;">
<table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="ls-body" style="background:#faf7f3;">
  <tr>
    <td align="center" style="padding:28px 12px;">
      <table role="presentation" width="560" cellspacing="0" cellpadding="0" border="0" class="ls-card" style="width:560px;max-width:100%;background:#ffffff;border:1px solid #ddd8d0;border-radius:22px;overflow:hidden;">
        <tr>
          <td class="ls-hero" style="background:linear-gradient(160deg,#1fcb6a 0%,#14616e 55%,#161b45 100%);padding:28px 28px 24px;">
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0">
              <tr>
                <td width="48" valign="middle">
                  <img src="${esc(logo)}" width="40" height="40" alt="LifeSmart" style="display:block;border:0;border-radius:10px;background:#ffffff;">
                </td>
                <td valign="middle" style="padding-left:12px;font-family:Impact,'Arial Black',Arial,sans-serif;font-size:22px;letter-spacing:.4px;color:#ffffff;">
                  LifeSmart
                </td>
              </tr>
            </table>
            <p class="ls-ink" style="margin:22px 0 0;font-family:'Schibsted Grotesk','Hanken Grotesk',system-ui,Arial,sans-serif;font-size:26px;line-height:1.2;font-weight:700;color:#ffffff;">
              ${esc(hello)}
            </p>
            <p style="margin:10px 0 0;font-family:'Hanken Grotesk',system-ui,Arial,sans-serif;font-size:15px;line-height:1.5;color:#e9f7f0;">
              You are in. One sign-in for every LifeSmart tool, built for the team behind financial literacy that sticks.
            </p>
          </td>
        </tr>
        <tr>
          <td style="padding:26px 28px 8px;font-family:'Hanken Grotesk',system-ui,-apple-system,'Segoe UI',Arial,sans-serif;">
            <p class="ls-ink" style="margin:0 0 12px;font-size:16px;line-height:1.55;color:#06081a;">
              LifeSmart helps young people build money confidence through live sessions, quizzes and tools your team runs every day. Your account is the front door to that work.
            </p>
            <p class="ls-muted" style="margin:0 0 4px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#4f5368;font-weight:700;">Your access</p>
            <p class="ls-ink" style="margin:0 0 18px;font-size:16px;color:#06081a;"><strong>${esc(level)}</strong>${
              input.roleNames.length && input.roleNames.join(", ") !== level
                ? ` · ${esc(input.roleNames.join(", "))}`
                : ""
            }</p>
            <p class="ls-muted" style="margin:0 0 6px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#4f5368;font-weight:700;">Apps you can open</p>
            <table role="presentation" width="100%" cellspacing="0" cellpadding="0" border="0" class="ls-line">
              ${appRowsHtml}
            </table>
          </td>
        </tr>
        <tr>
          <td style="padding:22px 28px 8px;font-family:'Hanken Grotesk',system-ui,-apple-system,'Segoe UI',Arial,sans-serif;">
            <p class="ls-muted" style="margin:0 0 8px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#4f5368;font-weight:700;">First steps</p>
            <ol class="ls-ink" style="margin:0;padding:0 0 0 18px;color:#06081a;font-size:15px;line-height:1.55;">
              <li style="margin:0 0 6px;">Open your account and finish your profile (name and photo).</li>
              <li style="margin:0 0 6px;">Connect Google as a second sign-in method for safer access.</li>
              <li style="margin:0 0 6px;">Explore the apps listed above and bookmark the ones you use most.</li>
            </ol>
            <p style="margin:22px 0 0;">
              <a href="${esc(accountUrl)}" style="display:inline-block;background:#1fcb6a;color:#06081a;padding:14px 24px;border-radius:999px;text-decoration:none;font-weight:800;font-size:16px;font-family:'Schibsted Grotesk','Hanken Grotesk',system-ui,Arial,sans-serif;">
                Open your account
              </a>
            </p>
          </td>
        </tr>
        ${resourceHtml}
        <tr>
          <td style="padding:22px 28px 28px;font-family:'Hanken Grotesk',system-ui,-apple-system,'Segoe UI',Arial,sans-serif;">
            <p class="ls-muted" style="margin:0 0 6px;font-size:13px;letter-spacing:.08em;text-transform:uppercase;color:#4f5368;font-weight:700;">Need a hand?</p>
            <p class="ls-ink" style="margin:0;font-size:15px;line-height:1.5;color:#06081a;">
              Write to ${esc(ONBOARDING_CONTACT.label)} at
              <a class="ls-link" href="mailto:${esc(ONBOARDING_CONTACT.email)}" style="color:#14616e">${esc(ONBOARDING_CONTACT.email)}</a>
              or use our
              <a class="ls-link" href="${esc(ONBOARDING_CONTACT.url)}" style="color:#14616e">contact page</a>.
            </p>
            <p class="ls-muted" style="margin:18px 0 0;font-size:12px;color:#4f5368;line-height:1.45;">
              LifeSmart · <a class="ls-link" href="https://lifesmartfinance.com" style="color:#14616e">lifesmartfinance.com</a>
            </p>
          </td>
        </tr>
      </table>
    </td>
  </tr>
</table>
</body>
</html>`;

  const appLines = apps.length
    ? apps.map((a) => `- ${a.name}: ${a.url}\n  ${a.blurb}`).join("\n")
    : "- Your apps will appear on your account page once your roles are set.";
  const resourceLines = input.resourceLinks.length
    ? `\nHelpful links\n${input.resourceLinks.map((l) => `- ${l.label}: ${l.url}`).join("\n")}\n`
    : "";

  const text = `${hello}

You are in. One sign-in for every LifeSmart tool, built for the team behind financial literacy that sticks.

LifeSmart helps young people build money confidence through live sessions, quizzes and tools your team runs every day. Your account is the front door to that work.

Your access
${level}${
    input.roleNames.length && input.roleNames.join(", ") !== level
      ? ` (${input.roleNames.join(", ")})`
      : ""
  }

Apps you can open
${appLines}

First steps
1. Open your account and finish your profile (name and photo).
2. Connect Google as a second sign-in method for safer access.
3. Explore the apps listed above and bookmark the ones you use most.

Open your account: ${accountUrl}
${resourceLines}
Need a hand?
Write to ${ONBOARDING_CONTACT.label} at ${ONBOARDING_CONTACT.email}
or ${ONBOARDING_CONTACT.url}

LifeSmart · https://lifesmartfinance.com
`;

  return { to: input.to, subject, html, text, template: "welcome" };
}

export function inviteReminderMail(opts: {
  to: string;
  name: string | null;
  inviter: string;
  url: string;
  daysLeft: number;
}) {
  const who = opts.name ? opts.name : "there";
  const days =
    opts.daysLeft <= 1 ? "less than a day" : `${Math.max(1, Math.round(opts.daysLeft))} days`;
  return {
    to: opts.to,
    subject: "Reminder: finish setting up your LifeSmart account",
    heading: `${who}, your LifeSmart invite is waiting`,
    body: `${opts.inviter} invited you to LifeSmart. Your link still works for about ${days}. Set up your account when you are ready.`,
    action: { label: "Set up your account", url: opts.url },
    template: "invite_reminder" as const,
  };
}

export function adminInviteAcceptedMail(opts: {
  to: string;
  inviteeEmail: string;
  inviteeName: string | null;
  accountsUrl: string;
}) {
  const label = opts.inviteeName?.trim() || opts.inviteeEmail;
  return {
    to: opts.to,
    subject: `${label} accepted their LifeSmart invite`,
    heading: "Invite accepted",
    body: `${label} (${opts.inviteeEmail}) has finished sign-up and joined LifeSmart.`,
    action: {
      label: "Open users",
      url: new URL("/admin/users", opts.accountsUrl).toString(),
    },
    template: "invite_accepted_admin" as const,
  };
}

export function publicOnboardingSettings(s: OnboardingSettings) {
  return {
    welcomeEmail: s.welcomeEmail,
    checklist: s.checklist,
    appsDirectory: s.appsDirectory,
    adminNotification: s.adminNotification,
    inviteReminders: s.inviteReminders,
    inviteExpiry: s.inviteExpiry,
    inviteExpiryDays: s.inviteExpiryDays,
    resourceLinks: s.resourceLinks,
    updatedAt: s.updatedAt.toISOString(),
    updatedBy: s.updatedBy,
  };
}

export function accountsUrlFromEnv(env: Env): string {
  return (env.ACCOUNTS_URL || "https://accounts.lifesmartfinance.com").replace(/\/$/, "");
}
