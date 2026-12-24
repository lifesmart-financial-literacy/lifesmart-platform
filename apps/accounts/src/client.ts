// Browser scripts for the accounts pages, served at /assets/accounts.js and /assets/admin.js.
// Plain ES2017 (no build step); keep them free of backticks and "${" (String.raw templates).

export const ACCOUNT_JS = String.raw`"use strict";
(function () {
  var root = document.querySelector("main");
  var pageKind = root ? root.getAttribute("data-page") : "";
  var redirect = (root && root.getAttribute("data-redirect")) || "/";

  // ---------- helpers
  function $(id) { return document.getElementById(id); }
  function post(path, body, headers) {
    var h = { "content-type": "application/json" };
    if (headers) for (var k in headers) h[k] = headers[k];
    return fetch(path, { method: "POST", credentials: "include", headers: h, body: JSON.stringify(body || {}) });
  }
  function patch(path, body) {
    return fetch(path, {
      method: "PATCH",
      credentials: "include",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body || {}),
    });
  }
  function getJson(path) {
    return fetch(path, { credentials: "include" }).then(function (r) { return r.ok ? r.json() : null; });
  }
  function readJson(res) { return res.json().catch(function () { return null; }); }
  function showError(message, el) {
    var target = el || $("error");
    if (!target) return;
    target.textContent = message;
    target.hidden = false;
  }
  function clearErrors(form) {
    Array.prototype.forEach.call(form.querySelectorAll(".field-error"), function (e) { e.hidden = true; e.textContent = ""; });
    Array.prototype.forEach.call(form.querySelectorAll(".field-ok"), function (e) { e.hidden = true; e.textContent = ""; });
    Array.prototype.forEach.call(form.querySelectorAll("[aria-invalid]"), function (e) { e.removeAttribute("aria-invalid"); });
    var err = form.querySelector(".form-error"); if (err) err.hidden = true;
  }
  function fieldError(form, name, message) {
    var input = form.querySelector("[name=" + name + "]");
    var err = $("f-" + name + "-err");
    hideFieldOk(name);
    if (input) input.setAttribute("aria-invalid", "true");
    if (err) { err.textContent = message; err.hidden = false; }
    return input;
  }
  function status(form, message) {
    var s = form.querySelector(".form-status") || (form.parentNode && form.parentNode.querySelector(".form-status"));
    if (s) s.textContent = message;
  }
  var EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  var NETWORK = "Network error. Check your connection and try again.";
  function focusField(el) {
    if (!el) return;
    el.focus();
    if (el.scrollIntoView) {
      try { el.scrollIntoView({ block: "center" }); } catch (e) { el.scrollIntoView(true); }
    }
  }
  function hideFieldOk(name) {
    var ok = $("f-" + name + "-ok");
    if (ok) { ok.hidden = true; ok.textContent = ""; }
  }
  function fieldOk(form, name, message) {
    var input = form.querySelector("[name=" + name + "]");
    var err = $("f-" + name + "-err");
    var ok = $("f-" + name + "-ok");
    if (input) input.setAttribute("aria-invalid", "false");
    if (err) { err.textContent = ""; err.hidden = true; }
    if (ok) {
      if (message) { ok.textContent = message; ok.hidden = false; }
      else { ok.textContent = ""; ok.hidden = true; }
    }
  }
  function setBusy(btn, busy) {
    if (!btn) return;
    if (busy) {
      if (!btn.getAttribute("data-idle")) btn.setAttribute("data-idle", btn.textContent);
      btn.disabled = true;
      btn.setAttribute("aria-busy", "true");
      btn.textContent = "Please wait…";
    } else {
      btn.disabled = false;
      btn.removeAttribute("aria-busy");
      btn.textContent = btn.getAttribute("data-idle") || btn.textContent;
    }
  }
  function bindKeyboardInset() {
    var vv = window.visualViewport;
    if (!vv) return;
    function sync() {
      var inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
      document.documentElement.style.setProperty("--kb", inset + "px");
    }
    vv.addEventListener("resize", sync);
    vv.addEventListener("scroll", sync);
    window.addEventListener("focusin", sync);
    sync();
  }
  bindKeyboardInset();
  function validateNamed(form, name) {
    var input = form.querySelector("[name=" + name + "]");
    if (!input) return true;
    var mode = form.getAttribute("data-mode") || "";
    var v = String(input.type === "checkbox" ? (input.checked ? "1" : "") : (input.value || "")).trim();
    var raw = String(input.value || "");
    if (name === "email" || name === "newEmail") {
      if (!EMAIL.test(v)) { fieldError(form, name, "Enter an email address like name@example.com."); return false; }
      fieldOk(form, name, "Email looks right.");
      return true;
    }
    if (name === "name") {
      if (!v) { fieldError(form, name, "Enter your name."); return false; }
      fieldOk(form, name, "Name looks good.");
      return true;
    }
    if (name === "password" || name === "newPassword") {
      if (mode === "sign-in" && name === "password") {
        if (!raw) { fieldError(form, name, "Enter your password."); return false; }
        fieldOk(form, name, "");
        return true;
      }
      if (!checkNewPassword(form, name)) return false;
      fieldOk(form, name, "Password is strong enough.");
      return true;
    }
    if (name === "currentPassword") {
      if (!raw) { fieldError(form, name, "Enter your current password."); return false; }
      fieldOk(form, name, "");
      return true;
    }
    if (name === "consent") {
      if (!input.checked) { fieldError(form, name, "Please agree to continue."); return false; }
      fieldOk(form, name, "");
      return true;
    }
    return true;
  }
  function bindLiveValidation(form) {
    if (!form || form.getAttribute("data-live-val")) return;
    form.setAttribute("data-live-val", "1");
    form.addEventListener("blur", function (ev) {
      var t = ev.target;
      if (!t || !t.name) return;
      if (" email name password consent newEmail newPassword currentPassword ".indexOf(" " + t.name + " ") === -1) return;
      validateNamed(form, t.name);
    }, true);
    form.addEventListener("input", function (e) {
      var t = e.target; if (!t || !t.name) return;
      t.removeAttribute("aria-invalid");
      var err = $("f-" + t.name + "-err"); if (err) err.hidden = true;
      var v = String(t.value || "").trim();
      if (t.name === "email" && EMAIL.test(v)) fieldOk(form, t.name, "Email looks right.");
      else if (t.name === "name" && v) fieldOk(form, t.name, "Name looks good.");
      else if ((t.name === "password" || t.name === "newPassword") && form.getAttribute("data-mode") !== "sign-in" && v.length >= 8 && strength(v, extraWords(form)) >= 2) fieldOk(form, t.name, "Password is strong enough.");
      else hideFieldOk(t.name);
    });
    form.addEventListener("change", function (e) {
      var t = e.target;
      if (t && t.name === "consent") validateNamed(form, "consent");
    });
  }

  (function bindTooltips() {
    var tip = document.createElement("div");
    tip.className = "ls-tip";
    tip.setAttribute("role", "tooltip");
    document.body.appendChild(tip);
    var timer = null;
    var current = null;
    function hide() {
      if (timer) { clearTimeout(timer); timer = null; }
      tip.style.transform = "translate(-9999px,-9999px)";
      current = null;
    }
    function place(el) {
      var text = el.getAttribute("data-tooltip");
      if (!text) return;
      tip.textContent = text;
      var r = el.getBoundingClientRect();
      var x = Math.round(r.left + r.width / 2 - tip.offsetWidth / 2);
      var y = Math.round(r.bottom + 8);
      if (x < 8) x = 8;
      if (x + tip.offsetWidth > window.innerWidth - 8) x = window.innerWidth - tip.offsetWidth - 8;
      if (y + tip.offsetHeight > window.innerHeight - 8) y = Math.round(r.top - tip.offsetHeight - 8);
      tip.style.transform = "translate(" + x + "px," + y + "px)";
    }
    document.addEventListener("pointerover", function (e) {
      var el = e.target && e.target.closest ? e.target.closest("[data-tooltip]") : null;
      if (!el || el === current) return;
      hide();
      current = el;
      timer = setTimeout(function () { place(el); }, 1500);
    });
    document.addEventListener("pointerout", function (e) {
      var el = e.target && e.target.closest ? e.target.closest("[data-tooltip]") : null;
      if (el && current === el) hide();
    });
    document.addEventListener("focusin", function (e) {
      var el = e.target && e.target.closest ? e.target.closest("[data-tooltip]") : null;
      if (!el) return;
      hide();
      current = el;
      place(el);
    });
    document.addEventListener("focusout", hide);
  })();

  // Consent-gated GA4 when the suite helper loaded. First-party events are recorded server-side.
  function trackEvent(name, params) {
    try {
      if (window.lsAnalytics && typeof window.lsAnalytics.track === "function") {
        window.lsAnalytics.track(name, params || {});
      }
    } catch (e) { /* never block UX */ }
  }

  // ---------- show password + strength meter
  Array.prototype.forEach.call(document.querySelectorAll(".reveal"), function (btn) {
    btn.addEventListener("click", function () {
      var input = $(btn.getAttribute("aria-controls"));
      var show = input.type === "password";
      input.type = show ? "text" : "password";
      btn.textContent = show ? "Hide" : "Show";
      btn.setAttribute("aria-pressed", String(show));
      btn.setAttribute("aria-label", show ? "Hide password" : "Show password");
    });
  });
  var COMMON = /^(password|passw0rd|qwerty|letmein|welcome|iloveyou|lifesmart|monkey|dragon|football|abc123|admin|12345678|123456789|1234567890|11111111|00000000)/i;
  function strength(pw, extra) {
    if (!pw || pw.length < 8) return 0;
    var s = 0;
    if (pw.length >= 10) s++;
    if (pw.length >= 14) s++;
    var classes = [/[a-z]/, /[A-Z]/, /[0-9]/, /[^A-Za-z0-9]/].filter(function (r) { return r.test(pw); }).length;
    if (classes >= 2) s++;
    if (classes >= 3) s++;
    var lower = pw.toLowerCase();
    var weak = COMMON.test(pw) || /^(.)\1+$/.test(pw) || /^(0123|1234|abcd)/i.test(pw);
    (extra || []).forEach(function (w) { if (w && w.length >= 3 && lower.indexOf(w.toLowerCase()) !== -1) weak = true; });
    if (weak) s = Math.min(s, 1);
    return Math.max(1, Math.min(4, s));
  }
  var LABELS = ["Use 8 or more characters", "Weak: add more words or characters", "Okay", "Strong", "Very strong"];
  function extraWords(form) {
    var out = [];
    ["email", "name"].forEach(function (n) {
      var i = form && form.querySelector("[name=" + n + "]");
      if (i && i.value) out = out.concat(i.value.split(/[@.\s]+/));
    });
    return out;
  }
  Array.prototype.forEach.call(document.querySelectorAll("[data-meter]"), function (input) {
    var meter = $(input.getAttribute("data-meter"));
    function update() {
      var sc = strength(input.value, extraWords(input.form));
      meter.setAttribute("data-score", String(sc));
      meter.querySelector("i").style.width = (sc * 25) + "%";
      meter.querySelector(".label").textContent = LABELS[sc];
    }
    input.addEventListener("input", update);
  });
  function checkNewPassword(form, name) {
    var input = form.querySelector("[name=" + name + "]");
    var pw = input ? input.value : "";
    if (pw.length < 8) { fieldError(form, name, "Use at least 8 characters."); return false; }
    if (strength(pw, extraWords(form)) < 2) { fieldError(form, name, "That password is easy to guess. Add more words or characters."); return false; }
    return true;
  }

  // ---------- OIDC: keep the signed authorization request across sign-in / sign-up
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
  function withOAuth(body) { if (oauthQuery) body.oauth_query = oauthQuery; return body; }
  function continuation(data) {
    return data && data.url && (data.redirect || oauthQuery) ? data.url : redirect;
  }
  if (oauthQuery) {
    Array.prototype.forEach.call(document.querySelectorAll(".switch a, .aside a"), function (a) {
      a.setAttribute("href", a.getAttribute("href").split("?")[0] + window.location.search);
    });
  }

  function messageFor(res, data) {
    var code = data && data.code;
    if (code === "INVITE_REQUIRED") return "LifeSmart accounts are by invitation. Use the link in your invitation email, or ask for an invite.";
    if (code === "INVITE_INVALID") return "This invitation link has expired or was already used. Ask for a new invite.";
    if (code === "BANNED_USER") return "This account has been disabled. Contact LifeSmart if you think this is a mistake.";
    if (code === "USER_ALREADY_EXISTS" || code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL") return "That email already has an account. Sign in instead.";
    if (code === "PASSWORD_TOO_SHORT") return "Use at least 8 characters for your password.";
    if (code === "INVALID_EMAIL_OR_PASSWORD" || res.status === 401) return "That email and password don't match.";
    if (res.status === 429) return "Too many attempts. Wait a minute and try again.";
    return (data && data.message) || "Something went wrong. Please try again.";
  }

  // ---------- sign in / sign up / invite
  var form = $("auth-form");
  if (form) {
    bindLiveValidation(form);
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      if (form.getAttribute("data-submitting")) return;
      clearErrors(form);
      var mode = form.getAttribute("data-mode");
      var first = null;
      if (mode !== "sign-in" && !validateNamed(form, "name")) first = first || form.querySelector("[name=name]");
      if (!validateNamed(form, "email")) first = first || form.querySelector("[name=email]");
      if (!validateNamed(form, "password")) first = first || form.querySelector("[name=password]");
      var consent = form.querySelector("[name=consent]");
      if (consent && !validateNamed(form, "consent")) first = first || consent;
      if (first) { focusField(first); return; }

      var button = form.querySelector("button[type=submit]");
      var fd = new FormData(form);
      var email = String(fd.get("email") || "").trim();
      var password = String(fd.get("password") || "");
      var name = String(fd.get("name") || "").trim();
      form.setAttribute("data-submitting", "1");
      setBusy(button, true);
      var req;
      if (mode === "sign-in") {
        req = post("/api/auth/sign-in/email", withOAuth({ email: email, password: password }));
      } else if (mode === "invite") {
        req = post("/api/auth/sign-up/email", { email: email, password: password, name: name, callbackURL: "/?verified=1" },
          { "x-lifesmart-invite": form.getAttribute("data-token") || "" });
      } else {
        req = post("/api/auth/sign-up/email", withOAuth({ email: email, password: password, name: name, callbackURL: "/?verified=1" }));
      }
      req.then(function (res) {
        return readJson(res).then(function (data) {
          if (!res.ok) { showError(messageFor(res, data)); form.removeAttribute("data-submitting"); setBusy(button, false); return; }
          if (mode === "sign-in" && data && data.twoFactorRedirect) { showMfaStep(); form.removeAttribute("data-submitting"); setBusy(button, false); return; }
          if (mode === "sign-in") trackEvent("login", { method: "password" });
          else trackEvent("sign_up", { method: "password" });
          var next = continuation(data);
          if (mode === "invite") { window.location.assign(redirect && redirect !== "/" ? redirect : "/?welcome=1"); return; }
          if (mode === "sign-up" && data && data.user && !data.user.emailVerified) {
            window.location.assign("/check-email?email=" + encodeURIComponent(email) + "&continue=" + encodeURIComponent(next));
            return;
          }
          window.location.assign(next);
        });
      }).catch(function () { showError(NETWORK); form.removeAttribute("data-submitting"); setBusy(button, false); });
    });
  }

  var google = $("google");
  if (google) {
    google.addEventListener("click", function () {
      google.disabled = true;
      try { sessionStorage.setItem("ls_pending_auth", pageKind === "sign-up" || pageKind === "invite" ? "sign_up:google" : "login:google"); } catch (e) {}
      var after = pageKind === "invite" ? "/?welcome=1" : redirect;
      post("/api/auth/sign-in/social", withOAuth({ provider: "google", callbackURL: after, errorCallbackURL: window.location.origin + "/error" }))
        .then(readJson)
        .then(function (data) {
          if (data && data.url) window.location.assign(data.url);
          else { google.disabled = false; showError("Google sign-in is unavailable right now."); }
        })
        .catch(function () { google.disabled = false; showError("Google sign-in is unavailable right now."); });
    });
  }
  try {
    var pendingAuth = sessionStorage.getItem("ls_pending_auth");
    if (pendingAuth) {
      sessionStorage.removeItem("ls_pending_auth");
      getJson("/api/session").then(function (s) {
        if (!s || !s.authenticated) return;
        var parts = pendingAuth.split(":");
        var ev = parts[0] === "sign_up" ? "sign_up" : "login";
        trackEvent(ev, { method: parts[1] || "google" });
      });
    }
  } catch (e) {}

  // ---------- WebAuthn (passkeys). Plain browser APIs: the CSP allows no third-party script.
  function b64urlToBuf(value) {
    var b64 = String(value).replace(/-/g, "+").replace(/_/g, "/");
    while (b64.length % 4) b64 += "=";
    var bin = atob(b64), out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }
  function bufToB64url(buf) {
    var bytes = new Uint8Array(buf), bin = "";
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  }
  var passkeysSupported = !!(window.PublicKeyCredential && navigator.credentials && navigator.credentials.create);
  function creationOptions(o) {
    o.challenge = b64urlToBuf(o.challenge);
    o.user.id = b64urlToBuf(o.user.id);
    (o.excludeCredentials || []).forEach(function (c) { c.id = b64urlToBuf(c.id); });
    return o;
  }
  function requestOptions(o) {
    o.challenge = b64urlToBuf(o.challenge);
    (o.allowCredentials || []).forEach(function (c) { c.id = b64urlToBuf(c.id); });
    return o;
  }
  function attestationJson(cred) {
    var r = cred.response;
    return {
      id: cred.id,
      rawId: bufToB64url(cred.rawId),
      type: cred.type,
      authenticatorAttachment: cred.authenticatorAttachment || undefined,
      clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
      response: {
        clientDataJSON: bufToB64url(r.clientDataJSON),
        attestationObject: bufToB64url(r.attestationObject),
        transports: r.getTransports ? r.getTransports() : [],
      },
    };
  }
  function assertionJson(cred) {
    var r = cred.response;
    return {
      id: cred.id,
      rawId: bufToB64url(cred.rawId),
      type: cred.type,
      authenticatorAttachment: cred.authenticatorAttachment || undefined,
      clientExtensionResults: cred.getClientExtensionResults ? cred.getClientExtensionResults() : {},
      response: {
        authenticatorData: bufToB64url(r.authenticatorData),
        clientDataJSON: bufToB64url(r.clientDataJSON),
        signature: bufToB64url(r.signature),
        userHandle: r.userHandle ? bufToB64url(r.userHandle) : undefined,
      },
    };
  }

  // ---------- sign in with a passkey (button, and autofill on the email field)
  var passkeyBtn = $("passkey-signin");
  var conditionalAbort = null;
  function passkeySignIn(conditional) {
    if (conditionalAbort) { try { conditionalAbort.abort(); } catch (e) {} conditionalAbort = null; }
    var controller = typeof AbortController === "function" ? new AbortController() : null;
    if (conditional) conditionalAbort = controller;
    return fetch("/api/auth/passkey/generate-authenticate-options", { credentials: "include" })
      .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error("options")); })
      .then(function (options) {
        var req = { publicKey: requestOptions(options) };
        if (conditional) req.mediation = "conditional";
        if (controller) req.signal = controller.signal;
        return navigator.credentials.get(req);
      })
      .then(function (cred) {
        if (!cred) return Promise.reject(new Error("none"));
        return post("/api/auth/passkey/verify-authentication", withOAuth({ response: assertionJson(cred) }));
      })
      .then(function (res) {
        return readJson(res).then(function (data) {
          if (!res.ok) { showError("That passkey didn't work. Try again or sign in with your password."); return; }
          trackEvent("login", { method: "password" });
          window.location.assign(continuation(data));
        });
      });
  }
  if (passkeyBtn && passkeysSupported) {
    passkeyBtn.hidden = false;
    passkeyBtn.addEventListener("click", function () {
      passkeyBtn.disabled = true;
      passkeySignIn(false).catch(function (e) {
        if (!e || e.name !== "NotAllowedError") showError("Passkey sign-in isn't available right now. Use your password instead.");
      }).then(function () { passkeyBtn.disabled = false; });
    });
    if (window.PublicKeyCredential.isConditionalMediationAvailable) {
      window.PublicKeyCredential.isConditionalMediationAvailable().then(function (ok) {
        if (ok) passkeySignIn(true).catch(function () { /* the person typed instead */ });
      }).catch(function () {});
    }
  }

  // ---------- second step at sign-in (authenticator app code or a backup code)
  var mfaForm = $("mfa-form");
  var mfaBackup = false;
  function showMfaStep() {
    if (!mfaForm) return;
    if (conditionalAbort) { try { conditionalAbort.abort(); } catch (e) {} }
    form.hidden = true;
    if (passkeyBtn) passkeyBtn.hidden = true;
    if (google) google.hidden = true;
    var divs = document.querySelectorAll(".or");
    Array.prototype.forEach.call(divs, function (d) { d.hidden = true; });
    mfaForm.hidden = false;
    var code = mfaForm.querySelector("[name=code]");
    if (code) code.focus();
  }
  if (mfaForm) {
    $("mfa-backup-toggle").addEventListener("click", function () {
      mfaBackup = !mfaBackup;
      $("mfa-lead").textContent = mfaBackup ? "Enter one of your backup codes. Each works once." : "Enter the 6 digit code from your authenticator app.";
      $("mfa-backup-toggle").textContent = mfaBackup ? "Use my authenticator app instead" : "Use a backup code instead";
      var input = mfaForm.querySelector("[name=code]");
      input.value = ""; input.setAttribute("autocomplete", mfaBackup ? "off" : "one-time-code"); input.focus();
    });
    mfaForm.addEventListener("submit", function (event) {
      event.preventDefault();
      if (mfaForm.getAttribute("data-submitting")) return;
      clearErrors(mfaForm);
      var input = mfaForm.querySelector("[name=code]");
      var value = String(input.value || "").replace(/\s+/g, "");
      if (!value) { fieldError(mfaForm, "code", "Enter the code."); focusField(input); return; }
      var btn = mfaForm.querySelector("button[type=submit]");
      mfaForm.setAttribute("data-submitting", "1");
      setBusy(btn, true);
      var path = mfaBackup ? "/api/auth/two-factor/verify-backup-code" : "/api/auth/two-factor/verify-totp";
      post(path, withOAuth({ code: value })).then(function (res) {
        return readJson(res).then(function (data) {
          if (!res.ok) {
            var msg = res.status === 429 ? "Too many wrong codes. Wait a few minutes and try again."
              : res.status === 401 && data && data.code === "INVALID_TWO_FACTOR_COOKIE" ? "That took too long. Go back and sign in again."
              : "That code didn't work. Check it and try again.";
            var e = $("mfa-error"); e.textContent = msg; e.hidden = false; mfaForm.removeAttribute("data-submitting"); setBusy(btn, false); return;
          }
          trackEvent("login", { method: "password" });
          window.location.assign(continuation(data));
        });
      }).catch(function () { var e = $("mfa-error"); e.textContent = NETWORK; e.hidden = false; mfaForm.removeAttribute("data-submitting"); setBusy(btn, false); });
    });
  }

  // ---------- consent (OIDC)
  function consent(accept) {
    var client = "unknown";
    try {
      var q = new URLSearchParams(oauthQuery || window.location.search);
      var raw = q.get("client_id") || "";
      client = raw.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "unknown";
    } catch (e) {}
    trackEvent("sso_authorize", { client: client, outcome: accept ? "allow" : "deny" });
    post("/api/auth/oauth2/consent", { accept: accept, oauth_query: oauthQuery })
      .then(readJson)
      .then(function (data) {
        var url = data && (data.url || data.redirect_uri || data.redirectURI);
        if (url) window.location.assign(url); else showError("Something went wrong. Please try again.");
      })
      .catch(function () { showError(NETWORK); });
  }
  if ($("consent-allow")) $("consent-allow").addEventListener("click", function () { consent(true); });
  if ($("consent-deny")) $("consent-deny").addEventListener("click", function () { consent(false); });

  // ---------- forgot / reset password
  var inviteRequest = $("invite-request-form");
  if (inviteRequest) {
    inviteRequest.addEventListener("submit", function (event) {
      event.preventDefault();
      clearErrors(inviteRequest);
      var email = String(new FormData(inviteRequest).get("email") || "").trim();
      if (!EMAIL.test(email)) { fieldError(inviteRequest, "email", "Enter an email address like name@example.com.").focus(); return; }
      var token = inviteRequest.getAttribute("data-token") || "";
      var submit = inviteRequest.querySelector("[type=submit]");
      if (submit) submit.disabled = true;
      post("/api/invite-request", { email: email, token: token })
        .then(function (res) {
          if (res.status === 429) { showError("Too many attempts. Wait a minute and try again."); if (submit) submit.disabled = false; return; }
          if (!res.ok) { showError("Something went wrong. Please try again."); if (submit) submit.disabled = false; return; }
          inviteRequest.hidden = true;
          var sent = $("invite-request-sent");
          if (sent) sent.hidden = false;
        })
        .catch(function () { showError(NETWORK); if (submit) submit.disabled = false; });
    });
  }
  var forgot = $("forgot-form");
  if (forgot) {
    bindLiveValidation(forgot);
    forgot.addEventListener("submit", function (event) {
      event.preventDefault();
      if (forgot.getAttribute("data-submitting")) return;
      clearErrors(forgot);
      if (!validateNamed(forgot, "email")) { focusField(forgot.querySelector("[name=email]")); return; }
      var email = String(new FormData(forgot).get("email") || "").trim();
      var button = forgot.querySelector("button[type=submit]");
      var dest = window.location.origin + "/reset-password";
      if (redirect && redirect !== "/") dest += "?redirect=" + encodeURIComponent(redirect);
      forgot.setAttribute("data-submitting", "1");
      setBusy(button, true);
      post("/api/auth/request-password-reset", { email: email, redirectTo: dest })
        .then(function (res) {
          if (res.status === 429) {
            showError("Too many attempts. Wait a minute and try again.");
            forgot.removeAttribute("data-submitting");
            setBusy(button, false);
            return;
          }
          forgot.hidden = true;
          $("sent").hidden = false;
        })
        .catch(function () {
          showError(NETWORK);
          forgot.removeAttribute("data-submitting");
          setBusy(button, false);
        });
    });
  }
  var reset = $("reset-form");
  if (reset) {
    bindLiveValidation(reset);
    reset.addEventListener("submit", function (event) {
      event.preventDefault();
      if (reset.getAttribute("data-submitting")) return;
      clearErrors(reset);
      if (!validateNamed(reset, "password")) { focusField(reset.querySelector("[name=password]")); return; }
      var password = String(new FormData(reset).get("password") || "");
      var button = reset.querySelector("button[type=submit]");
      reset.setAttribute("data-submitting", "1");
      setBusy(button, true);
      post("/api/auth/reset-password", { newPassword: password, token: reset.getAttribute("data-token") })
        .then(function (res) {
          if (res.ok) {
            reset.hidden = true;
            $("done").hidden = false;
            getJson("/api/session").then(function (s) {
              if (s && s.authenticated) window.location.assign(redirect);
              else window.location.assign("/sign-in?redirect=" + encodeURIComponent(redirect));
            }).catch(function () {
              window.location.assign("/sign-in?redirect=" + encodeURIComponent(redirect));
            });
            return;
          }
          showError(res.status === 400 ? "That reset link has expired. Request a new one." : "Something went wrong. Please try again.");
          reset.removeAttribute("data-submitting");
          setBusy(button, false);
        })
        .catch(function () {
          showError(NETWORK);
          reset.removeAttribute("data-submitting");
          setBusy(button, false);
        });
    });
  }

  // ---------- resend confirmation (check-email and account pages)
  var resend = $("resend-verification");
  function startResendCountdown(btn, seconds) {
    var left = seconds;
    var label = btn.getAttribute("data-idle") || "Send the email again";
    var clock = $("resend-countdown");
    btn.disabled = true;
    btn.setAttribute("aria-busy", "true");
    function tick() {
      if (clock) {
        clock.hidden = false;
        clock.textContent = left > 0 ? ("You can send again in " + left + "s") : "";
        if (left <= 0) clock.hidden = true;
      }
      btn.textContent = left > 0 ? ("Send again in " + left + "s") : label;
      if (left <= 0) {
        btn.disabled = false;
        btn.removeAttribute("aria-busy");
        btn.textContent = label;
        return false;
      }
      left -= 1;
      return true;
    }
    tick();
    var timer = setInterval(function () {
      if (!tick()) clearInterval(timer);
    }, 1000);
  }
  if (resend) {
    resend.setAttribute("data-idle", resend.textContent || "Send the email again");
    if ($("check-email") && $("resend-countdown")) startResendCountdown(resend, 30);
    resend.addEventListener("click", function () {
      if (resend.disabled) return;
      var holder = $("check-email") || $("account-email");
      var email = holder && holder.getAttribute("data-email");
      if (!email) return;
      resend.disabled = true;
      post("/api/auth/send-verification-email", { email: email, callbackURL: "/?verified=1" })
        .then(function (res) {
          if (res.status === 429) {
            showError("Too many emails. Wait a minute and try again.");
            resend.disabled = false;
            return;
          }
          var sent = $("verify-sent");
          if (sent) sent.hidden = false;
          startResendCountdown(resend, 30);
        })
        .catch(function () {
          resend.disabled = false;
          resend.textContent = resend.getAttribute("data-idle") || "Send the email again";
          showError(NETWORK);
        });
    });
  }

  if ($("sign-out")) {
    post("/api/auth/sign-out").finally(function () { window.location.assign(redirect); });
  }

  var confirmGo = null;
  function closeAccountConfirm() {
    var dialog = $("account-confirm");
    var backdrop = $("account-confirm-backdrop");
    if (dialog) dialog.hidden = true;
    if (backdrop) backdrop.hidden = true;
    document.body.classList.remove("sheet-open");
    confirmGo = null;
  }
  function askConfirm(title, body, label, go) {
    var dialog = $("account-confirm"), backdrop = $("account-confirm-backdrop");
    if (!dialog) { go(); return; }
    $("account-confirm-title").textContent = title;
    $("account-confirm-body").textContent = body;
    $("account-confirm-submit").textContent = label;
    confirmGo = go;
    if (backdrop) backdrop.hidden = false;
    dialog.hidden = false;
    document.body.classList.add("sheet-open");
    $("account-confirm-submit").focus();
  }
  if ($("account-confirm-cancel")) $("account-confirm-cancel").addEventListener("click", closeAccountConfirm);
  if ($("account-confirm-backdrop")) $("account-confirm-backdrop").addEventListener("click", closeAccountConfirm);
  if ($("account-confirm-form")) {
    $("account-confirm-form").addEventListener("submit", function (e) {
      e.preventDefault();
      var go = confirmGo;
      closeAccountConfirm();
      if (go) go();
    });
  }

  // ---------- account shell pages
  if (pageKind === "account" || pageKind === "apps" || pageKind === "security" || pageKind === "privacy" || pageKind === "access") account();
  if (pageKind === "profile") profilePage();

  function radioValue(form, name) {
    var el = form.querySelector("[name=" + name + "]:checked");
    return el ? String(el.value) : "";
  }

  function showToast(id, message) {
    var el = $(id);
    if (!el) return;
    el.hidden = false;
    el.textContent = message;
    window.setTimeout(function () { el.hidden = true; el.textContent = ""; }, 2400);
  }

  function cropAndCompress(file, done, fail) {
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      URL.revokeObjectURL(url);
      var size = 512;
      var canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      var ctx = canvas.getContext("2d");
      if (!ctx) { fail("This browser cannot resize photos."); return; }
      var w = img.naturalWidth || img.width;
      var h = img.naturalHeight || img.height;
      if (!w || !h) { fail("Couldn't read that photo."); return; }
      var side = Math.min(w, h);
      var sx = Math.floor((w - side) / 2);
      var sy = Math.floor((h - side) / 2);
      ctx.drawImage(img, sx, sy, side, side, 0, 0, size, size);
      var types = ["image/webp", "image/jpeg"];
      var qualities = [0.82, 0.72, 0.6, 0.5, 0.4];
      function dataUrlToBlob(dataUrl) {
        var parts = dataUrl.split(",");
        var mimeMatch = parts[0].match(/:(.*?);/);
        var mime = (mimeMatch && mimeMatch[1]) || "image/jpeg";
        var bin = atob(parts[1] || "");
        var arr = new Uint8Array(bin.length);
        for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
        return new Blob([arr], { type: mime });
      }
      function emit(blob, type) {
        if (!blob) { fail("Couldn't compress that photo."); return; }
        done(blob, type || blob.type || "image/jpeg");
      }
      function tryNext(ti, qi) {
        var type = types[ti];
        var q = qualities[qi];
        function next() {
          if (qi + 1 < qualities.length) tryNext(ti, qi + 1);
          else if (ti + 1 < types.length) tryNext(ti + 1, 0);
          else {
            try { emit(dataUrlToBlob(canvas.toDataURL("image/jpeg", 0.4)), "image/jpeg"); }
            catch (err) { fail("Couldn't compress that photo."); }
          }
        }
        if (canvas.toBlob) {
          canvas.toBlob(function (blob) {
            if (blob && blob.size <= 500 * 1024) emit(blob, type);
            else next();
          }, type, q);
          return;
        }
        try {
          var dataUrl = canvas.toDataURL(type, q);
          var blob = dataUrlToBlob(dataUrl);
          if (blob.size <= 500 * 1024) emit(blob, type);
          else next();
        } catch (err) { next(); }
      }
      tryNext(0, 0);
    };
    img.onerror = function () { URL.revokeObjectURL(url); fail("Couldn't read that photo."); };
    img.src = url;
  }

  function profilePage() {
    var form = $("profile-form");
    if (!form) return;
    var adminUserId = (root && root.getAttribute("data-user-id")) || form.getAttribute("data-user-id");
    var savePath = adminUserId ? ("/api/admin/users/" + adminUserId + "/profile") : "/api/profile/me";
    var imageInput = form.querySelector("[name=image]");
    var imageAtLoad = imageInput ? String(imageInput.value || "").trim() : "";
    var saveBar = $("profile-save-bar");
    var tzSelect = $("f-timezone");
    var tzSearch = $("tz-search");
    var dirty = false;
    var snapshot = "";
    var leaving = false;

    function applyThemeChoice(value) {
      if (value === "light" || value === "dark") document.documentElement.setAttribute("data-theme", value);
      else document.documentElement.removeAttribute("data-theme");
    }
    function currentTheme() { return radioValue(form, "themePreference") || "system"; }
    Array.prototype.forEach.call(form.querySelectorAll("[name=themePreference]"), function (input) {
      input.addEventListener("change", function () {
        if (!adminUserId) applyThemeChoice(input.value);
        markDirty();
      });
    });

    function deviceTimeZone() {
      try { return Intl.DateTimeFormat().resolvedOptions().timeZone || ""; }
      catch (err) { return ""; }
    }
    function zoneLabel(value) { return String(value || "").replace(/_/g, " "); }
    function setTimeZone(value, fromDevice) {
      if (!tzSelect) return;
      var v = String(value || "");
      var found = false;
      Array.prototype.forEach.call(tzSelect.options, function (opt) {
        if (opt.value === v) found = true;
      });
      if (v && !found) {
        var extra = document.createElement("option");
        extra.value = v;
        extra.textContent = zoneLabel(v);
        tzSelect.appendChild(extra);
      }
      tzSelect.value = v;
      if (tzSearch && !fromDevice) tzSearch.value = zoneLabel(v);
      if (tzSearch && fromDevice) tzSearch.value = zoneLabel(v);
    }
    function filterZones(query) {
      if (!tzSelect) return;
      var q = String(query || "").trim().toLowerCase().replace(/_/g, " ");
      Array.prototype.forEach.call(tzSelect.options, function (opt) {
        var label = (opt.value + " " + opt.textContent).toLowerCase().replace(/_/g, " ");
        opt.hidden = !!(q && label.indexOf(q) === -1);
      });
    }
    if (tzSelect && !tzSelect.value) {
      var device = deviceTimeZone();
      if (device) setTimeZone(device, true);
    }
    if (tzSelect) {
      Array.prototype.forEach.call(tzSelect.options, function (opt) {
        opt.defaultSelected = opt.value === tzSelect.value;
      });
    }
    if (tzSearch) {
      tzSearch.addEventListener("input", function () {
        filterZones(tzSearch.value);
        var exact = "";
        Array.prototype.forEach.call(tzSelect.options, function (opt) {
          if (!opt.hidden && zoneLabel(opt.value).toLowerCase() === tzSearch.value.trim().toLowerCase()) exact = opt.value;
        });
        if (exact) tzSelect.value = exact;
        markDirty();
      });
      tzSearch.addEventListener("focus", function () { filterZones(tzSearch.value); });
    }
    if (tzSelect) tzSelect.addEventListener("change", function () {
      if (tzSearch) tzSearch.value = zoneLabel(tzSelect.value);
      filterZones("");
      markDirty();
    });
    if ($("tz-device")) $("tz-device").addEventListener("click", function () {
      var zone = deviceTimeZone();
      if (!zone) return;
      setTimeZone(zone, true);
      filterZones("");
      markDirty();
    });

    function serialise() {
      var fd = new FormData(form);
      var keys = ["name", "jobTitle", "employeeType", "organisation", "timezone", "themePreference", "image"];
      var out = [];
      keys.forEach(function (k) {
        if (k === "employeeType" || k === "themePreference") out.push(k + "=" + radioValue(form, k));
        else out.push(k + "=" + String(fd.get(k) || "").trim());
      });
      return out.join("&");
    }
    function setDirty(next) {
      dirty = next;
      if (saveBar) saveBar.hidden = !dirty;
    }
    function markDirty() { setDirty(serialise() !== snapshot); }
    snapshot = serialise();
    form.addEventListener("input", markDirty);
    form.addEventListener("change", markDirty);

    window.addEventListener("beforeunload", function (e) {
      if (!dirty || leaving) return;
      e.preventDefault();
      e.returnValue = "";
    });
    document.addEventListener("click", function (e) {
      if (!dirty) return;
      var a = e.target && e.target.closest ? e.target.closest("a[href]") : null;
      if (!a) return;
      var href = a.getAttribute("href");
      if (!href || href.charAt(0) === "#") return;
      if (a.getAttribute("target") === "_blank") return;
      e.preventDefault();
      askConfirm("Unsaved changes", "Leave this page? Your edits will be discarded.", "Leave", function () {
        leaving = true;
        setDirty(false);
        window.location.assign(a.href);
      });
    });

    if ($("profile-discard")) $("profile-discard").addEventListener("click", function () {
      form.reset();
      if (tzSelect && tzSearch) tzSearch.value = zoneLabel(tzSelect.value);
      filterZones("");
      if (!adminUserId) applyThemeChoice(currentTheme());
      snapshot = serialise();
      setDirty(false);
      status(form, "");
    });

    Array.prototype.forEach.call(form.querySelectorAll("[name=notifyEmailProduct], [name=notifyEmailSecurity]"), function (box) {
      box.addEventListener("change", function () {
        var payload = {
          notifyEmailProduct: !!form.querySelector("[name=notifyEmailProduct]").checked,
          notifyEmailSecurity: !!form.querySelector("[name=notifyEmailSecurity]").checked,
        };
        var note = $("notify-status");
        patch(savePath, payload).then(function (res) {
          if (note) note.textContent = res.ok ? "Saved." : "Couldn't save notification preferences.";
          if (res.ok) window.setTimeout(function () { if (note) note.textContent = ""; }, 1600);
        }).catch(function () { if (note) note.textContent = NETWORK; });
      });
    });

    form.addEventListener("submit", function (e) {
      e.preventDefault();
      clearErrors(form);
      var fd = new FormData(form);
      var name = String(fd.get("name") || "").trim();
      if (!name) { fieldError(form, "name", "Enter your display name.").focus(); return; }
      var payload = {
        name: name,
        employeeType: radioValue(form, "employeeType") || null,
        timezone: String(fd.get("timezone") || "").trim() || null,
        themePreference: currentTheme(),
        notifyEmailProduct: !!form.querySelector("[name=notifyEmailProduct]").checked,
        notifyEmailSecurity: !!form.querySelector("[name=notifyEmailSecurity]").checked,
      };
      var jobField = form.querySelector("[name=jobTitle]");
      var orgField = form.querySelector("[name=organisation]");
      if (jobField && !jobField.readOnly) payload.jobTitle = String(fd.get("jobTitle") || "").trim() || null;
      if (orgField && !orgField.readOnly) payload.organisation = String(fd.get("organisation") || "").trim() || null;
      var imageNow = imageInput ? String(imageInput.value || "").trim() : "";
      if (imageNow !== imageAtLoad) payload.image = imageNow || null;
      patch(savePath, payload).then(function (res) {
        return readJson(res).then(function (data) {
          if (res.ok) {
            status(form, "Saved");
            showToast("profile-toast", "Saved");
            snapshot = serialise();
            imageAtLoad = imageNow;
            setDirty(false);
            if (!adminUserId) applyThemeChoice(currentTheme());
            if (!adminUserId) post("/api/me/onboarding", { profileDone: true }).catch(function () {});
            var avatar = document.querySelector(".profile-avatar");
            if (avatar && data && data.profile && data.profile.picture) avatar.setAttribute("src", data.profile.picture);
            return;
          }
          var msg = (data && data.message) || (data && data.error) || "Couldn't save your profile. Try again.";
          status(form, msg);
        });
      }).catch(function () { status(form, NETWORK); });
    });

    function previewAvatar(file) {
      var avatar = document.querySelector(".profile-avatar");
      if (!avatar || !file) return;
      var preview = URL.createObjectURL(file);
      avatar.setAttribute("src", preview);
    }
    function uploadAvatar(file) {
      var photoStatus = $("profile-photo-status") || form;
      function say(msg) {
        if (photoStatus && photoStatus.textContent !== undefined) photoStatus.textContent = msg;
        else status(form, msg);
      }
      if (!file) { say("Choose a photo first."); return; }
      previewAvatar(file);
      say("Preparing photo…");
      cropAndCompress(file, function (blob, type) {
        if (blob.size > 500 * 1024) { say("Keep the photo under 500 KB."); return; }
        say("Uploading…");
        fetch("/api/profile/avatar", {
          method: "POST",
          credentials: "include",
          headers: { "content-type": type || blob.type || "image/jpeg" },
          body: blob,
        }).then(function (res) {
          return readJson(res).then(function (data) {
            if (res.ok) {
              say("Photo uploaded.");
              showToast("profile-toast", "Saved");
              post("/api/me/onboarding", { profileDone: true }).catch(function () {});
              var imgField = $("f-image");
              if (imgField && data.url) {
                imgField.value = data.url;
                imageAtLoad = data.url;
              }
              var avatar = document.querySelector(".profile-avatar");
              if (avatar && data.profile && data.profile.picture) avatar.setAttribute("src", data.profile.picture);
              snapshot = serialise();
              setDirty(false);
              return;
            }
            say((data && data.error) || "Couldn't upload that photo.");
          });
        }).catch(function () { say(NETWORK); });
      }, function (err) { say(err); });
    }
    ["profile-avatar-file", "profile-avatar-camera"].forEach(function (id) {
      var input = $(id);
      if (!input) return;
      input.addEventListener("change", function () {
        var file = input.files && input.files[0];
        if (file) uploadAvatar(file);
      });
    });
  }

  function account() {
    var orgSwitch = $("org-switch");
    if (orgSwitch) orgSwitch.addEventListener("change", function () {
      post("/api/me/active-org", { organisationId: orgSwitch.value }).then(function (res) {
        if (res.ok) window.location.reload();
        else showError("Couldn't switch organisation.");
      }).catch(function () { showError(NETWORK); });
    });
    var nameForm = $("name-form");
    if (nameForm) nameForm.addEventListener("submit", function (e) {
      e.preventDefault(); clearErrors(nameForm);
      var name = String(new FormData(nameForm).get("name") || "").trim();
      if (!name) { fieldError(nameForm, "name", "Enter your name.").focus(); return; }
      post("/api/auth/update-user", { name: name }).then(function (res) {
        status(nameForm, res.ok ? "Saved." : "Couldn't save your name. Try again.");
        if (res.ok) post("/api/me/onboarding", { profileDone: true }).catch(function () {});
      }).catch(function () { status(nameForm, NETWORK); });
    });

    var emailForm = $("email-form");
    if (emailForm) emailForm.addEventListener("submit", function (e) {
      e.preventDefault(); clearErrors(emailForm);
      var newEmail = String(new FormData(emailForm).get("newEmail") || "").trim();
      if (!EMAIL.test(newEmail)) { fieldError(emailForm, "newEmail", "Enter a valid email address.").focus(); return; }
      post("/api/auth/change-email", { newEmail: newEmail, callbackURL: "/?email-changed=1" }).then(function (res) {
        return readJson(res).then(function (data) {
          status(emailForm, res.ok
            ? "Check " + newEmail + " for a confirmation link. Your email changes when you click it."
            : messageFor(res, data));
        });
      }).catch(function () { status(emailForm, NETWORK); });
    });

    var meEl = $("account-email");
    var me = meEl ? meEl.getAttribute("data-email") : "";
    if ($("password-change") || $("password-set") || $("delete-password") || $("google-status")) {
      getJson("/api/auth/list-accounts").then(function (accounts) {
        accounts = accounts || [];
        var hasPassword = accounts.some(function (a) { return a.providerId === "credential"; });
        var hasGoogle = accounts.some(function (a) { return a.providerId === "google"; });
        if ($("password-change")) $("password-change").hidden = !hasPassword;
        if ($("password-set")) $("password-set").hidden = hasPassword;
        if ($("delete-password")) $("delete-password").hidden = !hasPassword;
        var gs = $("google-status");
        if (gs) {
          gs.textContent = hasGoogle ? "Connected" : "Not connected";
          if ($("google-link")) $("google-link").hidden = hasGoogle;
          if ($("google-unlink")) $("google-unlink").hidden = !(hasGoogle && hasPassword);
        }
      });
    }

    var pwForm = $("password-form");
    if (pwForm) {
      bindLiveValidation(pwForm);
      pwForm.addEventListener("submit", function (e) {
      e.preventDefault();
      if (pwForm.getAttribute("data-submitting")) return;
      clearErrors(pwForm);
      var fd = new FormData(pwForm);
      var btn = pwForm.querySelector("button[type=submit]");
      if (!validateNamed(pwForm, "currentPassword")) { focusField(pwForm.querySelector("[name=currentPassword]")); return; }
      if (!validateNamed(pwForm, "newPassword")) { focusField(pwForm.querySelector("[name=newPassword]")); return; }
      pwForm.setAttribute("data-submitting", "1");
      setBusy(btn, true);
      post("/api/auth/change-password", { currentPassword: fd.get("currentPassword"), newPassword: fd.get("newPassword"), revokeOtherSessions: true })
        .then(function (res) {
          return readJson(res).then(function (data) {
            pwForm.removeAttribute("data-submitting");
            setBusy(btn, false);
            if (res.ok) { pwForm.reset(); status(pwForm, "Password changed. Other devices have been signed out."); loadSessions(); }
            else status(pwForm, res.status === 400 || res.status === 401 ? "Your current password isn't right." : messageFor(res, data));
          });
        }).catch(function () { pwForm.removeAttribute("data-submitting"); setBusy(btn, false); status(pwForm, NETWORK); });
    });
    }
    var setPw = $("set-password");
    if (setPw) setPw.addEventListener("click", function () {
      post("/api/auth/request-password-reset", { email: me, redirectTo: window.location.origin + "/reset-password" })
        .then(function () { status($("password-set"), "Check your inbox for a link to choose a password."); });
    });

    if ($("google-link")) {
      $("google-link").addEventListener("click", function () {
        post("/api/auth/link-social", { provider: "google", callbackURL: "/?linked=google", errorCallbackURL: window.location.origin + "/error" })
          .then(readJson).then(function (d) { if (d && d.url) window.location.assign(d.url); else $("google-msg").textContent = "Couldn't connect Google right now."; });
      });
      $("google-unlink").addEventListener("click", function () {
        post("/api/auth/unlink-account", { providerId: "google" }).then(function (res) {
          $("google-msg").textContent = res.ok ? "Google disconnected." : "Couldn't disconnect Google.";
          if (res.ok) { $("google-status").textContent = "Not connected"; $("google-link").hidden = false; $("google-unlink").hidden = true; }
        });
      });
    }

    var photoForm = $("photo-form");
    if (photoForm) photoForm.addEventListener("submit", function (e) {
      e.preventDefault();
      var input = photoForm.querySelector("[name=photo]");
      var file = input && input.files && input.files[0];
      if (!file) { status(photoForm, "Choose a photo first."); return; }
      if (file.size > 500 * 1024) { status(photoForm, "Keep the photo under 500 KB."); return; }
      var reader = new FileReader();
      reader.onload = function () {
        var dataUrl = String(reader.result || "");
        if (!/^data:image\/(png|jpeg|jpg|webp);base64,/i.test(dataUrl)) {
          status(photoForm, "Use a PNG, JPEG or WebP image.");
          return;
        }
        post("/api/auth/update-user", { image: dataUrl }).then(function (res) {
          status(photoForm, res.ok ? "Photo saved." : "Couldn't save your photo. Try again.");
          if (res.ok) post("/api/me/onboarding", { profileDone: true }).catch(function () {});
        }).catch(function () { status(photoForm, NETWORK); });
      };
      reader.onerror = function () { status(photoForm, "Couldn't read that file."); };
      reader.readAsDataURL(file);
    });

    function renderOnboarding(d) {
      if (!d) return;
      var checklist = $("welcome-checklist");
      var dir = $("apps-directory");
      if (d.appsDirectory && dir) {
        dir.hidden = false;
        var level = $("apps-dir-level");
        if (level) level.textContent = (d.accessLevel && d.accessLevel.length)
          ? ("Your access: " + d.accessLevel.join(", "))
          : "Based on your roles and permissions.";
        var list = $("apps-dir-list");
        if (list) {
          list.textContent = "";
          (d.apps || []).forEach(function (a) {
            var li = document.createElement("li");
            var link = document.createElement("a");
            link.href = a.url; link.target = "_blank"; link.rel = "noopener noreferrer";
            var name = document.createElement("div"); name.className = "app-name"; name.textContent = a.name;
            var blurb = document.createElement("div"); blurb.className = "app-blurb"; blurb.textContent = a.blurb || "";
            link.appendChild(name); link.appendChild(blurb); li.appendChild(link); list.appendChild(li);
          });
          if (!(d.apps || []).length) {
            var empty = document.createElement("li");
            empty.className = "muted";
            empty.textContent = "No apps matched your permissions yet.";
            list.appendChild(empty);
          }
        }
      }
      if (!d.checklist || !checklist || !d.progress || d.progress.dismissed) return;
      checklist.hidden = false;
      var items = $("checklist-items");
      if (!items) return;
      items.textContent = "";
      function row(done, title, meta, actions) {
        var li = document.createElement("li");
        if (done) li.className = "is-done";
        var mark = document.createElement("span"); mark.className = "check-mark"; mark.textContent = done ? "✓" : "";
        mark.setAttribute("aria-hidden", "true");
        var body = document.createElement("div"); body.className = "check-body";
        var h = document.createElement("p"); h.className = "check-title"; h.textContent = title;
        var m = document.createElement("p"); m.className = "check-meta"; m.textContent = meta;
        body.appendChild(h); body.appendChild(m);
        if (actions && !done) {
          var wrap = document.createElement("div"); wrap.className = "check-actions";
          actions.forEach(function (a) { wrap.appendChild(a); });
          body.appendChild(wrap);
        }
        li.appendChild(mark); li.appendChild(body); items.appendChild(li);
      }
      var profileBtn = document.createElement("button");
      profileBtn.type = "button"; profileBtn.className = "btn btn-outline btn-small"; profileBtn.textContent = "Edit profile";
      profileBtn.addEventListener("click", function () { window.location.assign("/profile"); });
      row(!!d.progress.profileDone, "Complete your profile", "Add your name and a photo so teammates recognise you.", [profileBtn]);

      var securityBtn = document.createElement("button");
      securityBtn.type = "button"; securityBtn.className = "btn btn-outline btn-small"; securityBtn.textContent = "Open security";
      securityBtn.addEventListener("click", function () {
        post("/api/me/onboarding", { securityDone: true }).finally(function () {
          window.location.assign("/security#connected");
        });
      });
      row(!!d.progress.securityDone, "Add a second sign-in method", "Add a passkey or an authenticator app on Security. Admins need one.", [securityBtn]);

      var appsBtn = document.createElement("button");
      appsBtn.type = "button"; appsBtn.className = "btn btn-outline btn-small"; appsBtn.textContent = "Explore apps";
      appsBtn.addEventListener("click", function () {
        post("/api/me/onboarding", { appsDone: true }).finally(function () {
          window.location.assign("/apps");
        });
      });
      row(!!d.progress.appsDone, "Explore your apps", "Open your app launcher and bookmark the tools you use.", [appsBtn]);

      var resources = $("checklist-resources");
      if (resources) {
        resources.textContent = "";
        var links = d.resourceLinks || [];
        if (links.length) {
          resources.hidden = false;
          links.forEach(function (l) {
            var a = document.createElement("a");
            a.href = l.url; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = l.label;
            resources.appendChild(a);
          });
        } else resources.hidden = true;
      }
      var dismiss = $("dismiss-checklist");
      if (dismiss && !dismiss.getAttribute("data-bound")) {
        dismiss.setAttribute("data-bound", "1");
        dismiss.addEventListener("click", function () {
          post("/api/me/onboarding", { dismiss: true }).then(function () { checklist.hidden = true; });
        });
      }
    }
    if ($("welcome-checklist") || $("apps-directory")) {
      getJson("/api/me/onboarding").then(renderOnboarding, function () {});
    }

    var appsGrid = $("apps-grid");
    if (appsGrid) {
      var RECENT_KEY = "ls_recent_apps_v1";
      var PIN_KEY = "ls_pinned_apps_v1";
      var VIEW_KEY = "ls_apps_view_v1";
      var readList = function (key) {
        try { return JSON.parse(localStorage.getItem(key) || "[]"); } catch (e) { return []; }
      };
      var writeList = function (key, items) {
        try { localStorage.setItem(key, JSON.stringify(items)); } catch (e) {}
      };
      var recordRecent = function (id) {
        var prev = readList(RECENT_KEY).filter(function (x) { return x !== id; });
        prev.unshift(id);
        writeList(RECENT_KEY, prev.slice(0, 6));
      };
      var pinnedIds = function () { return readList(PIN_KEY); };
      var isPinned = function (id) { return pinnedIds().indexOf(id) !== -1; };
      var togglePin = function (id) {
        var next = pinnedIds().filter(function (x) { return x !== id; });
        if (next.length === pinnedIds().length) next.unshift(id);
        writeList(PIN_KEY, next.slice(0, 8));
      };
      var accessApp = null;
      var closeAccess = function () {
        var sheet = $("app-access-sheet");
        var backdrop = $("app-access-backdrop");
        if (sheet) sheet.hidden = true;
        if (backdrop) backdrop.hidden = true;
        document.body.classList.remove("sheet-open");
        accessApp = null;
      };
      var openAccess = function (a) {
        accessApp = a;
        var sheet = $("app-access-sheet");
        var backdrop = $("app-access-backdrop");
        if (!sheet) return;
        $("app-access-title").textContent = a.name + " is locked";
        $("app-access-body").textContent = a.reason || (a.name + " is not available on this account.");
        $("app-access-ask").textContent = a.ask ? ("Ask " + a.ask + ".") : "";
        var statusEl = $("app-access-status");
        if (statusEl) statusEl.textContent = "";
        sheet.hidden = false;
        if (backdrop) backdrop.hidden = false;
        document.body.classList.add("sheet-open");
      };
      if ($("app-access-cancel")) $("app-access-cancel").addEventListener("click", closeAccess);
      if ($("app-access-backdrop")) $("app-access-backdrop").addEventListener("click", closeAccess);
      if ($("app-access-form")) {
        $("app-access-form").addEventListener("submit", function (e) {
          e.preventDefault();
          if (!accessApp) return;
          var statusEl = $("app-access-status");
          post("/api/me/apps/" + encodeURIComponent(accessApp.id) + "/request-access", {})
            .then(function (res) {
              return readJson(res).then(function (data) {
                if (statusEl) statusEl.textContent = res.ok
                  ? "Your organisation admin has been notified."
                  : (data && data.error === "ALREADY_AVAILABLE" ? "You already have this app." : "Could not send that request. Try again.");
                if (res.ok) trackEvent("app_access_requested", { app: accessApp.id });
              });
            })
            .catch(function () { if (statusEl) statusEl.textContent = NETWORK; });
        });
      }
      var makeTile = function (a, opts) {
        var compact = opts && opts.compact;
        var li = document.createElement("li");
        var link = document.createElement(a.locked ? "button" : "a");
        link.className = "app-tile" + (a.locked ? " is-locked" : "");
        if (a.locked) {
          link.type = "button";
          link.setAttribute("data-tooltip", "See why this app is locked");
          link.addEventListener("click", function () { openAccess(a); });
        } else {
          link.href = a.url;
          link.setAttribute("data-tooltip", "Open " + a.name + " signed in");
          link.addEventListener("click", function () { recordRecent(a.id); });
        }
        var icon = document.createElement("span");
        icon.className = "app-tile-icon";
        icon.setAttribute("aria-hidden", "true");
        icon.textContent = a.icon || String(a.name || "L").charAt(0).toUpperCase();
        var body = document.createElement("span");
        body.className = "app-tile-body";
        var title = document.createElement("span");
        title.className = "app-tile-name";
        title.textContent = a.name;
        var blurb = document.createElement("span");
        blurb.className = "app-tile-blurb";
        blurb.textContent = a.description || "";
        body.appendChild(title);
        body.appendChild(blurb);
        var badge = document.createElement("span");
        badge.className = a.statusKind === "trial" ? "badge delayed" : (a.locked ? "badge sent" : "badge ok");
        badge.textContent = a.status;
        link.appendChild(icon);
        link.appendChild(body);
        link.appendChild(badge);
        if (!compact) {
          var pin = document.createElement("button");
          pin.type = "button";
          pin.className = "pin" + (isPinned(a.id) ? " is-on" : "");
          pin.setAttribute("data-tooltip", isPinned(a.id) ? "Unpin this app" : "Pin this app");
          pin.setAttribute("aria-label", isPinned(a.id) ? "Unpin " + a.name : "Pin " + a.name);
          pin.textContent = isPinned(a.id) ? "★" : "☆";
          pin.addEventListener("click", function (ev) {
            ev.preventDefault();
            ev.stopPropagation();
            togglePin(a.id);
            renderAll();
          });
          li.appendChild(pin);
        }
        li.appendChild(link);
        return li;
      };
      var allApps = [];
      var renderShortcuts = function () {
        var wrap = $("apps-shortcuts-wrap");
        var list = $("apps-shortcuts");
        if (!wrap || !list) return;
        var byId = {};
        allApps.forEach(function (a) { byId[a.id] = a; });
        var ids = [];
        pinnedIds().forEach(function (id) { if (byId[id] && ids.indexOf(id) === -1) ids.push(id); });
        readList(RECENT_KEY).forEach(function (id) { if (byId[id] && ids.indexOf(id) === -1) ids.push(id); });
        list.textContent = "";
        if (!ids.length) { wrap.hidden = true; return; }
        ids.slice(0, 6).forEach(function (id) { list.appendChild(makeTile(byId[id], { compact: true })); });
        wrap.hidden = false;
      };
      var renderAppsList = function (query) {
        var q = String(query || "").trim().toLowerCase();
        var items = q
          ? allApps.filter(function (a) {
              return (a.name + " " + (a.description || "")).toLowerCase().indexOf(q) !== -1;
            })
          : allApps;
        appsGrid.textContent = "";
        appsGrid.removeAttribute("aria-busy");
        if (!items.length) {
          var empty = document.createElement("li");
          empty.className = "muted";
          empty.textContent = "No apps matched your search.";
          appsGrid.appendChild(empty);
          return;
        }
        items.forEach(function (a) { appsGrid.appendChild(makeTile(a)); });
      };
      var renderAll = function () {
        var appSearch = $("app-search");
        renderAppsList(appSearch ? appSearch.value : "");
        renderShortcuts();
      };
      var viewToggle = $("apps-view-toggle");
      if (viewToggle) {
        var applyView = function (mode) {
          var isList = mode === "list";
          appsGrid.classList.toggle("is-list", isList);
          var shortcuts = $("apps-shortcuts");
          if (shortcuts) shortcuts.classList.toggle("is-list", isList);
          viewToggle.setAttribute("aria-pressed", isList ? "true" : "false");
          viewToggle.textContent = isList ? "Grid view" : "List view";
        };
        try { applyView(localStorage.getItem(VIEW_KEY) || "grid"); } catch (e) {}
        viewToggle.addEventListener("click", function () {
          var next = appsGrid.classList.contains("is-list") ? "grid" : "list";
          applyView(next);
          try { localStorage.setItem(VIEW_KEY, next); } catch (e) {}
        });
      }
      var appSearch = $("app-search");
      if (appSearch) {
        appSearch.addEventListener("input", function () { renderAppsList(appSearch.value); });
      }
      var a2hs = $("a2hs");
      var a2hsBtn = $("a2hs-btn");
      var deferredInstall = null;
      window.addEventListener("beforeinstallprompt", function (e) {
        e.preventDefault();
        deferredInstall = e;
        if (a2hs) a2hs.hidden = false;
      });
      var standalone = false;
      try {
        standalone = window.matchMedia("(display-mode: standalone)").matches || !!window.navigator.standalone;
      } catch (e) {}
      if (a2hs && !standalone && /iPhone|iPad|iPod|Android/i.test(navigator.userAgent || "")) a2hs.hidden = false;
      if (a2hsBtn) {
        a2hsBtn.addEventListener("click", function () {
          if (deferredInstall && deferredInstall.prompt) {
            deferredInstall.prompt();
            deferredInstall = null;
            if (a2hs) a2hs.hidden = true;
            return;
          }
          var copy = $("a2hs-copy");
          if (copy) copy.textContent = "On iPhone, open Share and tap Add to Home Screen.";
          if (a2hs) a2hs.hidden = false;
        });
      }
      getJson("/api/me/apps").then(function (meApps) {
        allApps = (meApps && Array.isArray(meApps.apps)) ? meApps.apps : [];
        if ($("apps-dir-level") && meApps && meApps.audience) {
          var labels = { teacher: "Teacher tools first", pupil: "Learner tools first", staff: "Staff tools" };
          $("apps-dir-level").textContent = labels[meApps.audience] || "";
        }
        renderAll();
      });
    }

    var consentBtn = $("open-consent-settings");
    if (consentBtn) {
      consentBtn.addEventListener("click", function () {
        var existing = $("ls-consent-settings");
        if (existing) existing.click();
        else status(consentBtn.parentNode, "No analytics banner is active on this page.");
      });
    }

    var sessionIcons = {
      phone: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 17h2"/></svg>',
      tablet: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M11 17h2"/></svg>',
      laptop: '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M3 18h18"/></svg>'
    };
    var openSession = null;
    function sessionToast(message) {
      var t = $("session-toast");
      if (!t) return;
      t.textContent = message || "";
      t.hidden = !message;
    }
    function closeSessionDetail() {
      var dialog = $("session-detail");
      var backdrop = $("session-detail-backdrop");
      if (dialog) dialog.hidden = true;
      if (backdrop) backdrop.hidden = true;
      document.body.classList.remove("sheet-open");
      openSession = null;
      var err = $("session-detail-error");
      if (err) { err.hidden = true; err.textContent = ""; }
      var btn = $("session-detail-revoke");
      if (btn) { btn.disabled = false; btn.textContent = "Sign out this device"; }
    }
    function openSessionDetail(s) {
      openSession = s;
      var dialog = $("session-detail");
      var backdrop = $("session-detail-backdrop");
      if (!dialog) return;
      $("session-detail-title").textContent = s.deviceLabel || "Device";
      $("session-detail-meta").textContent = (s.location || "Unknown location") + ". Last active " + (s.lastActiveLabel || "") + (s.current ? ". This is the device you are using." : ".");
      var err = $("session-detail-error");
      if (err) { err.hidden = true; err.textContent = ""; }
      if (backdrop) backdrop.hidden = false;
      dialog.hidden = false;
      document.body.classList.add("sheet-open");
      if ($("session-detail-revoke")) $("session-detail-revoke").focus();
    }
    function loadSessions() {
      var ul = $("sessions");
      if (!ul) return Promise.resolve();
      return fetch("/api/me/sessions", { credentials: "include" }).then(function (res) {
        return readJson(res).then(function (data) {
          ul.textContent = "";
          if (!res.ok) {
            var fail = document.createElement("li");
            fail.className = "empty-hint";
            fail.textContent = (data && data.message) || "Could not load devices.";
            ul.appendChild(fail);
            return;
          }
          if (data.policy && data.policy.copy && $("session-lifetime")) $("session-lifetime").textContent = data.policy.copy;
          var sessions = data.sessions || [];
          if (!sessions.length) {
            var empty = document.createElement("li");
            empty.className = "empty-hint";
            empty.textContent = "No active devices.";
            ul.appendChild(empty);
            return;
          }
          sessions.forEach(function (s) {
            var li = document.createElement("li");
            var row = document.createElement("button");
            row.type = "button";
            row.className = "item-card";
            row.setAttribute("data-tooltip", "Device details");
            var icon = document.createElement("span");
            icon.className = "avatar session-icon";
            icon.innerHTML = sessionIcons[s.deviceKind] || sessionIcons.laptop;
            var main = document.createElement("span");
            main.className = "item-main";
            var title = document.createElement("span");
            title.className = "item-title";
            title.textContent = s.deviceLabel || "Browser";
            var meta = document.createElement("span");
            meta.className = "item-meta";
            meta.textContent = (s.lastActiveLabel || "Just now") + " · " + (s.location || "Unknown location");
            main.appendChild(title);
            main.appendChild(meta);
            row.appendChild(icon);
            row.appendChild(main);
            if (s.current) {
              var b = document.createElement("span");
              b.className = "badge ok";
              b.textContent = "This device";
              row.appendChild(b);
            }
            row.addEventListener("click", function () { openSessionDetail(s); });
            li.appendChild(row);
            ul.appendChild(li);
          });
        });
      }).catch(function () {
        ul.textContent = "";
        var fail = document.createElement("li");
        fail.className = "empty-hint";
        fail.textContent = NETWORK;
        ul.appendChild(fail);
      });
    }
    function loadConnectedApps() {
      var ul = $("connected-apps");
      if (!ul) return;
      fetch("/api/me/connected-apps", { credentials: "include" }).then(function (res) {
        return readJson(res).then(function (data) {
          ul.textContent = "";
          if (!res.ok) {
            var fail = document.createElement("li");
            fail.className = "empty-hint";
            fail.textContent = (data && data.message) || "Could not load connected apps.";
            ul.appendChild(fail);
            return;
          }
          var apps = data.apps || [];
          if (!apps.length) {
            var empty = document.createElement("li");
            empty.className = "empty-hint";
            empty.textContent = "No connected apps yet.";
            ul.appendChild(empty);
            return;
          }
          apps.forEach(function (app) {
            var li = document.createElement("li");
            li.className = "item-card key-row";
            var main = document.createElement("span");
            main.className = "item-main";
            var title = document.createElement("span");
            title.className = "item-title";
            title.textContent = app.name || app.clientId;
            var meta = document.createElement("span");
            meta.className = "item-meta";
            meta.textContent = app.clientId;
            main.appendChild(title);
            main.appendChild(meta);
            var actions = document.createElement("span");
            actions.className = "item-actions";
            var btn = document.createElement("button");
            btn.type = "button";
            btn.className = "btn btn-outline btn-small";
            btn.textContent = "Remove access";
            btn.setAttribute("data-tooltip", "Stop this app using your account");
            btn.addEventListener("click", function () {
              btn.disabled = true;
              post("/api/me/connected-apps/revoke", { clientId: app.clientId }).then(function (r) {
                return readJson(r).then(function (body) {
                  if (r.ok) { sessionToast("Removed access for " + (app.name || app.clientId) + "."); loadConnectedApps(); }
                  else { btn.disabled = false; sessionToast((body && body.message) || "Could not remove access."); }
                });
              }).catch(function () { btn.disabled = false; sessionToast(NETWORK); });
            });
            actions.appendChild(btn);
            li.appendChild(main);
            li.appendChild(actions);
            ul.appendChild(li);
          });
        });
      }).catch(function () {
        ul.textContent = "";
        var fail = document.createElement("li");
        fail.className = "empty-hint";
        fail.textContent = NETWORK;
        ul.appendChild(fail);
      });
    }
    if ($("sessions")) loadSessions();
    if ($("connected-apps")) loadConnectedApps();
    if ($("session-detail-close")) $("session-detail-close").addEventListener("click", closeSessionDetail);
    if ($("session-detail-backdrop")) $("session-detail-backdrop").addEventListener("click", closeSessionDetail);
    if ($("session-detail-revoke")) $("session-detail-revoke").addEventListener("click", function () {
      var s = openSession;
      var btn = $("session-detail-revoke");
      var err = $("session-detail-error");
      if (!s || !btn) return;
      btn.disabled = true;
      btn.textContent = "Signing out…";
      if (err) { err.hidden = true; err.textContent = ""; }
      post("/api/me/sessions/revoke", { id: s.id }).then(function (r) {
        return readJson(r).then(function (body) {
          if (!r.ok) {
            btn.disabled = false;
            btn.textContent = "Sign out this device";
            if (err) { err.textContent = (body && body.message) || "Could not sign out that device."; err.hidden = false; }
            return;
          }
          closeSessionDetail();
          if (body && body.current) { window.location.assign("/sign-in"); return; }
          sessionToast("Signed out " + (s.deviceLabel || "that device") + ".");
          loadSessions();
        });
      }).catch(function () {
        btn.disabled = false;
        btn.textContent = "Sign out this device";
        if (err) { err.textContent = NETWORK; err.hidden = false; }
      });
    });
    if ($("sign-out-everywhere")) $("sign-out-everywhere").addEventListener("click", function () {
      askConfirm("Sign out everywhere", "Sign out of LifeSmart on every device, including this one?", "Sign out", function () {
        post("/api/auth/revoke-sessions").finally(function () { window.location.assign("/sign-in"); });
      });
    });
    if ($("sign-out-others")) $("sign-out-others").addEventListener("click", function () {
      askConfirm("Sign out all other devices", "Sign out of LifeSmart on every device except this one?", "Sign out others", function () {
        post("/api/me/sessions/revoke-others").then(function (r) {
          return readJson(r).then(function (body) {
            if (!r.ok) { sessionToast((body && body.message) || "Could not sign out other devices."); return; }
            var n = body && typeof body.count === "number" ? body.count : 0;
            sessionToast(n ? ("Signed out " + n + " other device" + (n === 1 ? "" : "s") + ".") : "No other devices were signed in.");
            loadSessions();
          });
        }).catch(function () { sessionToast(NETWORK); });
      });
    });

    // ---------- two-step sign-in and passkeys (Security page)
    var hash = (window.location.hash || "").replace(/^#/, "");
    if (hash) {
      var target = $(hash) || $(hash + "-details");
      if (target) {
        var block = target.closest ? target.closest("details") : null;
        if (!block && target.tagName === "DETAILS") block = target;
        if (block) block.open = true;
        if (target.scrollIntoView) target.scrollIntoView({ block: "start" });
      }
    }

    if ($("h-2fa")) (function () {
      var summary = $("mfa-summary");
      function say(el, message) { if (el) el.textContent = message; }
      function formStatus(f) { return f.querySelector(".form-status"); }
      function apiMessage(data, fallback) { return (data && data.message) || fallback; }
      function showCodes(codes) {
        var box = $("backup-codes"), list = $("backup-list");
        list.textContent = "";
        codes.forEach(function (c) { var li = document.createElement("li"); li.textContent = c; list.appendChild(li); });
        box.hidden = false;
        box.scrollIntoView({ block: "nearest" });
      }
      $("backup-copy").addEventListener("click", function () {
        var text = Array.prototype.map.call($("backup-list").children, function (li) { return li.textContent; }).join("\n");
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(function () { $("backup-copy").textContent = "Copied"; });
      });

      function refresh() {
        return Promise.all([getJson("/api/session"), getJson("/api/auth/passkey/list-user-passkeys")]).then(function (r) {
          var s = r[0] || {}, keys = r[1] || [], m = s.mfa || {};
          renderPasskeys(keys);
          $("totp-off").hidden = !!m.totp || !$("totp-setup").hidden;
          $("totp-on").hidden = !m.totp;
          var parts = [];
          if (m.passkeys) parts.push(m.passkeys === 1 ? "1 passkey" : m.passkeys + " passkeys");
          if (m.totp) parts.push("an authenticator app");
          var text = parts.length ? "You sign in with " + parts.join(" and ") + " as well as your password." : "You only have your password. Add a passkey or an authenticator app to protect your account.";
          if (m.required) text += m.state === "compliant" ? " Your role requires this, and you're covered." : " Your role requires this.";
          say(summary, text);
        });
      }
      function renderPasskeys(keys) {
        var ul = $("passkeys"); ul.textContent = "";
        if (!keys.length) { var none = document.createElement("li"); none.className = "muted"; none.textContent = "No passkeys yet."; ul.appendChild(none); }
        keys.forEach(function (k) {
          var li = document.createElement("li");
          var label = document.createElement("span");
          var added = k.createdAt ? " · added " + new Date(k.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : "";
          label.textContent = (k.name || "Passkey") + added + (k.backedUp ? " · synced" : "");
          li.appendChild(label);
          var actions = document.createElement("span"); actions.className = "row";
          var rename = document.createElement("button"); rename.type = "button"; rename.className = "btn btn-outline btn-small"; rename.textContent = "Rename";
          rename.setAttribute("aria-label", "Rename " + (k.name || "passkey"));
          rename.addEventListener("click", function () {
            var input = document.createElement("input"); input.type = "text"; input.value = k.name || ""; input.maxLength = 60; input.setAttribute("aria-label", "Passkey name");
            var save = document.createElement("button"); save.type = "button"; save.className = "btn btn-primary btn-small"; save.textContent = "Save";
            li.textContent = ""; li.appendChild(input); li.appendChild(save); input.focus();
            save.addEventListener("click", function () {
              var name = input.value.trim().slice(0, 60);
              if (!name) { refresh(); return; }
              post("/api/auth/passkey/update-passkey", { id: k.id, name: name }).then(refresh);
            });
          });
          var remove = document.createElement("button"); remove.type = "button"; remove.className = "btn btn-outline btn-small"; remove.textContent = "Remove";
          remove.setAttribute("aria-label", "Remove " + (k.name || "passkey"));
          remove.addEventListener("click", function () {
            askConfirm("Remove passkey", "Remove " + (k.name || "this passkey") + "? You won't be able to sign in with it any more.", "Remove", function () {
              post("/api/auth/passkey/delete-passkey", { id: k.id }).then(readJson).then(function (d) {
                if (d && d.code === "MFA_REQUIRED_FOR_ROLE") say($("passkey-msg"), apiMessage(d, "Add another passkey or an authenticator app first."));
                refresh();
              });
            });
          });
          actions.appendChild(rename); actions.appendChild(remove); li.appendChild(actions);
          ul.appendChild(li);
        });
      }

      var pkForm = $("passkey-form");
      if (passkeysSupported) pkForm.hidden = false; else $("passkey-unsupported").hidden = false;
      pkForm.addEventListener("submit", function (event) {
        event.preventDefault();
        var msg = $("passkey-msg"), btn = pkForm.querySelector("button[type=submit]");
        var name = String(new FormData(pkForm).get("passkeyName") || "").trim().slice(0, 60);
        btn.disabled = true; say(msg, "");
        fetch("/api/auth/passkey/generate-register-options" + (name ? "?name=" + encodeURIComponent(name) : ""), { credentials: "include" })
          .then(function (r) { return r.ok ? r.json() : Promise.reject(new Error("options")); })
          .then(function (options) { return navigator.credentials.create({ publicKey: creationOptions(options) }); })
          .then(function (cred) {
            if (!cred) return Promise.reject(new Error("none"));
            return post("/api/auth/passkey/verify-registration", { response: attestationJson(cred), name: name || undefined });
          })
          .then(readJson).then(function (d) {
            if (d && d.credentialID) { say(msg, "Passkey added."); pkForm.reset(); return refresh().then(function () { if ($("mfa-banner")) window.location.reload(); }); }
            say(msg, apiMessage(d, "That passkey couldn't be added. Try again."));
          })
          .catch(function (e) {
            say(msg, e && e.name === "NotAllowedError" ? "Cancelled. Nothing was added." : e && e.name === "InvalidStateError" ? "This device already has a passkey for your account." : "That passkey couldn't be added. Try again.");
          })
          .then(function () { btn.disabled = false; });
      });

      var startForm = $("totp-start-form");
      startForm.addEventListener("submit", function (event) {
        event.preventDefault();
        clearErrors(startForm);
        var password = String(new FormData(startForm).get("totpPassword") || "");
        if (!password) { fieldError(startForm, "totpPassword", "Enter your password."); return; }
        var st = formStatus(startForm); say(st, "");
        post("/api/auth/two-factor/enable", { password: password }).then(function (res) {
          return readJson(res).then(function (d) {
            if (!res.ok || !d || !d.totpURI) { say(st, res.status === 400 || res.status === 401 ? "That password isn't right." : apiMessage(d, "Couldn't start setup. Try again.")); return; }
            pendingCodes = d.backupCodes || [];
            startForm.reset();
            var secret = ""; try { secret = new URL(d.totpURI).searchParams.get("secret") || ""; } catch (e) {}
            $("totp-secret").textContent = secret;
            $("totp-open").setAttribute("href", d.totpURI);
            $("totp-qr").textContent = "";
            post("/api/security/totp-qr", { uri: d.totpURI }).then(readJson).then(function (q) { if (q && q.svg) $("totp-qr").innerHTML = q.svg; });
            $("totp-off").hidden = true; $("totp-setup").hidden = false;
            var c = $("totp-setup").querySelector("[name=totpCode]"); if (c) c.focus();
          });
        }).catch(function () { say(st, NETWORK); });
      });
      var pendingCodes = [];
      var verifyForm = $("totp-verify-form");
      verifyForm.addEventListener("submit", function (event) {
        event.preventDefault();
        clearErrors(verifyForm);
        var code = String(new FormData(verifyForm).get("totpCode") || "").replace(/\s+/g, "");
        if (!code) { fieldError(verifyForm, "totpCode", "Enter the code from your app."); return; }
        var st = formStatus(verifyForm); say(st, "");
        post("/api/auth/two-factor/verify-totp", { code: code }).then(function (res) {
          return readJson(res).then(function (d) {
            if (!res.ok) { say(st, "That code didn't match. Check the time on your phone and try again."); return; }
            verifyForm.reset(); $("totp-setup").hidden = true;
            showCodes(pendingCodes); pendingCodes = [];
            return refresh();
          });
        }).catch(function () { say(st, NETWORK); });
      });

      var manage = $("totp-manage-form");
      function managePassword() {
        clearErrors(manage);
        var pw = String(new FormData(manage).get("totpManagePassword") || "");
        if (!pw) fieldError(manage, "totpManagePassword", "Enter your password.");
        return pw;
      }
      $("backup-regenerate").addEventListener("click", function () {
        var pw = managePassword(); if (!pw) return;
        var st = formStatus(manage); say(st, "");
        post("/api/auth/two-factor/generate-backup-codes", { password: pw }).then(function (res) {
          return readJson(res).then(function (d) {
            if (!res.ok || !d || !d.backupCodes) { say(st, "That password isn't right."); return; }
            manage.reset(); showCodes(d.backupCodes); say(st, "New codes made. The old ones no longer work.");
          });
        }).catch(function () { say(st, NETWORK); });
      });
      $("totp-disable").addEventListener("click", function () {
        var pw = managePassword(); if (!pw) return;
        var st = formStatus(manage); say(st, "");
        askConfirm("Turn off two-step sign-in", "You'll only need your password to sign in. Your backup codes stop working.", "Turn off", function () {
          post("/api/auth/two-factor/disable", { password: pw }).then(function (res) {
            return readJson(res).then(function (d) {
              if (!res.ok) { say(st, d && d.code === "MFA_REQUIRED_FOR_ROLE" ? apiMessage(d, "Your role requires it.") : "That password isn't right."); return; }
              manage.reset(); $("backup-codes").hidden = true; say(st, "Two-step sign-in is off.");
              return refresh();
            });
          }).catch(function () { say(st, NETWORK); });
        });
      });
      refresh();
    })();

    var del = $("delete-form");
    if (del) del.addEventListener("submit", function (e) {
      e.preventDefault(); clearErrors(del);
      var fd = new FormData(del);
      if (String(fd.get("confirm") || "").trim() !== "DELETE") { fieldError(del, "confirm", "Type DELETE in capitals to confirm.").focus(); return; }
      var body = { callbackURL: "/sign-in" };
      if (!$("delete-password").hidden) {
        if (!fd.get("deletePassword")) { fieldError(del, "deletePassword", "Enter your password.").focus(); return; }
        body.password = fd.get("deletePassword");
      }
      post("/api/auth/delete-user", body).then(function (res) {
        return readJson(res).then(function (data) {
          if (res.ok) { window.location.assign("/sign-in?deleted=1"); return; }
          var code = data && data.code;
          status(del, code === "INVALID_PASSWORD" ? "That password isn't right."
            : code === "SESSION_EXPIRED" ? "For your security, sign out and sign in again, then delete your account."
            : messageFor(res, data));
        });
      }).catch(function () { status(del, NETWORK); });
    });
  }
})();
`;

export { ADMIN_JS } from "./admin-client";

/** ES module that boots the vendored suite analytics helper when GA/CF ids are present. */
export const ANALYTICS_BOOT_JS = String.raw`"use strict";
import { initAnalytics, track, pageView } from "/assets/lifesmart-analytics.js";
var root = document.documentElement;
var ga4 = root.getAttribute("data-ga4") || "";
var cf = root.getAttribute("data-cf-beacon") || "";
var privacy = root.getAttribute("data-privacy-url") || "https://lifesmartfinance.com/privacy";
var domain = root.getAttribute("data-consent-domain") || "";
if (ga4 || cf) {
  initAnalytics({
    app: "accounts",
    audience: "teacher",
    ga4MeasurementId: ga4 || undefined,
    cloudflareBeaconToken: cf || undefined,
    privacyUrl: privacy,
    consentCookieDomain: domain || undefined,
  });
}
window.lsAnalytics = { track: track, pageView: pageView };
`;
