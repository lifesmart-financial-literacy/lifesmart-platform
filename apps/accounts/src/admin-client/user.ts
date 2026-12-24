export const ADMIN_USER_BODY = String.raw`
  function currentUserId() {
    var root = document.querySelector("main");
    return (root && root.getAttribute("data-entity-id")) || "";
  }
  reloadUser = function () {
    var id = currentUserId();
    if (!id) return;
    get("/api/admin/users/" + encodeURIComponent(id)).then(function (d) {
      paintUser(d.user, d.activity || []);
    }, function () { say("Could not load that person."); });
  }
  function paintUser(u, activity) {
    if ($("h-user")) $("h-user").textContent = u.name || u.email;
    if ($("desk-title")) $("desk-title").textContent = u.name || u.email;
    if ($("admin-title")) $("admin-title").textContent = u.name || u.email;
    var share = $("user-share");
    if (share) {
      share.hidden = false;
      share.textContent = "Shareable link: " + location.pathname;
    }
    var body = $("user-detail-body");
    if (!body) return;
    body.textContent = "";
    body.removeAttribute("aria-busy");
    body.appendChild(el("p", "item-meta", u.email + (u.emailVerified ? "" : " · unconfirmed") + " · joined " + day(u.createdAt)));
    if (can.usersStaff !== false) {
      var staff = el("form", "grid-form");
      var titleLab = el("label", "", "Job title"); titleLab.setAttribute("for", "staff-title-" + u.id);
      var titleIn = document.createElement("input"); titleIn.type = "text"; titleIn.id = "staff-title-" + u.id; titleIn.value = u.jobTitle || ""; titleIn.maxLength = 120; titleIn.setAttribute("aria-label", "Job title for " + u.email);
      var typeLab = el("label", "", "Employee type");
      var typeIn = typeSelect(u.employeeType); typeIn.setAttribute("aria-label", "Employee type for " + u.email);
      var field1 = el("div", "field"); field1.appendChild(titleLab); field1.appendChild(titleIn);
      var field2 = el("div", "field"); field2.appendChild(typeLab); field2.appendChild(typeIn);
      staff.appendChild(field1); staff.appendChild(field2);
      staff.appendChild(btn("Save staff details", "btn btn-secondary", null, function (b) {
        post("/api/admin/users/" + u.id + "/staff", { jobTitle: titleIn.value.trim(), employeeType: typeIn.value }).then(function (r) {
          b.disabled = false;
          if (r.res.ok) { say("Updated staff details for " + u.email + "."); } else fail(r);
        });
      }));
      body.appendChild(staff);
      var fullProfile = document.createElement("a");
      fullProfile.href = "/profile?user=" + encodeURIComponent(u.id);
      fullProfile.className = "btn btn-outline btn-small";
      fullProfile.textContent = "Edit full profile";
      fullProfile.style.marginTop = "8px";
      body.appendChild(fullProfile);
    } else {
      var summary = [u.jobTitle, typeLabel(u.employeeType)].filter(Boolean).join(" · ");
      if (summary) body.appendChild(el("p", "hint", summary));
    }
    var sessionBox = el("div", "home-block");
    sessionBox.appendChild(el("h3", "", "Devices"));
    var sessionList = el("ul", "card-list");
    sessionList.appendChild(el("li", "muted", "Loading devices…"));
    sessionBox.appendChild(sessionList);
    body.appendChild(sessionBox);
    get("/api/admin/users/" + u.id + "/sessions").then(function (d) {
      sessionList.textContent = "";
      var rows = (d && d.sessions) || [];
      if (!rows.length) { sessionList.appendChild(el("li", "muted", "No active devices.")); return; }
      rows.forEach(function (s) {
        var row = compactRow("div", s.deviceLabel || "Browser", (s.lastActiveLabel || "") + " · " + (s.location || "Unknown location"));
        row.style.cursor = "default";
        if ((can.usersDisable !== undefined ? can.usersDisable : can.usersManage) !== false) {
          var actions = el("div", "item-actions");
          actions.appendChild(btn("Sign out", "btn btn-outline btn-small", "Sign out " + (s.deviceLabel || "device"), function (b) {
            askConfirm({
              title: "Sign out device",
              body: "Sign " + (s.deviceLabel || "this device") + " out of " + u.email + "?",
              confirmLabel: "Sign out",
              danger: true,
              onCancel: function () { b.disabled = false; },
              onConfirm: function () {
                post("/api/admin/users/" + u.id + "/sessions/revoke", { id: s.id }).then(function (r) {
                  if (r.res.ok) { say("Signed out a device for " + u.email + "."); reloadUser(); }
                  else { b.disabled = false; fail(r); }
                });
              }
            });
          }));
          row.appendChild(actions);
        }
        var wrap = document.createElement("li");
        wrap.appendChild(row);
        sessionList.appendChild(wrap);
      });
    }).catch(function () {
      sessionList.textContent = "";
      sessionList.appendChild(el("li", "muted", "Could not load devices."));
    });
    if (activity && activity.length) {
      var act = el("div", "home-block");
      act.appendChild(el("h3", "", "Recent activity"));
      var list = el("div", "card-list");
      activity.forEach(function (a) {
        list.appendChild(logRow(actionLabel(a.action), peopleLine(a.actorEmail, a.target), null, a.createdAt));
      });
      var moreAudit = el("a", "btn btn-secondary btn-small", "Full audit log");
      moreAudit.href = "/admin/audit?target=" + encodeURIComponent(u.email);
      act.appendChild(moreAudit);
      act.appendChild(list);
      body.appendChild(act);
    }
    if ((can.usersDisable !== undefined ? can.usersDisable : can.usersManage) !== false) {
      var action = u.disabled ? "enable" : "disable";
      var zone = el("div", "home-block danger");
      zone.appendChild(el("h3", "", "Danger zone"));
      zone.appendChild(btn(u.disabled ? "Enable account" : "Disable account", u.disabled ? "btn btn-secondary" : "btn btn-outline", (u.disabled ? "Enable " : "Disable ") + u.email, function (b) {
        askConfirm({
          title: action === "disable" ? "Disable account" : "Enable account",
          body: action === "disable"
            ? "Disable " + u.email + "? They'll be signed out everywhere, SSO tokens stop working, and they can't sign in until enabled."
            : "Re-enable " + u.email + "? They'll be able to sign in again (previous sessions stay revoked).",
          reason: action === "disable",
          confirmLabel: action === "disable" ? "Disable account" : "Enable account",
          danger: action === "disable",
          onCancel: function () { b.disabled = false; },
          onConfirm: function (reason) {
            post("/api/admin/users/" + u.id + "/" + action, action === "disable" ? { reason: reason || undefined } : {}).then(function (r) {
              if (r.res.ok) { say(u.email + (action === "disable" ? " disabled." : " enabled.")); reloadUser(); } else { b.disabled = false; fail(r); }
            });
          }
        });
      }));
      body.appendChild(zone);
    }
    if (can.usersRoles || (u.permissions && u.permissions.length)) body.appendChild(userPermsPanel(u));
  }
  function showPersonAudit(u) {
    window.location.assign("/admin/audit?target=" + encodeURIComponent(u.email));
  }

  bootAdmin(function () {
    Promise.all([get("/api/admin/roles"), get("/api/admin/catalogue")]).then(function (r) {
      allRoles = r[0].roles || [];
      catalogue = r[1].groups || [];
      reloadUser();
    });
  });
`;
