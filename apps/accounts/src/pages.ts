// Server-rendered pages for accounts.lifesmartfinance.com. Deliberately tiny: no
// framework, one external script (CSP script-src 'self'), LifeSmart colours inline.

type Kind =
  "sign-in" | "sign-up" | "sign-out" | "account" | "consent" | "forgot-password" | "reset-password";

export interface PageOptions {
  redirect: string;
  google: boolean;
  email?: string;
  /** OIDC client id shown on the consent page. */
  client?: string;
  /** Password reset and verification emails are available. */
  mail?: boolean;
  /** Account page: whether the email is verified. */
  emailVerified?: boolean;
  /** Reset page: token from the email link, or an error code. */
  token?: string;
  error?: string;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

const TITLES: Record<Kind, string> = {
  "sign-in": "Sign in to LifeSmart",
  "sign-up": "Create your LifeSmart account",
  "sign-out": "Signing you out",
  account: "Your LifeSmart account",
  consent: "Allow access to your LifeSmart account?",
  "forgot-password": "Reset your password",
  "reset-password": "Choose a new password",
};

export function page(kind: Kind, opts: PageOptions): string {
  const redirectQs = opts.redirect ? `?redirect=${encodeURIComponent(opts.redirect)}` : "";
  let main = "";
  if (kind === "sign-in" || kind === "sign-up") {
    const isUp = kind === "sign-up";
    main = `
      <form id="auth-form" data-mode="${kind}" novalidate>
        ${isUp ? `<label>Name<input name="name" autocomplete="name" required></label>` : ""}
        <label>Email<input name="email" type="email" autocomplete="email" required></label>
        <label>Password<input name="password" type="password" minlength="8"
          autocomplete="${isUp ? "new-password" : "current-password"}" required></label>
        <button type="submit">${isUp ? "Create account" : "Sign in"}</button>
        <p id="error" role="alert" hidden></p>
      </form>
      ${!isUp && opts.mail ? `<p class="switch"><a href="/forgot-password${esc(redirectQs)}">Forgot your password?</a></p>` : ""}
      ${opts.google ? `<button id="google" type="button" class="secondary">Continue with Google</button>` : ""}
      <p class="switch">${
        isUp
          ? `Already have an account? <a href="/sign-in${esc(redirectQs)}">Sign in</a>`
          : `New to LifeSmart? <a href="/sign-up${esc(redirectQs)}">Create an account</a>`
      }</p>
      <p class="hint">One account for every LifeSmart tool. Existing LifeSmart Home users can sign in with their usual email and password.</p>`;
  } else if (kind === "forgot-password") {
    main = `<form id="forgot-form" novalidate>
        <label>Email<input name="email" type="email" autocomplete="email" required></label>
        <button type="submit">Email me a reset link</button>
        <p id="error" role="alert" hidden></p>
      </form>
      <p id="sent" hidden>If that email has a LifeSmart account, a reset link is on its way. It works for one hour.</p>
      <p class="switch"><a href="/sign-in${esc(redirectQs)}">Back to sign in</a></p>`;
  } else if (kind === "reset-password") {
    main = opts.token
      ? `<form id="reset-form" data-token="${esc(opts.token)}" novalidate>
        <label>New password<input name="password" type="password" minlength="8" autocomplete="new-password" required></label>
        <button type="submit">Save password</button>
        <p id="error" role="alert" hidden></p>
      </form>
      <p id="done" hidden>Password changed. <a href="/sign-in">Sign in</a> with your new password.</p>`
      : `<p>That reset link has expired or was already used.</p>
      <p><a href="/forgot-password">Send a new link</a></p>`;
  } else if (kind === "consent") {
    main = `<p>The app <strong>${esc(opts.client ?? "")}</strong> wants to sign you in with your LifeSmart account and see your name and email.</p>
      <button id="consent-allow" type="button">Allow</button>
      <button id="consent-deny" type="button" class="secondary">Cancel</button>
      <p id="error" role="alert" hidden></p>`;
  } else if (kind === "sign-out") {
    main = `<p id="sign-out" data-mode="sign-out">Signing you out of every LifeSmart tool…</p>`;
  } else {
    const verify =
      opts.mail && !opts.emailVerified
        ? `<p id="verify" data-email="${esc(opts.email ?? "")}">Your email isn't confirmed yet. <button id="resend-verification" type="button" class="secondary">Send confirmation email</button></p>
      <p id="verify-sent" hidden>Check your inbox for the confirmation link.</p>`
        : "";
    main = `<p>Signed in as <strong>${esc(opts.email ?? "")}</strong>${opts.emailVerified ? " (confirmed)" : ""}.</p>
      ${verify}
      <p><a href="https://home.lifesmartfinance.com">Go to LifeSmart Home</a></p>
      <p><a href="/sign-out">Sign out</a></p>`;
  }
  return `<!doctype html>
<html lang="en-GB">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${esc(TITLES[kind])}</title>
<style>
  :root { --brand:#5a2fd6; --ink:#1d1b2c; --muted:#5d5a72; --bg:#f6f4ff; }
  * { box-sizing:border-box }
  body { margin:0; min-height:100vh; display:grid; place-items:center; background:var(--bg);
    font:16px/1.5 system-ui,-apple-system,"Segoe UI",sans-serif; color:var(--ink) }
  main { width:min(420px,92vw); background:#fff; border-radius:16px; padding:32px;
    box-shadow:0 8px 32px rgba(40,20,120,.12) }
  h1 { font-size:1.4rem; margin:0 0 20px }
  label { display:block; font-weight:600; margin-bottom:14px }
  input { display:block; width:100%; margin-top:6px; padding:10px 12px; font:inherit;
    border:1px solid #cfcae6; border-radius:10px }
  button { width:100%; padding:12px; font:inherit; font-weight:700; border:0; border-radius:10px;
    background:var(--brand); color:#fff; cursor:pointer; margin-top:6px }
  button.secondary { background:#fff; color:var(--ink); border:1px solid #cfcae6; margin-top:12px }
  button[disabled] { opacity:.6; cursor:wait }
  #error { color:#b3261e; margin:12px 0 0 }
  .switch, .hint { color:var(--muted); font-size:.92rem }
  a { color:var(--brand) }
</style>
</head>
<body>
<main data-redirect="${esc(opts.redirect)}">
  <h1>${esc(TITLES[kind])}</h1>
  ${main}
</main>
<script src="/assets/accounts.js" defer></script>
</body>
</html>`;
}

/** Browser script for the pages above (served at /assets/accounts.js). */
export const CLIENT_JS = `"use strict";
(function () {
  var root = document.querySelector("main");
  var redirect = (root && root.getAttribute("data-redirect")) || "/";
  var form = document.getElementById("auth-form");
  var errorEl = document.getElementById("error");

  // OIDC: when /api/auth/oauth2/authorize sent the user here, the page query carries a
  // signed authorization request. Pass it back on sign-in so Better Auth continues the flow.
  function signedOAuthQuery() {
    var params = new URLSearchParams(window.location.search);
    if (!params.has("sig")) return "";
    var names = params.getAll("ba_param");
    if (!names.length) return "";
    var out = new URLSearchParams();
    params.forEach(function (value, key) {
      if (key === "sig" || key === "ba_param" || names.indexOf(key) !== -1) out.append(key, value);
    });
    return out.toString();
  }
  var oauthQuery = signedOAuthQuery();
  function withOAuth(body) {
    if (oauthQuery) body.oauth_query = oauthQuery;
    return body;
  }
  function follow(res) {
    return res.json().catch(function () { return null; }).then(function (data) {
      window.location.assign(data && data.url && (data.redirect || oauthQuery) ? data.url : redirect);
    });
  }
  if (oauthQuery) {
    // Keep the authorization request when switching between sign-in and sign-up.
    Array.prototype.forEach.call(document.querySelectorAll(".switch a"), function (a) {
      a.setAttribute("href", a.getAttribute("href").split("?")[0] + window.location.search);
    });
  }

  function post(path, body) {
    return fetch(path, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {})
    });
  }
  function showError(message) {
    if (!errorEl) return;
    errorEl.textContent = message;
    errorEl.hidden = false;
  }
  function messageFor(res, data) {
    if (res.status === 401) return "That email and password don't match.";
    if (res.status === 429) return "Too many attempts. Wait a minute and try again.";
    if (data && data.code === "USER_ALREADY_EXISTS") return "That email already has an account. Sign in instead.";
    if (data && data.code === "PASSWORD_TOO_SHORT") return "Use at least 8 characters for your password.";
    return (data && data.message) || "Something went wrong. Please try again.";
  }

  if (form) {
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      var mode = form.getAttribute("data-mode");
      var fd = new FormData(form);
      var email = String(fd.get("email") || "").trim();
      var password = String(fd.get("password") || "");
      var name = String(fd.get("name") || "").trim();
      if (!email || password.length < 8) {
        showError("Enter your email and a password of at least 8 characters.");
        return;
      }
      var button = form.querySelector("button[type=submit]");
      button.disabled = true;
      var req = mode === "sign-up"
        ? post("/api/auth/sign-up/email", withOAuth({ email: email, password: password, name: name || email.split("@")[0] }))
        : post("/api/auth/sign-in/email", withOAuth({ email: email, password: password }));
      req.then(function (res) {
        if (res.ok) return follow(res);
        return res.json().catch(function () { return null; }).then(function (data) {
          showError(messageFor(res, data));
          button.disabled = false;
        });
      }).catch(function () {
        showError("Network error. Check your connection and try again.");
        button.disabled = false;
      });
    });
  }

  var google = document.getElementById("google");
  if (google) {
    google.addEventListener("click", function () {
      google.disabled = true;
      post("/api/auth/sign-in/social", withOAuth({ provider: "google", callbackURL: redirect }))
        .then(function (res) { return res.json(); })
        .then(function (data) {
          if (data && data.url) window.location.assign(data.url);
          else { google.disabled = false; showError("Google sign-in is unavailable right now."); }
        })
        .catch(function () { google.disabled = false; showError("Google sign-in is unavailable right now."); });
    });
  }

  function consent(accept) {
    post("/api/auth/oauth2/consent", { accept: accept, oauth_query: oauthQuery })
      .then(function (res) { return res.json().catch(function () { return null; }); })
      .then(function (data) {
        var url = data && (data.url || data.redirect_uri || data.redirectURI);
        if (url) window.location.assign(url);
        else showError("Something went wrong. Please try again.");
      })
      .catch(function () { showError("Network error. Check your connection and try again."); });
  }
  var allow = document.getElementById("consent-allow");
  var deny = document.getElementById("consent-deny");
  if (allow) allow.addEventListener("click", function () { consent(true); });
  if (deny) deny.addEventListener("click", function () { consent(false); });

  var forgot = document.getElementById("forgot-form");
  if (forgot) {
    forgot.addEventListener("submit", function (event) {
      event.preventDefault();
      var email = String(new FormData(forgot).get("email") || "").trim();
      if (!email) { showError("Enter your email."); return; }
      post("/api/auth/request-password-reset", { email: email, redirectTo: window.location.origin + "/reset-password" })
        .then(function (res) {
          if (res.status === 429) { showError("Too many attempts. Wait a minute and try again."); return; }
          forgot.hidden = true;
          document.getElementById("sent").hidden = false;
        })
        .catch(function () { showError("Network error. Check your connection and try again."); });
    });
  }
  var reset = document.getElementById("reset-form");
  if (reset) {
    reset.addEventListener("submit", function (event) {
      event.preventDefault();
      var password = String(new FormData(reset).get("password") || "");
      if (password.length < 8) { showError("Use at least 8 characters for your password."); return; }
      post("/api/auth/reset-password", { newPassword: password, token: reset.getAttribute("data-token") })
        .then(function (res) {
          if (res.ok) { reset.hidden = true; document.getElementById("done").hidden = false; return; }
          showError(res.status === 400 ? "That reset link has expired. Request a new one." : "Something went wrong. Please try again.");
        })
        .catch(function () { showError("Network error. Check your connection and try again."); });
    });
  }
  var resend = document.getElementById("resend-verification");
  if (resend) {
    resend.addEventListener("click", function () {
      resend.disabled = true;
      var email = document.getElementById("verify").getAttribute("data-email");
      post("/api/auth/send-verification-email", { email: email, callbackURL: "/" })
        .then(function () { document.getElementById("verify-sent").hidden = false; })
        .catch(function () { resend.disabled = false; });
    });
  }

  if (document.getElementById("sign-out")) {
    post("/api/auth/sign-out").finally(function () { window.location.assign(redirect); });
  }
})();
`;
