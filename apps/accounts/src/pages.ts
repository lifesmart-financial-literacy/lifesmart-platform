// Server-rendered pages for accounts.lifesmartfinance.com. No framework: plain HTML, one
// external script per page (CSP script-src 'self'), LifeSmart brand tokens inline
// (packages/tokens: Marketing-Site palette, type and radii), self-hosted brand fonts,
// light and dark mode, mobile first, labelled controls and live regions.


import { APP_VERSION_LABEL, APP_VERSION_TITLE } from "./app-version";
import { EMPLOYEE_TYPES, EMPLOYEE_TYPE_LABELS, staffSummary } from "./staff";
import type { EmployeeType } from "./staff";

export { ACCOUNT_JS as CLIENT_JS } from "./client";

export type Kind =
  | "sign-in"
  | "sign-up"
  | "sign-out"
  | "account"
  | "consent"
  | "forgot-password"
  | "reset-password"
  | "invite"
  | "check-email"
  | "error"
  | "admin";

export interface PageOptions {
  redirect: string;
  google: boolean;
  email?: string;
  name?: string;
  /** OIDC client id shown on the consent page. */
  client?: string;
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
  /** Account page. */
  isAdmin?: boolean;
  jobTitle?: string;
  employeeType?: EmployeeType;
  roleNames?: string[];
  permissions?: string[];
  /** One-off banner on the account page (e.g. "Email confirmed"). */
  notice?: string;
  /** Error page. */
  errorTitle?: string;
  errorBody?: string;
  errorAction?: { label: string; href: string };
}

export const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const TITLES: Record<Kind, string> = {
  "sign-in": "Sign in",
  "sign-up": "Create your account",
  "sign-out": "Signing you out",
  account: "Your LifeSmart account",
  consent: "Allow access to your LifeSmart account?",
  "forgot-password": "Reset your password",
  "reset-password": "Choose a new password",
  invite: "Set up your account",
  "check-email": "Check your email",
  error: "Something went wrong",
  admin: "LifeSmart accounts admin",
};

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
      <div class="pw">
        <input id="${id}" name="${opts.name}" type="password" minlength="8" maxlength="128" autocomplete="${opts.autocomplete}" required aria-describedby="${id}-hint ${id}-err"${opts.meter ? ` data-meter="${id}-meter"` : ""}>
        <button type="button" class="reveal" aria-controls="${id}" aria-pressed="false">Show</button>
      </div>
      ${opts.meter ? `<div class="meter" id="${id}-meter" aria-live="polite"><span class="bar"><i></i></span><span class="label">Use 8 or more characters</span></div>` : ""}
      <p class="hint" id="${id}-hint">${esc(opts.hint ?? "")}</p>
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
}) {
  const id = `f-${opts.name}`;
  return `<div class="field">
      <label for="${id}">${esc(opts.label)}</label>
      <input id="${id}" name="${opts.name}" type="${opts.type ?? "text"}"${opts.autocomplete ? ` autocomplete="${opts.autocomplete}"` : ""}${opts.value ? ` value="${esc(opts.value)}"` : ""}${opts.readonly ? " readonly" : ""}${opts.required === false ? "" : " required"} maxlength="254" aria-describedby="${id}-hint ${id}-err">
      <p class="hint" id="${id}-hint">${esc(opts.hint ?? "")}</p>
      <p class="field-error" id="${id}-err" hidden></p>
    </div>`;
}

function selectField(opts: {
  name: string;
  label: string;
  required?: boolean;
  hint?: string;
  options: { value: string; label: string }[];
}) {
  const id = `f-${opts.name}`;
  const choices = [
    `<option value="">${opts.required === false ? "Not set" : "Choose…"}</option>`,
    ...opts.options.map((o) => `<option value="${esc(o.value)}">${esc(o.label)}</option>`),
  ].join("");
  return `<div class="field">
      <label for="${id}">${esc(opts.label)}</label>
      <select id="${id}" name="${opts.name}"${opts.required === false ? "" : " required"} aria-describedby="${id}-hint ${id}-err">${choices}</select>
      <p class="hint" id="${id}-hint">${esc(opts.hint ?? "")}</p>
      <p class="field-error" id="${id}-err" hidden></p>
    </div>`;
}

