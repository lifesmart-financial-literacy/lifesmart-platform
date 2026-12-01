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
    Array.prototype.forEach.call(form.querySelectorAll("[aria-invalid]"), function (e) { e.removeAttribute("aria-invalid"); });
    var err = form.querySelector(".form-error"); if (err) err.hidden = true;
  }
  function fieldError(form, name, message) {
    var input = form.querySelector("[name=" + name + "]");
    var err = $("f-" + name + "-err");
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
    form.addEventListener("submit", function (event) {
      event.preventDefault();
      clearErrors(form);
      var mode = form.getAttribute("data-mode");
      var fd = new FormData(form);
      var email = String(fd.get("email") || "").trim();
      var password = String(fd.get("password") || "");
      var name = String(fd.get("name") || "").trim();
      var first = null;
      if (mode !== "sign-in" && !name) first = first || fieldError(form, "name", "Enter your name.");
      if (!EMAIL.test(email)) first = first || fieldError(form, "email", "Enter an email address like name@example.com.");
      if (mode === "sign-in") {
        if (!password) first = first || fieldError(form, "password", "Enter your password.");
      } else if (!checkNewPassword(form, "password")) {
        first = first || form.querySelector("[name=password]");
      }
      var consent = form.querySelector("[name=consent]");
      if (consent && !consent.checked) first = first || fieldError(form, "consent", "Please agree to continue.");
      if (first) { first.focus(); return; }

      var button = form.querySelector("button[type=submit]");
      button.disabled = true;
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
          if (!res.ok) { showError(messageFor(res, data)); button.disabled = false; return; }
          var next = continuation(data);
          if (mode === "invite") { window.location.assign(redirect && redirect !== "/" ? redirect : "/?welcome=1"); return; }
          if (mode === "sign-up" && data && data.user && !data.user.emailVerified) {
            window.location.assign("/check-email?email=" + encodeURIComponent(email) + "&continue=" + encodeURIComponent(next));
            return;
          }
          window.location.assign(next);
        });
      }).catch(function () { showError(NETWORK); button.disabled = false; });
    });
    // Clear a field's error as soon as it changes.
    form.addEventListener("input", function (e) {
      var t = e.target; if (!t || !t.name) return;
      t.removeAttribute("aria-invalid");
      var err = $("f-" + t.name + "-err"); if (err) err.hidden = true;
    });
  }

  var google = $("google");
  if (google) {
    google.addEventListener("click", function () {
      google.disabled = true;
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

  // ---------- consent (OIDC)
  function consent(accept) {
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
  var forgot = $("forgot-form");
  if (forgot) {
    forgot.addEventListener("submit", function (event) {
      event.preventDefault();
      clearErrors(forgot);
      var email = String(new FormData(forgot).get("email") || "").trim();
      if (!EMAIL.test(email)) { fieldError(forgot, "email", "Enter the email for your account.").focus(); return; }
      post("/api/auth/request-password-reset", { email: email, redirectTo: window.location.origin + "/reset-password" })
        .then(function (res) {
          if (res.status === 429) { showError("Too many attempts. Wait a minute and try again."); return; }
          forgot.hidden = true;
          $("sent").hidden = false;
        })
        .catch(function () { showError(NETWORK); });
    });
  }
  var reset = $("reset-form");
  if (reset) {
    reset.addEventListener("submit", function (event) {
      event.preventDefault();
      clearErrors(reset);
      if (!checkNewPassword(reset, "password")) { reset.querySelector("[name=password]").focus(); return; }
      var password = String(new FormData(reset).get("password") || "");
      post("/api/auth/reset-password", { newPassword: password, token: reset.getAttribute("data-token") })
        .then(function (res) {
          if (res.ok) { reset.hidden = true; $("done").hidden = false; return; }
          showError(res.status === 400 ? "That reset link has expired. Request a new one." : "Something went wrong. Please try again.");
        })
        .catch(function () { showError(NETWORK); });
    });
  }

  // ---------- resend confirmation (check-email and account pages)
  var resend = $("resend-verification");
  if (resend) {
    resend.addEventListener("click", function () {
      var holder = $("check-email") || $("account-email");
      var email = holder && holder.getAttribute("data-email");
      if (!email) return;
      resend.disabled = true;
      post("/api/auth/send-verification-email", { email: email, callbackURL: "/?verified=1" })
        .then(function (res) {
          if (res.status === 429) { showError("Too many emails. Wait a minute and try again."); resend.disabled = false; return; }
          $("verify-sent").hidden = false;
          setTimeout(function () { resend.disabled = false; }, 30000);
        })
        .catch(function () { resend.disabled = false; showError(NETWORK); });
    });
  }

  if ($("sign-out")) {
    post("/api/auth/sign-out").finally(function () { window.location.assign(redirect); });
  }

  // ---------- account page
  if (pageKind === "account") account();

  function account() {
    var nameForm = $("name-form");
    nameForm.addEventListener("submit", function (e) {
      e.preventDefault(); clearErrors(nameForm);
      var name = String(new FormData(nameForm).get("name") || "").trim();
      if (!name) { fieldError(nameForm, "name", "Enter your name.").focus(); return; }
      post("/api/auth/update-user", { name: name }).then(function (res) {
        status(nameForm, res.ok ? "Saved." : "Couldn't save your name. Try again.");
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

    var me = $("account-email").getAttribute("data-email");
    getJson("/api/auth/list-accounts").then(function (accounts) {
      accounts = accounts || [];
      var hasPassword = accounts.some(function (a) { return a.providerId === "credential"; });
      var hasGoogle = accounts.some(function (a) { return a.providerId === "google"; });
      $("password-change").hidden = !hasPassword;
      $("password-set").hidden = hasPassword;
      $("delete-password").hidden = !hasPassword;
      var gs = $("google-status");
      if (gs) {
        gs.textContent = hasGoogle ? "Connected" : "Not connected";
        $("google-link").hidden = hasGoogle;
        $("google-unlink").hidden = !(hasGoogle && hasPassword);
      }
    });

    var pwForm = $("password-form");
    pwForm.addEventListener("submit", function (e) {
      e.preventDefault(); clearErrors(pwForm);
      var fd = new FormData(pwForm);
      if (!String(fd.get("currentPassword") || "")) { fieldError(pwForm, "currentPassword", "Enter your current password.").focus(); return; }
      if (!checkNewPassword(pwForm, "newPassword")) { pwForm.querySelector("[name=newPassword]").focus(); return; }
      post("/api/auth/change-password", { currentPassword: fd.get("currentPassword"), newPassword: fd.get("newPassword"), revokeOtherSessions: true })
        .then(function (res) {
          return readJson(res).then(function (data) {
            if (res.ok) { pwForm.reset(); status(pwForm, "Password changed. Other devices have been signed out."); loadSessions(); }
            else status(pwForm, res.status === 400 || res.status === 401 ? "Your current password isn't right." : messageFor(res, data));
          });
        }).catch(function () { status(pwForm, NETWORK); });
    });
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

    getJson("/api/me/apps").then(function (d) {
      var ul = $("apps"); ul.textContent = "";
      var apps = (d && d.apps) || [];
      if (!apps.length) { var li = document.createElement("li"); li.className = "muted"; li.textContent = "None yet. Apps appear here after you sign in to them with LifeSmart."; ul.appendChild(li); return; }
      apps.forEach(function (a) { var li = document.createElement("li"); li.textContent = a.name; ul.appendChild(li); });
    });

    function device(ua) {
      ua = ua || "";
      var browser = /Edg\//.test(ua) ? "Edge" : /Chrome\//.test(ua) ? "Chrome" : /Firefox\//.test(ua) ? "Firefox" : /Safari\//.test(ua) ? "Safari" : "Browser";
      var os = /iPhone|iPad/.test(ua) ? "iOS" : /Android/.test(ua) ? "Android" : /Windows/.test(ua) ? "Windows" : /Mac OS X/.test(ua) ? "macOS" : /Linux/.test(ua) ? "Linux" : "";
      return browser + (os ? " on " + os : "");
    }
    function loadSessions() {
      Promise.all([getJson("/api/auth/list-sessions"), getJson("/api/auth/get-session")]).then(function (r) {
        var sessions = r[0] || [], current = r[1] && r[1].session ? r[1].session.id : "";
        var ul = $("sessions"); ul.textContent = "";
        sessions.sort(function (a, b) { return new Date(b.createdAt) - new Date(a.createdAt); });
        sessions.forEach(function (s) {
          var li = document.createElement("li");
          var label = document.createElement("span");
          label.textContent = device(s.userAgent) + " · signed in " + new Date(s.createdAt).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
          li.appendChild(label);
          if (s.id === current) {
            var b = document.createElement("span"); b.className = "badge ok"; b.textContent = "This device"; li.appendChild(b);
          } else {
            var btn = document.createElement("button"); btn.type = "button"; btn.className = "btn btn-outline btn-small"; btn.textContent = "Sign out";
            btn.setAttribute("aria-label", "Sign out " + label.textContent);
            btn.addEventListener("click", function () { post("/api/auth/revoke-session", { token: s.token }).then(loadSessions); });
            li.appendChild(btn);
          }
          ul.appendChild(li);
        });
      });
    }
    loadSessions();
    $("sign-out-everywhere").addEventListener("click", function () {
      if (!window.confirm("Sign out of LifeSmart on every device, including this one?")) return;
      post("/api/auth/revoke-sessions").finally(function () { window.location.assign("/sign-in"); });
    });

    var del = $("delete-form");
    del.addEventListener("submit", function (e) {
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

export const ADMIN_JS = String.raw`"use strict";
(function () {
  function $(id) { return document.getElementById(id); }
  function post(path, body) {
    return fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (data) { return { res: res, data: data || {} }; }); });
  }
  function get(path) { return fetch(path, { credentials: "include" }).then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); }); }
  var statusEl = $("admin-status");
  function say(msg) { statusEl.textContent = msg; statusEl.hidden = !msg; }
  function fail(r) { say((r.data && r.data.message) || ("That didn't work (" + (r.data && r.data.error || r.res.status) + ").")); }
  function day(iso) { return iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : ""; }
  function when(iso) { return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }
  function cell(tr, text, cls) { var td = document.createElement("td"); td.textContent = text == null ? "" : String(text); if (cls) td.className = cls; tr.appendChild(td); return td; }
  function button(td, label, aria, onClick) {
    var b = document.createElement("button"); b.type = "button"; b.className = "btn btn-outline btn-small"; b.textContent = label;
    b.setAttribute("aria-label", aria); b.addEventListener("click", function () { b.disabled = true; onClick(b); }); td.appendChild(b); return b;
  }
  function empty(tbody, cols, text) { tbody.textContent = ""; var tr = document.createElement("tr"); var td = cell(tr, text, "muted"); td.colSpan = cols; tbody.appendChild(tr); }
  function denied(e) { if (e === 401) window.location.assign("/sign-in?redirect=/admin"); else say("You don't have access to the admin area."); }

  function loadInvites() {
    get("/api/admin/invites").then(function (d) {
      var tb = $("invite-rows"); tb.textContent = "";
      if (!d.invites.length) return empty(tb, 7, "No invites yet.");
      d.invites.forEach(function (i) {
        var tr = document.createElement("tr");
        cell(tr, i.email + (i.name ? " (" + i.name + ")" : ""));
        cell(tr, i.jobTitle || "");
        cell(tr, typeLabel(i.employeeType));
        cell(tr, i.status);
        cell(tr, day(i.sentAt));
        cell(tr, i.status === "pending" ? day(i.expiresAt) : "");
        var td = cell(tr, "");
        if (i.status === "pending" || i.status === "expired") {
          button(td, "Resend", "Resend invite to " + i.email, function (b) {
            post("/api/admin/invites/" + i.id + "/resend").then(function (r) { b.disabled = false; if (r.res.ok) { say("New invite sent to " + i.email + "."); loadInvites(); loadAudit(); loadEmails(); } else fail(r); });
          });
        }
        if (i.status === "pending") {
          button(td, "Revoke", "Revoke invite for " + i.email, function (b) {
            if (!window.confirm("Revoke the invite for " + i.email + "? Their link will stop working.")) { b.disabled = false; return; }
            post("/api/admin/invites/" + i.id + "/revoke").then(function (r) { if (r.res.ok) { say("Invite revoked."); loadInvites(); loadAudit(); } else { b.disabled = false; fail(r); } });
          });
        }
        tb.appendChild(tr);
      });
    }, denied);
  }
  $("invite-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, email = f.inviteEmail.value.trim(), name = f.inviteName.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { say("Enter a valid email address."); f.inviteEmail.focus(); return; }
    var btn = f.querySelector("button"); btn.disabled = true;
    post("/api/admin/invites", { email: email, name: name, jobTitle: f.inviteTitle.value.trim(), employeeType: f.inviteType.value, roleIds: checkedRoleIds("invite-roles") }).then(function (r) {
      btn.disabled = false;
      if (r.res.ok) { f.reset(); say("Invite sent to " + email + "."); } else fail(r);
      loadInvites(); loadAudit(); loadEmails();
    });
  });

  var offset = 0;
  function loadUsers() {
    var q = $("f-q").value.trim();
    get("/api/admin/users?q=" + encodeURIComponent(q) + "&offset=" + offset).then(function (d) {
      var tb = $("user-rows"); tb.textContent = "";
      if (!d.users.length) return empty(tb, 8, "No users found.");
      d.users.forEach(function (u) {
        var tr = document.createElement("tr");
        cell(tr, u.email + (u.emailVerified ? "" : " (unconfirmed)"));
        cell(tr, u.name);
        var titleTd = cell(tr, "");
        var titleIn = document.createElement("input"); titleIn.type = "text"; titleIn.value = u.jobTitle || ""; titleIn.setAttribute("aria-label", "Job title for " + u.email); titleIn.maxLength = 120; titleTd.appendChild(titleIn);
        var typeTd = cell(tr, "");
        var typeIn = typeSelect(u.employeeType); typeIn.setAttribute("aria-label", "Employee type for " + u.email); typeTd.appendChild(typeIn);
        cell(tr, roleLabel(u));
        cell(tr, u.disabled ? "Disabled" : "Active");
        cell(tr, day(u.createdAt));
        var td = cell(tr, "");
        button(td, "Save staff", "Save job title and type for " + u.email, function (b) {
          post("/api/admin/users/" + u.id + "/staff", { jobTitle: titleIn.value.trim(), employeeType: typeIn.value }).then(function (r) {
            b.disabled = false;
            if (r.res.ok) { say("Updated staff details for " + u.email + "."); loadUsers(); loadAudit(); } else fail(r);
          });
        });
        var action = u.disabled ? "enable" : "disable";
        button(td, u.disabled ? "Enable" : "Disable", (u.disabled ? "Enable " : "Disable ") + u.email, function (b) {
          if (action === "disable" && !window.confirm("Disable " + u.email + "? They'll be signed out everywhere and can't sign in until enabled.")) { b.disabled = false; return; }
          post("/api/admin/users/" + u.id + "/" + action).then(function (r) { if (r.res.ok) { say(u.email + (action === "disable" ? " disabled." : " enabled.")); loadUsers(); loadAudit(); } else { b.disabled = false; fail(r); } });
        });
        tb.appendChild(tr);
        if (can.usersRoles || (u.permissions && u.permissions.length)) {
          var extra = document.createElement("tr");
          var box = document.createElement("td");
          box.colSpan = 8;
          box.className = "user-perms";
          box.appendChild(userPermsPanel(u));
          extra.appendChild(box);
          tb.appendChild(extra);
        }
      });
    }, denied);
  }
  $("user-search").addEventListener("submit", function (e) { e.preventDefault(); offset = 0; loadUsers(); });

  function loadDomains() {
    get("/api/admin/domains").then(function (d) {
      var ul = $("domain-rows"); ul.textContent = "";
      if (!d.domains.length) { var li = document.createElement("li"); li.className = "muted"; li.textContent = "None. Sign-up is invite-only."; ul.appendChild(li); return; }
      d.domains.forEach(function (x) {
        var li = document.createElement("li"); var s = document.createElement("span");
        s.textContent = "@" + x.domain + (x.note ? " · " + x.note : ""); li.appendChild(s);
        button(li, "Remove", "Remove " + x.domain, function (b) {
          if (!window.confirm("Stop allowing sign-up for @" + x.domain + "?")) { b.disabled = false; return; }
          post("/api/admin/domains/" + encodeURIComponent(x.domain) + "/remove").then(function (r) { if (r.res.ok) { say("Removed " + x.domain + "."); loadDomains(); loadAudit(); } else { b.disabled = false; fail(r); } });
        });
        ul.appendChild(li);
      });
    }, denied);
  }
  $("domain-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target;
    post("/api/admin/domains", { domain: f.domain.value, note: f.note.value }).then(function (r) {
      if (r.res.ok) { f.reset(); say("Added " + r.data.domain + "."); loadDomains(); loadAudit(); } else fail(r);
    });
  });

  var TYPE_LABELS = { intern: "Intern", "full-time": "Full-time", "part-time": "Part-time", fractional: "Fractional", contractor: "Contractor" };
  function typeLabel(v) { return (v && TYPE_LABELS[v]) || v || ""; }
  function typeSelect(current) {
    var s = document.createElement("select");
    [["", "Not set"], ["intern", "Intern"], ["full-time", "Full-time"], ["part-time", "Part-time"], ["fractional", "Fractional"], ["contractor", "Contractor"]].forEach(function (o) {
      var opt = document.createElement("option"); opt.value = o[0]; opt.textContent = o[1]; if (o[0] === (current || "")) opt.selected = true; s.appendChild(opt);
    });
    return s;
  }

  function loadEmails() {
    get("/api/admin/emails").then(function (d) {
      renderEmails(d.emails || []);
    }, function () {});
  }
  function renderEmails(list) {
    var tb = $("email-rows"); tb.textContent = "";
    if (!list.length) return empty(tb, 7, "No emails logged yet.");
    list.forEach(function (e) {
      var tr = document.createElement("tr");
      cell(tr, when(e.sentAt));
      cell(tr, e.to);
      cell(tr, e.template || "");
      cell(tr, e.subject || "");
      cell(tr, e.status || "");
      cell(tr, e.resendId || "", "muted");
      var td = cell(tr, "");
      if (e.resendId) {
        button(td, "Refresh", "Refresh status for " + e.to, function (b) {
          post("/api/admin/emails/" + e.id + "/refresh").then(function (r) {
            b.disabled = false;
            if (r.res.ok) { say("Updated status for " + e.to + ": " + r.data.email.status + "."); loadEmails(); } else fail(r);
          });
        });
      }
      tb.appendChild(tr);
    });
  }
  $("refresh-emails").addEventListener("click", function () {
    var b = $("refresh-emails"); b.disabled = true;
    post("/api/admin/emails/refresh").then(function (r) {
      b.disabled = false;
      if (r.res.ok) { say("Refreshed " + (r.data.updated || 0) + " email status" + (r.data.updated === 1 ? "" : "es") + "."); renderEmails(r.data.emails || []); } else fail(r);
    });
  });

  function loadAudit() {
    get("/api/admin/audit").then(function (d) {
      var tb = $("audit-rows"); tb.textContent = "";
      if (!d.entries.length) return empty(tb, 4, "Nothing yet.");
      d.entries.forEach(function (a) {
        var tr = document.createElement("tr");
        cell(tr, when(a.createdAt)); cell(tr, a.actorEmail || "system"); cell(tr, a.action); cell(tr, a.target);
        tb.appendChild(tr);
      });
    }, function () {});
  }


  var can = {};
  var allRoles = [];
  var catalogue = [];
  function roleLabel(u) {
    if (u.roles && u.roles.length) return u.roles.map(function (r) { return r.name; }).join(", ");
    return u.role || "user";
  }
  function checkedRoleIds(containerId) {
    var ids = [];
    var root = $(containerId);
    if (!root) return ids;
    Array.prototype.forEach.call(root.querySelectorAll("input[type=checkbox]:checked"), function (el) { ids.push(el.value); });
    return ids;
  }
  function roleCheckboxes(containerId, selected) {
    var root = $(containerId);
    if (!root) return;
    root.className = "role-checks";
    root.textContent = "";
    var selectedIds = selected || [];
    allRoles.forEach(function (r) {
      var lab = document.createElement("label");
      var cb = document.createElement("input");
      cb.type = "checkbox"; cb.value = r.id;
      if (selectedIds.indexOf(r.id) !== -1) cb.checked = true;
      lab.appendChild(cb);
      lab.appendChild(document.createTextNode(" " + r.name));
      root.appendChild(lab);
    });
    if (!allRoles.length) root.textContent = "No roles yet.";
  }
  function permissionChecks(container, selected, readOnly) {
    container.textContent = "";
    container.className = "perm-groups";
    var selectedSet = {};
    (selected || []).forEach(function (k) { selectedSet[k] = true; });
    catalogue.forEach(function (group) {
      var box = document.createElement("div"); box.className = "perm-group";
      var h = document.createElement("h3"); h.textContent = group.label; box.appendChild(h);
      group.permissions.forEach(function (p) {
        var lab = document.createElement("label");
        var cb = document.createElement("input");
        cb.type = "checkbox"; cb.value = p.key;
        cb.checked = !!selectedSet[p.key];
        if (readOnly) cb.disabled = true;
        lab.appendChild(cb);
        lab.appendChild(document.createTextNode(" " + p.label));
        lab.title = p.key;
        box.appendChild(lab);
      });
      container.appendChild(box);
    });
  }
  function userPermsPanel(u) {
    var wrap = document.createElement("div");
    var rolesBox = document.createElement("div");
    rolesBox.id = "roles-for-" + u.id;
    wrap.appendChild(rolesBox);
    if (can.usersRoles) {
      var save = document.createElement("button");
      save.type = "button"; save.className = "btn btn-outline btn-small"; save.textContent = "Save roles";
      save.addEventListener("click", function () {
        save.disabled = true;
        post("/api/admin/users/" + u.id + "/roles", { roleIds: checkedRoleIds("roles-for-" + u.id) }).then(function (r) {
          save.disabled = false;
          if (r.res.ok) { say("Updated roles for " + u.email + "."); loadUsers(); loadAudit(); } else fail(r);
        });
      });
      wrap.appendChild(save);
    }
    var det = document.createElement("details");
    var sum = document.createElement("summary");
    sum.textContent = "Effective permissions (" + ((u.permissions && u.permissions.length) || 0) + ")";
    det.appendChild(sum);
    var ul = document.createElement("ul"); ul.className = "perm-list";
    (u.permissions || []).forEach(function (k) { var li = document.createElement("li"); var code = document.createElement("code"); code.textContent = k; li.appendChild(code); ul.appendChild(li); });
    det.appendChild(ul);
    wrap.appendChild(det);
    if (can.usersRoles) {
      var ov = document.createElement("form");
      ov.className = "grid-form";
      var sel = document.createElement("select"); sel.setAttribute("aria-label", "Override permission for " + u.email);
      var blank = document.createElement("option"); blank.value = ""; blank.textContent = "Permission…"; sel.appendChild(blank);
      catalogue.forEach(function (group) {
        group.permissions.forEach(function (p) {
          var opt = document.createElement("option"); opt.value = p.key; opt.textContent = group.label + " · " + p.label; sel.appendChild(opt);
        });
      });
      var effect = document.createElement("select"); effect.setAttribute("aria-label", "Grant or deny");
      [["grant", "Grant"], ["deny", "Deny"]].forEach(function (o) { var opt = document.createElement("option"); opt.value = o[0]; opt.textContent = o[1]; effect.appendChild(opt); });
      var reason = document.createElement("input"); reason.type = "text"; reason.placeholder = "Reason (optional)"; reason.maxLength = 200;
      var add = document.createElement("button"); add.type = "submit"; add.className = "btn btn-outline btn-small"; add.textContent = "Add override";
      ov.appendChild(sel); ov.appendChild(effect); ov.appendChild(reason); ov.appendChild(add);
      ov.addEventListener("submit", function (e) {
        e.preventDefault();
        if (!sel.value) { say("Choose a permission to override."); return; }
        add.disabled = true;
        post("/api/admin/users/" + u.id + "/overrides", { permission: sel.value, effect: effect.value, reason: reason.value }).then(function (r) {
          add.disabled = false;
          if (r.res.ok) { say("Saved override for " + u.email + "."); loadUsers(); loadAudit(); } else fail(r);
        });
      });
      wrap.appendChild(ov);
      (u.overrides || []).forEach(function (o) {
        var line = document.createElement("p");
        line.textContent = (o.effect === "deny" ? "Deny" : "Grant") + " " + o.permission + (o.reason ? " (" + o.reason + ")" : "");
        var rm = document.createElement("button"); rm.type = "button"; rm.className = "btn btn-outline btn-small"; rm.textContent = "Remove";
        rm.addEventListener("click", function () {
          post("/api/admin/users/" + u.id + "/overrides/delete", { permission: o.permission }).then(function (r) {
            if (r.res.ok) { say("Removed override."); loadUsers(); loadAudit(); } else fail(r);
          });
        });
        line.appendChild(rm);
        wrap.appendChild(line);
      });
    }
    setTimeout(function () { roleCheckboxes("roles-for-" + u.id, u.roleIds || []); }, 0);
    return wrap;
  }

  function renderRoleCards() {
    var root = $("role-cards");
    if (!root) return;
    root.textContent = "";
    allRoles.forEach(function (r) {
      var card = document.createElement("article"); card.className = "role-card";
      var head = document.createElement("header");
      var title = document.createElement("h3"); title.textContent = r.name + (r.isSystem ? " (default)" : "");
      head.appendChild(title);
      card.appendChild(head);
      if (r.description) { var d = document.createElement("p"); d.className = "hint"; d.textContent = r.description; card.appendChild(d); }
      var nameIn = document.createElement("input"); nameIn.type = "text"; nameIn.value = r.name; nameIn.maxLength = 60; nameIn.setAttribute("aria-label", "Name for " + r.name);
      card.appendChild(nameIn);
      var descIn = document.createElement("input"); descIn.type = "text"; descIn.value = r.description || ""; descIn.maxLength = 240; descIn.setAttribute("aria-label", "Description for " + r.name);
      card.appendChild(descIn);
      var perms = document.createElement("div");
      permissionChecks(perms, r.permissions || [], r.id === "admin" || !can.rolesManage);
      card.appendChild(perms);
      if (can.rolesManage) {
        var actions = document.createElement("p");
        var save = document.createElement("button"); save.type = "button"; save.className = "btn btn-secondary btn-small"; save.textContent = "Save role";
        save.addEventListener("click", function () {
          var keys = [];
          Array.prototype.forEach.call(perms.querySelectorAll("input:checked"), function (el) { keys.push(el.value); });
          post("/api/admin/roles/" + r.id, { name: nameIn.value.trim(), description: descIn.value.trim(), permissions: r.id === "admin" ? undefined : keys }).then(function (res) {
            if (res.res.ok) { say("Saved " + res.data.role.name + "."); loadRoleData(); loadAudit(); } else fail(res);
          });
        });
        actions.appendChild(save);
        if (!r.isSystem) {
          var del = document.createElement("button"); del.type = "button"; del.className = "btn btn-outline btn-small"; del.textContent = "Delete";
          del.addEventListener("click", function () {
            if (!window.confirm("Delete the role " + r.name + "? People keep their other roles.")) return;
            post("/api/admin/roles/" + r.id + "/delete").then(function (res) {
              if (res.res.ok) { say("Deleted " + r.name + "."); loadRoleData(); loadUsers(); loadAudit(); } else fail(res);
            });
          });
          actions.appendChild(del);
        }
        card.appendChild(actions);
      }
      root.appendChild(card);
    });
  }

  function loadRoleData() {
    return Promise.all([get("/api/admin/roles"), get("/api/admin/catalogue")]).then(function (r) {
      allRoles = r[0].roles || [];
      catalogue = r[1].groups || [];
      roleCheckboxes("invite-roles", []);
      renderRoleCards();
    }, function () {});
  }

  if ($("role-form")) $("role-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target;
    post("/api/admin/roles", { name: f.roleName.value.trim(), description: f.roleDescription.value.trim(), permissions: [] }).then(function (r) {
      if (r.res.ok) { f.reset(); say("Created " + r.data.role.name + ". Tick its permissions and save."); loadRoleData(); loadAudit(); } else fail(r);
    });
  });

  function applyCan() {
    document.querySelectorAll("nav.tabs a[data-can]").forEach(function (a) {
      var key = a.getAttribute("data-can");
      if (key && can[key] === false) a.classList.add("hidden-section");
    });
    [["invites", "invitesView"], ["users", "usersView"], ["roles", "rolesManage"], ["emails", "emailsView"], ["domains", "domains"], ["audit", "audit"]].forEach(function (pair) {
      var el = $(pair[0]);
      if (el && can[pair[1]] === false) el.classList.add("hidden-section");
    });
    if ($("invite-form") && can.invitesSend === false) $("invite-form").classList.add("hidden-section");
    if ($("refresh-emails") && can.emailsRefresh === false) $("refresh-emails").hidden = true;
  }

  get("/api/admin/me").then(function (d) {
    can = d.can || {};
    applyCan();
    loadRoleData().then(function () {
      if (can.invitesView !== false) loadInvites();
      if (can.usersView !== false) loadUsers();
      if (can.emailsView !== false) loadEmails();
      if (can.domains !== false) loadDomains();
      if (can.audit !== false) loadAudit();
    });
  }, denied);

})();
`;