function employeeTypeField(name: string, required = false) {
  return selectField({
    name,
    label: "Employee type",
    required,
    hint: "Separate from the admin/user permission.",
    options: EMPLOYEE_TYPES.map((value) => ({ value, label: EMPLOYEE_TYPE_LABELS[value] })),
  });
}

function consent(opts: PageOptions) {
  const privacy = opts.privacyUrl || "https://lifesmartfinance.com/privacy";
  const terms = opts.termsUrl
    ? ` and the <a href="${esc(opts.termsUrl)}" target="_blank" rel="noopener">Terms of use</a>`
    : "";
  return `<div class="field check">
      <input id="f-consent" name="consent" type="checkbox" required aria-describedby="f-consent-err">
      <label for="f-consent">I agree to the <a href="${esc(privacy)}" target="_blank" rel="noopener">Privacy policy</a>${terms}.</label>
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
      return `${continueTo(opts)}
      ${opts.notice ? `<p class="notice" role="status">${esc(opts.notice)}</p>` : ""}
      ${opts.google ? `${googleButton("Continue with Google")}${divider}` : ""}
      <form id="auth-form" data-mode="sign-in" novalidate>
        ${field({ name: "email", label: "Email", type: "email", autocomplete: "email" })}
        ${passwordField({ name: "password", label: "Password", autocomplete: "current-password" })}
        ${opts.mail ? `<p class="aside"><a href="/forgot-password${esc(redirectQs)}">Forgot your password?</a></p>` : ""}
        <button type="submit" class="btn btn-primary">Sign in</button>
        <p id="error" class="form-error" role="alert" hidden></p>
      </form>
      <p class="switch">New to LifeSmart? <a href="/sign-up${esc(redirectQs)}">Create an account</a></p>
      <p class="hint small">One account for every LifeSmart tool. Existing LifeSmart Home users can sign in with their usual email and password.</p>`;
    case "sign-up":
      return `${continueTo(opts)}
      ${opts.inviteOnly ? `<p class="notice" role="note"><strong>LifeSmart accounts are by invitation.</strong> If you were invited, use the link in your invitation email. Some schools and organisations can sign up directly with their work email.</p>` : ""}
      ${opts.google ? `${googleButton("Sign up with Google")}${divider}` : ""}
      <form id="auth-form" data-mode="sign-up" novalidate>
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
      <form id="auth-form" data-mode="invite" data-token="${esc(opts.token ?? "")}" novalidate>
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
      <ul class="tips"><li>It can take a minute to arrive.</li><li>Check your spam or junk folder.</li><li>The link works for 24 hours.</li></ul>
      <button id="resend-verification" type="button" class="btn btn-outline">Send the email again</button>
      <p id="verify-sent" class="notice" role="status" hidden>Sent. Check your inbox.</p>
      <p id="error" class="form-error" role="alert" hidden></p>
      <a class="btn btn-primary" href="${esc(opts.redirect)}">${opts.appName ? `Continue to ${esc(opts.appName)}` : "Continue"}</a>
      <p class="hint small">You can keep going and confirm later, but some tools only work once your email is confirmed.</p>`;
    case "forgot-password":
      return `<form id="forgot-form" novalidate>
        <p class="lead">Enter the email for your LifeSmart account and we'll send you a link to choose a new password.</p>
        ${field({ name: "email", label: "Email", type: "email", autocomplete: "email" })}
        <button type="submit" class="btn btn-primary">Email me a reset link</button>
        <p id="error" class="form-error" role="alert" hidden></p>
      </form>
      <p id="sent" class="notice" role="status" hidden>If that email has a LifeSmart account, a reset link is on its way. It works for one hour.</p>
      <p class="switch"><a href="/sign-in${esc(redirectQs)}">Back to sign in</a></p>`;
    case "reset-password":
      return opts.token
        ? `<form id="reset-form" data-token="${esc(opts.token)}" novalidate>
        ${passwordField({ name: "password", label: "New password", autocomplete: "new-password", meter: true, hint: "8 or more characters." })}
        <button type="submit" class="btn btn-primary">Save password</button>
        <p id="error" class="form-error" role="alert" hidden></p>
      </form>
      <p id="done" class="notice" role="status" hidden>Password changed and other devices signed out. <a href="/sign-in">Sign in</a> with your new password.</p>`
        : `<p class="lead">That reset link has expired or was already used.</p>
      <a class="btn btn-primary" href="/forgot-password">Send a new link</a>`;
    case "consent":
      return `<p>The app <strong>${esc(opts.client ?? "")}</strong> wants to sign you in with your LifeSmart account and see your name and email.</p>
      <button id="consent-allow" type="button" class="btn btn-primary">Allow</button>
      <button id="consent-deny" type="button" class="btn btn-outline">Cancel</button>
      <p id="error" class="form-error" role="alert" hidden></p>`;
    case "sign-out":
      return `<p id="sign-out" data-mode="sign-out" role="status">Signing you out of every LifeSmart tool…</p>`;
    case "error":
      return `<p class="lead">${esc(opts.errorBody ?? "Please try again.")}</p>
      ${opts.errorAction ? `<a class="btn btn-primary" href="${esc(opts.errorAction.href)}">${esc(opts.errorAction.label)}</a>` : ""}
      <p class="switch"><a href="/sign-in">Sign in</a> · <a href="https://lifesmartfinance.com/contact">Contact LifeSmart</a></p>`;
    case "account":
      return accountBody(opts);
    case "admin":
      return adminBody();
  }
}

function accountBody(opts: PageOptions): string {
  const verify = opts.emailVerified
    ? `<span class="badge ok">Confirmed</span>`
    : `<span class="badge warn">Not confirmed</span>`;
  return `
  ${opts.notice ? `<p class="notice" role="status">${esc(opts.notice)}</p>` : ""}
  <section aria-labelledby="h-profile" class="card-section">
    <h2 id="h-profile">Profile</h2>
    <form id="name-form" class="inline-form" novalidate>
      ${field({ name: "name", label: "Name", autocomplete: "name", value: opts.name })}
      <button type="submit" class="btn btn-secondary">Save name</button>
      <p class="form-status" role="status"></p>
    </form>
    ${
      staffSummary({ jobTitle: opts.jobTitle ?? null, employeeType: opts.employeeType ?? null })
        ? `<p class="hint" id="staff-profile">${esc(staffSummary({ jobTitle: opts.jobTitle ?? null, employeeType: opts.employeeType ?? null }))}</p>`
        : `<p class="hint" id="staff-profile">Your job title and employee type are set by LifeSmart staff.</p>`
    }
    ${
      opts.roleNames?.length
        ? `<p class="hint">Roles: ${esc(opts.roleNames.join(", "))}</p>`
        : ""
    }
    ${
      opts.permissions?.length
        ? `<details id="effective-permissions"><summary>Effective permissions (${opts.permissions.length})</summary><ul class="perm-list">${opts.permissions.map((k) => `<li><code>${esc(k)}</code></li>`).join("")}</ul></details>`
        : ""
    }
  </section>
  <section aria-labelledby="h-email" class="card-section">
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
  <section aria-labelledby="h-password" class="card-section">
    <h2 id="h-password">Password</h2>
    <div id="password-change" hidden>
      <details><summary>Change password</summary>
      <form id="password-form" class="inline-form" novalidate>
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
  ${
    opts.google
      ? `<section aria-labelledby="h-connected" class="card-section">
    <h2 id="h-connected">Connected accounts</h2>
    <div class="row"><span>Google</span><span id="google-status" class="muted">Checking…</span><button id="google-link" type="button" class="btn btn-outline btn-small" hidden>Connect</button><button id="google-unlink" type="button" class="btn btn-outline btn-small" hidden>Disconnect</button></div>
    <p class="form-status" id="google-msg" role="status"></p>
  </section>`
      : ""
  }
  <section aria-labelledby="h-apps" class="card-section">
    <h2 id="h-apps">LifeSmart apps you use</h2>
    <ul id="apps" class="list"><li class="muted">Loading…</li></ul>
  </section>
  <section aria-labelledby="h-sessions" class="card-section">
    <h2 id="h-sessions">Where you're signed in</h2>
    <ul id="sessions" class="list"><li class="muted">Loading…</li></ul>
    <button id="sign-out-everywhere" type="button" class="btn btn-outline">Sign out everywhere</button>
    <p class="form-status" role="status"></p>
  </section>
  <section aria-labelledby="h-delete" class="card-section danger">
    <h2 id="h-delete">Delete account</h2>
    <details><summary>Delete my LifeSmart account</summary>
    <form id="delete-form" class="inline-form" novalidate>
      <p>This deletes your LifeSmart sign-in. Data inside each app (for example your Net Worth Tool or Buzzer data) stays with that app; contact LifeSmart to remove it.</p>
      <div id="delete-password" hidden>${passwordField({ name: "deletePassword", label: "Your password", autocomplete: "current-password" })}</div>
      ${field({ name: "confirm", label: "Type DELETE to confirm", autocomplete: "off" })}
      <button type="submit" class="btn btn-danger">Delete account</button>
      <p class="form-status" role="status"></p>
    </form></details>
  </section>
  <p class="switch">${opts.isAdmin ? `<a href="/admin">Admin</a> · ` : ""}<a href="https://home.lifesmartfinance.com">LifeSmart Home</a> · <a href="/sign-out">Sign out</a></p>`;
}

function adminBody(): string {
  return `
  <nav class="tabs" aria-label="Admin sections">
    <a href="#invites" data-can="invitesView">Invites</a><a href="#users" data-can="usersView">Users</a><a href="#roles" data-can="rolesManage">Roles</a><a href="#emails" data-can="emailsView">Email log</a><a href="#domains" data-can="domains">Allowed domains</a><a href="#audit" data-can="audit">Audit log</a><a href="/">My account</a>
  </nav>
  <p id="admin-status" class="notice" role="status" hidden></p>
  <section id="invites" aria-labelledby="h-invites" class="card-section">
    <h2 id="h-invites">Invite someone</h2>
    <form id="invite-form" class="grid-form" novalidate>
      ${field({ name: "inviteEmail", label: "Email", type: "email", autocomplete: "off" })}
      ${field({ name: "inviteName", label: "Name (optional)", autocomplete: "off", required: false })}
      ${field({ name: "inviteTitle", label: "Job title (optional)", autocomplete: "off", required: false })}
      ${employeeTypeField("inviteType", false)}
      <fieldset id="invite-roles-field"><legend>Roles</legend><div id="invite-roles" class="role-checks muted">Loading roles…</div></fieldset>
      <button type="submit" class="btn btn-primary">Send invite</button>
    </form>
    <p class="hint small">They get a branded email with a link that works for 7 days. Resending makes a new link and stops the old one.</p>
    <div class="table-wrap"><table><caption class="sr">Invites</caption><thead><tr><th scope="col">Email</th><th scope="col">Title</th><th scope="col">Type</th><th scope="col">Status</th><th scope="col">Sent</th><th scope="col">Expires</th><th scope="col"><span class="sr">Actions</span></th></tr></thead><tbody id="invite-rows"><tr><td colspan="7" class="muted">Loading…</td></tr></tbody></table></div>
  </section>
  <section id="users" aria-labelledby="h-users" class="card-section">
    <h2 id="h-users">Users</h2>
    <form id="user-search" class="grid-form" role="search">
      ${field({ name: "q", label: "Search by email", type: "search", autocomplete: "off", required: false })}
      <button type="submit" class="btn btn-secondary">Search</button>
    </form>
    <div class="table-wrap"><table><caption class="sr">Users</caption><thead><tr><th scope="col">Email</th><th scope="col">Name</th><th scope="col">Job title</th><th scope="col">Type</th><th scope="col">Roles</th><th scope="col">Status</th><th scope="col">Joined</th><th scope="col"><span class="sr">Actions</span></th></tr></thead><tbody id="user-rows"><tr><td colspan="8" class="muted">Loading…</td></tr></tbody></table></div>
  </section>
  <section id="roles" aria-labelledby="h-roles" class="card-section">
    <h2 id="h-roles">Roles</h2>
    <p class="hint">Custom roles with a permission checklist, grouped by app. A person can have more than one role. Per-person grants and denials (deny wins) are edited on each user. The Admin role always has every permission and maps to the legacy admin flag.</p>
    <form id="role-form" class="grid-form" novalidate>
      ${field({ name: "roleName", label: "New role name", autocomplete: "off" })}
      ${field({ name: "roleDescription", label: "Description (optional)", autocomplete: "off", required: false })}
      <button type="submit" class="btn btn-secondary">Create role</button>
    </form>
    <div id="role-cards"><p class="muted">Loading…</p></div>
  </section>
  <section id="emails" aria-labelledby="h-emails" class="card-section">
    <h2 id="h-emails">Email log</h2>
    <p class="hint">Every email this site sends (invites, confirmation, password reset). Status updates from Resend, or use Refresh.</p>
    <p><button type="button" id="refresh-emails" class="btn btn-secondary">Refresh statuses</button></p>
    <div class="table-wrap"><table><caption class="sr">Emails</caption><thead><tr><th scope="col">When</th><th scope="col">To</th><th scope="col">Template</th><th scope="col">Subject</th><th scope="col">Status</th><th scope="col">Resend ID</th><th scope="col"><span class="sr">Actions</span></th></tr></thead><tbody id="email-rows"><tr><td colspan="7" class="muted">Loading…</td></tr></tbody></table></div>
  </section>
  <section id="domains" aria-labelledby="h-domains" class="card-section">
    <h2 id="h-domains">Allowed email domains</h2>
    <p class="hint">Anyone with an email at these domains can create an account without an invite. Leave empty to keep sign-up invite-only.</p>
    <form id="domain-form" class="grid-form" novalidate>
      ${field({ name: "domain", label: "Domain", autocomplete: "off", hint: "e.g. school.org.uk" })}
      ${field({ name: "note", label: "Note (optional)", autocomplete: "off", required: false })}
      <button type="submit" class="btn btn-secondary">Add domain</button>
    </form>
    <ul id="domain-rows" class="list"><li class="muted">Loading…</li></ul>
  </section>
  <section id="audit" aria-labelledby="h-audit" class="card-section">
    <h2 id="h-audit">Audit log</h2>
    <div class="table-wrap"><table><caption class="sr">Recent admin actions</caption><thead><tr><th scope="col">When</th><th scope="col">Who</th><th scope="col">Action</th><th scope="col">Target</th></tr></thead><tbody id="audit-rows"><tr><td colspan="4" class="muted">Loading…</td></tr></tbody></table></div>
  </section>`;
}

const CSS = `
@font-face{font-family:"Hanken Grotesk";src:url(/assets/fonts/hanken-grotesk-400.woff2) format("woff2");font-weight:400;font-display:swap}
@font-face{font-family:"Schibsted Grotesk";src:url(/assets/fonts/schibsted-grotesk-700.woff2) format("woff2");font-weight:700;font-display:swap}
@font-face{font-family:"Boldonse";src:url(/assets/fonts/boldonse-400.woff2) format("woff2");font-weight:400;font-display:swap}
:root{color-scheme:light dark;
  --bg:#faf7f3;--surface:#ffffff;--ink:#06081a;--muted:#4f5368;--line:#ddd8d0;
  --primary:#1fcb6a;--primary-ink:#06081a;--link:#14616e;--focus:#14616e;
  --ok:#08783a;--ok-bg:#e9f7f0;--warn:#a63f1c;--warn-bg:#fdeee8;--error:#a63f1c;--note-bg:#e9f7f0;
  --shadow:0 1px 2px rgb(9 18 35 / .04),0 8px 24px -12px rgb(9 18 35 / .12);
  --radius:1.375rem;--pill:999px;
  --ease-out:cubic-bezier(.22,1,.36,1);--ease-quick:cubic-bezier(.16,1,.3,1);
  --duration-fast:180ms;--duration-base:420ms;
  --sans:"Hanken Grotesk",system-ui,-apple-system,"Segoe UI",sans-serif;
  --ui:"Schibsted Grotesk","Hanken Grotesk",system-ui,sans-serif;
  --display:"Boldonse",Impact,sans-serif}
@media (prefers-color-scheme:dark){:root{
  --bg:#06081a;--surface:#0d1130;--ink:#faf7f3;--muted:#a9bcc6;--line:#24324a;
  --primary:#27df79;--primary-ink:#06081a;--link:#86d0ac;--focus:#27df79;
  --ok:#86d0ac;--ok-bg:#10301f;--warn:#ff8a6b;--warn-bg:#3a1a12;--error:#ff8a6b;--note-bg:#161b45;
  --shadow:0 18px 40px -24px rgb(0 0 0 / .8)}}
*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;min-height:100vh;background:var(--bg);color:var(--ink);font:17px/1.55 var(--sans);display:flex;flex-direction:column;align-items:center}
.skip{position:absolute;left:-999px}.skip:focus{left:12px;top:12px;background:var(--surface);padding:8px 12px;border-radius:8px;z-index:9}
header.top{width:min(100%,1120px);padding:20px 20px 0;display:flex;align-items:center;justify-content:space-between}
.wordmark{font-family:var(--display);font-size:1.35rem;letter-spacing:-.01em;color:var(--ink);text-decoration:none}
.wordmark span{font-family:var(--ui);font-size:.8rem;letter-spacing:.12em;text-transform:uppercase;color:var(--muted);margin-left:.6rem;vertical-align:middle}
@keyframes ls-page-enter{from{opacity:0;transform:translateY(16px)}to{opacity:1;transform:translateY(0)}}
@keyframes ls-skeleton{50%{opacity:.45}}
main{width:min(460px,calc(100% - 32px));margin:24px 0 32px;background:var(--surface);border:1px solid var(--line);border-radius:var(--radius);padding:clamp(22px,5vw,36px);box-shadow:var(--shadow);animation:ls-page-enter var(--duration-base) var(--ease-out) both}
main.wide{width:min(1080px,calc(100% - 32px))}
main.wide-ish{width:min(640px,calc(100% - 32px))}
h1{font-family:var(--ui);font-weight:700;font-size:clamp(1.45rem,1.2rem + 1vw,1.85rem);line-height:1.15;letter-spacing:-.02em;margin:0 0 6px}
h2{font-family:var(--ui);font-size:1.1rem;margin:0 0 12px}
.lead{color:var(--muted);margin:0 0 20px}
.field{margin:0 0 16px}
label{display:block;font-family:var(--ui);font-weight:700;font-size:.95rem;margin-bottom:6px}
input[type=text],input[type=email],input[type=password],input[type=search],input:not([type]),select{display:block;width:100%;min-height:48px;padding:12px 14px;font:inherit;color:var(--ink);background:var(--surface);border:1.5px solid var(--line);border-radius:12px}
input[readonly]{background:var(--bg);color:var(--muted)}
input[aria-invalid=true]{border-color:var(--error)}
:focus-visible{outline:3px solid var(--focus);outline-offset:2px;border-radius:6px}
input:focus-visible{outline-offset:0}
.pw{position:relative}.pw input{padding-right:84px}
.reveal{position:absolute;right:6px;top:50%;transform:translateY(-50%);min-height:36px;padding:4px 12px;border-radius:var(--pill);border:1px solid var(--line);background:var(--bg);color:var(--ink);font:700 .85rem var(--ui);cursor:pointer}
.hint{color:var(--muted);font-size:.88rem;margin:6px 0 0}.hint:empty{display:none}
.small{font-size:.85rem}
.field-error,.form-error{color:var(--error);font-size:.9rem;margin:6px 0 0;font-weight:600}
.form-error{margin-top:14px}
.check{display:grid;grid-template-columns:24px 1fr;gap:10px;align-items:start}
.check input{width:20px;height:20px;margin:3px 0 0;accent-color:var(--primary)}
.check label{font-family:var(--sans);font-weight:400;margin:0}
.check .field-error{grid-column:2}
.meter{display:flex;align-items:center;gap:10px;margin-top:8px;font-size:.85rem;color:var(--muted)}
.meter .bar{flex:1;height:6px;border-radius:var(--pill);background:var(--line);overflow:hidden}
.meter i{display:block;height:100%;width:0;background:var(--warn);transition:width var(--duration-fast),background var(--duration-fast)}
.meter[data-score="2"] i{background:#d89e00}.meter[data-score="3"] i,.meter[data-score="4"] i{background:var(--ok)}
[hidden]{display:none!important}
.btn{display:inline-flex;align-items:center;justify-content:center;gap:10px;width:100%;min-height:48px;padding:12px 22px;margin-top:8px;font:800 1rem var(--ui);border-radius:var(--pill);border:2px solid transparent;cursor:pointer;text-decoration:none;transition:transform var(--duration-fast) var(--ease-out)}
.btn:hover{transform:translateY(-2px)}
.btn:active{transform:scale(.98)}
.btn-primary{background:var(--primary);color:var(--primary-ink)}
.btn-secondary{background:var(--ink);color:var(--surface)}
.btn-outline{background:transparent;color:var(--ink);border-color:var(--line)}
.btn-danger{background:var(--warn);color:#fff}
.btn-small{width:auto;min-height:36px;padding:6px 14px;font-size:.88rem;margin:0}
.btn[disabled]{opacity:.6;cursor:progress;transform:none}
button.link{background:none;border:0;padding:0;font:inherit;color:var(--link);text-decoration:underline;cursor:pointer}
a{color:var(--link);text-underline-offset:3px}
.or{display:flex;align-items:center;gap:12px;color:var(--muted);font-size:.85rem;margin:18px 0}
.or::before,.or::after{content:"";flex:1;border-top:1px solid var(--line)}
.switch{color:var(--muted);font-size:.95rem;margin:20px 0 0;text-align:center}
.aside{margin:-6px 0 12px;font-size:.92rem;text-align:right}
.notice{background:var(--note-bg);border-radius:14px;padding:12px 14px;margin:0 0 18px;font-size:.95rem}
.tips{color:var(--muted);padding-left:20px;margin:0 0 16px}
.badge{display:inline-block;font:700 .75rem var(--ui);padding:3px 10px;border-radius:var(--pill);vertical-align:middle}
.badge.ok{background:var(--ok-bg);color:var(--ok)}.badge.warn{background:var(--warn-bg);color:var(--warn)}
.card-section{border-top:1px solid var(--line);padding:20px 0 4px}
.card-section:first-of-type{border-top:0;padding-top:4px}
.danger h2{color:var(--warn)}
details summary{cursor:pointer;color:var(--link);font-weight:700;font-family:var(--ui);margin:4px 0 10px}
.inline-form .btn{width:auto}
.form-status{font-size:.9rem;color:var(--muted);margin:8px 0 0}.form-status:empty{display:none}
.list{list-style:none;padding:0;margin:0 0 8px}
.list li{display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between;padding:10px 0;border-bottom:1px solid var(--line)}
.list li:last-child{border-bottom:0}
.muted{color:var(--muted)}
.row{display:flex;gap:12px;align-items:center;flex-wrap:wrap}.row>span:first-child{font-weight:700;min-width:80px}
.tabs{display:flex;flex-wrap:wrap;gap:6px 16px;margin:0 0 18px;font-family:var(--ui);font-weight:700}
.tabs a,.tabs button{transition:color var(--duration-fast) var(--ease-quick),border-color var(--duration-fast) var(--ease-quick),background var(--duration-fast) var(--ease-quick)}
.skeleton{display:block;height:14px;border-radius:var(--pill);background:var(--line);animation:ls-skeleton 1.2s ease-in-out infinite}
.list li,.card-section{transition:transform var(--duration-fast) var(--ease-out)}
.grid-form{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:0 14px;align-items:end}
.grid-form .btn{margin-bottom:16px}
.table-wrap{overflow-x:auto;margin:8px 0 12px}
table{width:100%;border-collapse:collapse;font-size:.92rem}
.role-checks{display:flex;flex-wrap:wrap;gap:8px 16px;margin:8px 0}
.role-checks label{display:flex;gap:6px;align-items:center;font-family:var(--ui);font-weight:600}
.perm-groups{display:grid;gap:10px;margin:8px 0}
.perm-group{border:1px solid var(--border, #ddd);border-radius:10px;padding:8px 12px}
.perm-group h3{margin:0 0 6px;font-size:.95rem}
.perm-list{margin:6px 0 0;padding-left:1.2em}
.role-card{border:1px solid var(--border, #ddd);border-radius:12px;padding:12px 16px;margin:12px 0}
.role-card header{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;justify-content:space-between}
.user-perms{margin:8px 0 0;font-size:.9rem}
.hidden-section{display:none !important}
th,td{text-align:left;padding:10px 8px;border-bottom:1px solid var(--line);vertical-align:middle;white-space:nowrap}
th{font-family:var(--ui);color:var(--muted);font-size:.8rem;text-transform:uppercase;letter-spacing:.06em}
td .btn-small{margin-right:6px}
.sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0)}
footer{color:var(--muted);font-size:.85rem;padding:0 16px 28px;text-align:center}
footer a{color:var(--muted)}
@media (prefers-reduced-motion:reduce){
  :root{--duration-fast:0ms;--duration-base:0ms}
  html{scroll-behavior:auto}
  *,*::before,*::after{animation:none!important}
  .btn:hover,.btn:active,.list li,.card-section{transform:none}
}
`;

export function page(kind: Kind, opts: PageOptions): string {
  const title = kind === "error" && opts.errorTitle ? opts.errorTitle : TITLES[kind];
  const width = kind === "admin" ? "wide" : kind === "account" ? "wide-ish" : "";
  const script = kind === "admin" ? "/assets/admin.js" : "/assets/accounts.js";
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<meta name="theme-color" content="#faf7f3" media="(prefers-color-scheme: light)">
<meta name="theme-color" content="#06081a" media="(prefers-color-scheme: dark)">
<title>${esc(title)} · LifeSmart</title>
<link rel="preload" href="/assets/fonts/hanken-grotesk-400.woff2" as="font" type="font/woff2" crossorigin>
<style>${CSS}</style>
</head>
<body>
<a class="skip" href="#content">Skip to content</a>
<header class="top"><a class="wordmark" href="/">LifeSmart<span>Accounts</span></a></header>
<main id="content" class="${width}" data-redirect="${esc(opts.redirect)}" data-page="${kind}">
  <h1>${esc(title)}</h1>
  ${body(kind, opts)}
</main>
<footer><a href="https://lifesmartfinance.com">lifesmartfinance.com</a> · <a href="${esc(opts.privacyUrl || "https://lifesmartfinance.com/privacy")}">Privacy</a> · <a href="https://lifesmartfinance.com/contact">Help</a> · <span title="${esc(APP_VERSION_TITLE)}">${esc(APP_VERSION_LABEL)}</span></footer>
<script src="${script}" defer></script>
</body>
</html>`;
}

/** Friendly copy for /error?error=CODE (Better Auth and our own codes, any case). */
export function errorCopy(code: string): {
  title: string;
  body: string;
  action?: { label: string; href: string };
} {
  const c = code.toLowerCase();
  if (c === "invite_required" || c === "signup_disabled" || c === "new_user_signup_disabled")
    return {
      title: "You need an invitation",
      body: "LifeSmart accounts are by invitation. Ask your teacher or your LifeSmart contact to invite you, then use the link in the invitation email. If you already have an account, sign in instead.",
      action: { label: "Sign in", href: "/sign-in" },
    };
  if (c === "invite_invalid" || c === "invite_expired")
    return {
      title: "This invitation has expired",
      body: "The link is too old, was replaced by a newer invite, or was already used. Ask whoever invited you to send it again.",
      action: { label: "Sign in", href: "/sign-in" },
    };
  if (c === "banned_user" || c === "banned")
    return {
      title: "This account is disabled",
      body: "Your LifeSmart account has been switched off. Contact LifeSmart if you think this is a mistake.",
    };
  if (c === "invalid_token" || c === "token_expired" || c === "expired_token")
    return {
      title: "This link has expired",
      body: "Email links work for a limited time and only once. Sign in and ask for a new one.",
      action: { label: "Sign in", href: "/sign-in" },
    };
  if (c === "account_not_linked")
    return {
      title: "Sign in with your password first",
      body: "There's already a LifeSmart account with this email. Sign in with your email and password, confirm your email, then connect Google from your account page.",
      action: { label: "Sign in", href: "/sign-in" },
    };
  if (c === "access_denied")
    return {
      title: "Sign-in cancelled",
      body: "You cancelled signing in. You can try again any time.",
      action: { label: "Sign in", href: "/sign-in" },
    };
  return {
    title: "Something went wrong",
    body: "Please try again. If it keeps happening, contact LifeSmart.",
    action: { label: "Back to sign in", href: "/sign-in" },
  };
}
