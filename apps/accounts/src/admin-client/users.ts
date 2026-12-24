export const ADMIN_USERS_BODY = String.raw`  var userSort = "newest";
  var userInFlight = false;
  var userSearchTimer = null;
  var userRoleFilter = "";
  var userTypeFilter = "";
  var userOrgFilter = "";
  var userUnconfirmed = false;
  var userSelectMode = false;
  var selectedUserIds = {};
  var reducedMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  function selectedCount() {
    return Object.keys(selectedUserIds).length;
  }
  function openUser(u) {
    if (!u || !u.id) return;
    window.location.assign("/admin/users/" + encodeURIComponent(u.id));
  }
  function fillSelect(id, items, current, blank) {
    var sel = $(id); if (!sel) return;
    var keep = current || sel.value || "";
    sel.textContent = "";
    var first = document.createElement("option"); first.value = ""; first.textContent = blank; sel.appendChild(first);
    items.forEach(function (item) {
      var opt = document.createElement("option");
      opt.value = item.value; opt.textContent = item.label;
      if (item.value === keep) opt.selected = true;
      sel.appendChild(opt);
    });
  }
  fillRoleFilter = function () {
    fillSelect("f-role", allRoles.map(function (r) { return { value: r.id, label: r.name }; }), userRoleFilter, "Any role");
  }
  fillOrgFilter = function () {
    var names = {};
    userCache.forEach(function (u) { if (u.organisation) names[u.organisation] = true; });
    orgNameCache.forEach(function (n) { names[n] = true; });
    var items = Object.keys(names).sort().map(function (n) { return { value: n, label: n }; });
    fillSelect("f-org", items, userOrgFilter, "Any organisation");
  }
  function updateUserCount() {
    var countEl = $("user-count");
    if (!countEl) return;
    if (!usersReady) { countEl.hidden = true; return; }
    var shown = userCache.length;
    var total = userTotal || shown;
    countEl.textContent = shown + " of " + total;
    countEl.hidden = false;
    var topBtn = $("users-top");
    if (topBtn) topBtn.hidden = shown < 8;
  }
  function renderActiveFilters() {
    var root = $("user-active-filters"); if (!root) return;
    root.textContent = "";
    function chip(label, clear) {
      var b = el("button", "chip"); b.type = "button"; b.textContent = label + " ×";
      b.setAttribute("data-tooltip", "Remove this filter");
      b.setAttribute("aria-label", "Remove " + label);
      b.addEventListener("click", clear);
      root.appendChild(b);
    }
    if (userFilter === "active") chip("Active", function () { setStatusFilter("all"); });
    if (userFilter === "disabled") chip("Disabled", function () { setStatusFilter("all"); });
    if (userUnconfirmed) chip("Unconfirmed", function () { setUnconfirmed(false); });
    if (userRoleFilter) {
      var role = allRoles.filter(function (r) { return r.id === userRoleFilter; })[0];
      chip(role ? role.name : userRoleFilter, function () { userRoleFilter = ""; if ($("f-role")) $("f-role").value = ""; loadUsers(false); });
    }
    if (userTypeFilter) chip(typeLabel(userTypeFilter) || userTypeFilter, function () { userTypeFilter = ""; if ($("f-type")) $("f-type").value = ""; loadUsers(false); });
    if (userOrgFilter) chip(userOrgFilter, function () { userOrgFilter = ""; if ($("f-org")) $("f-org").value = ""; loadUsers(false); });
    var qEl = $("f-q");
    if (qEl && qEl.value.trim()) chip("Search", function () {
      qEl.value = ""; syncClearBtn(); loadUsers(false); qEl.focus();
    });
    root.hidden = !root.childNodes.length;
  }
  loadUsers = function (append, force) {
    if (append && userInFlight) return;
    if (!append) { userOffset = 0; userCache = []; }
    if (!append && $("user-rows") && !$("user-rows").querySelector(".item-card") && !$("user-rows").querySelector(".user-swipe")) showSkeleton($("user-rows"), 6);
    var qEl = $("f-q"); var q = qEl ? qEl.value.trim() : "";
    var params = ["q=" + encodeURIComponent(q), "offset=" + userOffset, "sort=" + encodeURIComponent(userSort)];
    if (userFilter === "active" || userFilter === "disabled") params.push("status=" + encodeURIComponent(userFilter));
    if (userUnconfirmed) params.push("unconfirmed=1");
    if (userRoleFilter) params.push("role=" + encodeURIComponent(userRoleFilter));
    if (userTypeFilter) params.push("employeeType=" + encodeURIComponent(userTypeFilter));
    if (userOrgFilter) params.push("organisation=" + encodeURIComponent(userOrgFilter));
    userInFlight = true;
    get("/api/admin/users?" + params.join("&")).then(function (d) {
      userInFlight = false;
      var incoming = d.users || [];
      userTotal = d.total != null ? d.total : incoming.length;
      if (append) userCache = userCache.concat(incoming); else userCache = incoming;
      userOffset = userCache.length;
      usersReady = true;
      fillOrgFilter();
      renderUsers();
      renderActiveFilters();
      var more = $("users-more");
      if (more) more.hidden = typeof IntersectionObserver !== "undefined" || userCache.length >= userTotal;
      updateUserCount();
      var active = document.querySelector("body.admin .panel.is-current");
      var activeId = active ? active.id : "";
      if (activeId === "home") renderHome();
      else if (activeId === "overrides") renderOverrides();
      else if (activeId === "audit") renderAudit();
      else if (activeId === "emails") renderEmails(emailCache);
    }, function (e) {
      userInFlight = false;
      denied(e);
    });
  }
  function roleBadgeClass(id) {
    if (id === "owner") return "owner";
    if (id === "admin") return "role-admin";
    if (id === "lead") return "role-lead";
    return "pending";
  }
  function primaryRole(u) {
    var roleList = Array.isArray(u.roles) ? u.roles.slice() : [];
    if (u.owner || u.accessLevel === "owner" || (u.roleIds && u.roleIds.indexOf("owner") !== -1)) {
      return { name: "Owner", id: "owner", extra: Math.max(0, roleList.length - 1) };
    }
    if (roleList.length) return { name: roleList[0].name || roleList[0].id, id: roleList[0].id, extra: roleList.length - 1 };
    var fallback = roleLabel(u);
    return fallback ? { name: fallback, id: u.accessLevel || u.role || "", extra: 0 } : null;
  }
  function appendUserChips(card, u) {
    var chips = chipWrap();
    chips.appendChild(badge(u.disabled ? "Disabled" : "Active", u.disabled ? "disabled" : "active"));
    if (!u.emailVerified) chips.appendChild(badge("Unconfirmed", "warn"));
    var primary = primaryRole(u);
    if (primary) {
      chips.appendChild(badge(primary.name, roleBadgeClass(primary.id)));
      if (primary.extra > 0) chips.appendChild(badge("+" + primary.extra, "role-more"));
    }
    card.appendChild(chips);
  }
  function resendForUser(u, done) {
    post("/api/admin/users/" + u.id + "/resend-invite").then(function (r) {
      if (r.res.ok) { say("Sent a new email to " + u.email + "."); loadUsers(false); loadAudit(); loadEmails(); if (done) done(true); }
      else { fail(r); if (done) done(false); }
    });
  }
  function setUserDisabled(u, disable, reason, done) {
    post("/api/admin/users/" + u.id + "/" + (disable ? "disable" : "enable"), disable ? { reason: reason || undefined } : {}).then(function (r) {
      if (r.res.ok) { say(u.email + (disable ? " disabled." : " enabled.")); loadUsers(false); loadAudit(); if (done) done(true); }
      else { fail(r); if (done) done(false); }
    });
  }
  function openUserActions(u) {
    $("user-actions-title").textContent = u.name || u.email;
    $("user-actions-meta").textContent = u.email;
    var body = $("user-actions-body"); body.textContent = "";
    body.appendChild(btn("Open profile", "btn btn-primary", "Open " + u.email, function () { closeSheets({ force: true }); openUser(u); }));
    if ((can.usersDisable !== undefined ? can.usersDisable : can.usersManage) !== false) {
      var disable = !u.disabled;
      body.appendChild(btn(disable ? "Disable account" : "Enable account", disable ? "btn btn-outline" : "btn btn-secondary", (disable ? "Disable " : "Enable ") + u.email, function (b) {
        askConfirm({
          title: disable ? "Disable account" : "Enable account",
          body: disable
            ? "Disable " + u.email + "? They'll be signed out everywhere, SSO tokens stop working, and they can't sign in until enabled."
            : "Re-enable " + u.email + "? They'll be able to sign in again (previous sessions stay revoked).",
          reason: disable,
          confirmLabel: disable ? "Disable account" : "Enable account",
          danger: disable,
          onCancel: function () { b.disabled = false; openUserActions(u); },
          onConfirm: function (reason) { setUserDisabled(u, disable, reason); }
        });
      }));
    }
    if (can.invitesSend !== false && !u.emailVerified) {
      body.appendChild(btn("Resend invite", "btn btn-secondary", "Resend invite to " + u.email, function (b) {
        askConfirm({
          title: "Resend invite",
          body: "Send a new invite or confirmation email to " + u.email + "?",
          confirmLabel: "Send email",
          onCancel: function () { b.disabled = false; openUserActions(u); },
          onConfirm: function () { resendForUser(u); }
        });
      }));
    }
    openSheet("user-actions-sheet");
  }
  function bindUserGestures(wrap, card, u) {
    var startX = 0; var startY = 0; var dx = 0; var tracking = false; var longTimer = null; var moved = false; var suppressClick = false;
    function clearLong() { if (longTimer) { clearTimeout(longTimer); longTimer = null; } }
    function resetSwipe() { card.style.transform = ""; }
    card.addEventListener("pointerdown", function (e) {
      if (userSelectMode) return;
      if (e.pointerType === "mouse" && e.button !== 0) return;
      startX = e.clientX; startY = e.clientY; dx = 0; tracking = true; moved = false; suppressClick = false;
      clearLong();
      longTimer = setTimeout(function () {
        tracking = false; suppressClick = true; clearLong();
        openUserActions(u);
      }, 520);
    });
    card.addEventListener("pointermove", function (e) {
      if (!tracking) return;
      var mx = e.clientX - startX; var my = e.clientY - startY;
      if (Math.abs(mx) > 8 || Math.abs(my) > 8) { moved = true; clearLong(); }
      if (reducedMotion) return;
      if (Math.abs(mx) > Math.abs(my) && mx < 0) {
        dx = Math.max(-168, mx);
        card.style.transform = "translateX(" + dx + "px)";
      }
    });
    function endGesture() {
      if (!tracking) { if (!suppressClick) resetSwipe(); return; }
      tracking = false; clearLong();
      if (dx < -72 && !reducedMotion) { suppressClick = true; card.style.transform = "translateX(-168px)"; }
      else resetSwipe();
    }
    card.addEventListener("pointerup", endGesture);
    card.addEventListener("pointercancel", function () { tracking = false; clearLong(); resetSwipe(); });
    card.addEventListener("click", function (e) {
      if ((moved || suppressClick) && !userSelectMode) { e.preventDefault(); e.stopPropagation(); }
    });
  }
  function renderUsers() {
    var root = $("user-rows"); root.textContent = "";
    root.removeAttribute("aria-busy");
    if (!userCache.length) return emptyState(root, "No people to show", "Try a different search or filter.");
    userCache.forEach(function (u) {
      var wrap = el("div", userSelectMode ? "user-row-select" : "user-swipe");
      if (userSelectMode) {
        var box = document.createElement("input");
        box.type = "checkbox"; box.setAttribute("aria-label", "Select " + (u.name || u.email));
        box.checked = Boolean(selectedUserIds[u.id]);
        box.addEventListener("click", function (e) { e.stopPropagation(); });
        box.addEventListener("change", function () {
          if (box.checked) selectedUserIds[u.id] = true; else delete selectedUserIds[u.id];
          updateBulkBar();
        });
        wrap.appendChild(box);
      } else if ((can.usersDisable !== undefined ? can.usersDisable : can.usersManage) !== false || (can.invitesSend !== false && !u.emailVerified)) {
        var actions = el("div", "user-swipe-actions");
        if ((can.usersDisable !== undefined ? can.usersDisable : can.usersManage) !== false) {
          actions.appendChild(btn(u.disabled ? "Enable" : "Disable", u.disabled ? "btn btn-secondary" : "btn btn-outline", (u.disabled ? "Enable " : "Disable ") + u.email, function (b) {
            askConfirm({
              title: u.disabled ? "Enable account" : "Disable account",
              body: u.disabled
                ? "Re-enable " + u.email + "? They'll be able to sign in again (previous sessions stay revoked)."
                : "Disable " + u.email + "? They'll be signed out everywhere, SSO tokens stop working, and they can't sign in until enabled.",
              reason: !u.disabled,
              confirmLabel: u.disabled ? "Enable account" : "Disable account",
              danger: !u.disabled,
              onCancel: function () { b.disabled = false; },
              onConfirm: function (reason) { setUserDisabled(u, !u.disabled, reason); }
            });
          }));
        }
        if (can.invitesSend !== false && !u.emailVerified) {
          actions.appendChild(btn("Resend", "btn btn-secondary", "Resend invite to " + u.email, function (b) {
            askConfirm({
              title: "Resend invite",
              body: "Send a new invite or confirmation email to " + u.email + "?",
              confirmLabel: "Send email",
              onCancel: function () { b.disabled = false; },
              onConfirm: function () { resendForUser(u); }
            });
          }));
        }
        wrap.appendChild(actions);
      }
      var card = compactRow("button", u.name || u.email, u.email);
      if (u.organisation) card.querySelector(".item-main").appendChild(el("p", "item-meta", u.organisation));
      appendUserChips(card, u);
      card.addEventListener("click", function () {
        if (userSelectMode) {
          if (selectedUserIds[u.id]) delete selectedUserIds[u.id]; else selectedUserIds[u.id] = true;
          renderUsers();
          return;
        }
        openUser(u);
      });
      if (!userSelectMode) bindUserGestures(wrap, card, u);
      wrap.appendChild(card);
      root.appendChild(wrap);
    });
    updateBulkBar();
  }
  function updateBulkBar() {
    var bar = $("users-bulk"); if (!bar) return;
    bar.hidden = !userSelectMode;
    var n = selectedCount();
    if ($("users-bulk-count")) $("users-bulk-count").textContent = n + (n === 1 ? " person selected" : " people selected");
  }
  function setStatusFilter(f) {
    userFilter = f;
    var root = $("user-filters");
    if (root) root.querySelectorAll(".chip").forEach(function (c) {
      var on = (c.getAttribute("data-filter") || "all") === f;
      c.classList.toggle("is-on", on); c.setAttribute("aria-pressed", on ? "true" : "false");
    });
    loadUsers(false);
  }
  function setUnconfirmed(on) {
    userUnconfirmed = on;
    var btn = $("f-unconfirmed");
    if (btn) { btn.classList.toggle("is-on", on); btn.setAttribute("aria-pressed", on ? "true" : "false"); }
    loadUsers(false);
  }
  bindChips("user-filters", function (f) { setStatusFilter(f); });
  var qInput = $("f-q");
  var qClear = $("f-q-clear");
  function syncClearBtn() {
    if (qClear && qInput) qClear.hidden = !qInput.value.length;
  }
  if (qInput) {
    qInput.addEventListener("input", function () {
      syncClearBtn();
      if (userSearchTimer) clearTimeout(userSearchTimer);
      userSearchTimer = setTimeout(function () { loadUsers(false, true); }, 250);
    });
  }
  if (qClear && qInput) {
    qClear.addEventListener("click", function () {
      qInput.value = "";
      syncClearBtn();
      if (userSearchTimer) clearTimeout(userSearchTimer);
      loadUsers(false);
      qInput.focus();
    });
  }
  if ($("f-sort")) {
    $("f-sort").addEventListener("change", function () {
      var v = $("f-sort").value;
      userSort = v === "name" || v === "last-active" ? v : "newest";
      loadUsers(false);
    });
  }
  if ($("f-role")) $("f-role").addEventListener("change", function () { userRoleFilter = $("f-role").value; loadUsers(false); });
  if ($("f-type")) $("f-type").addEventListener("change", function () { userTypeFilter = $("f-type").value; loadUsers(false); });
  if ($("f-org")) $("f-org").addEventListener("change", function () { userOrgFilter = $("f-org").value; loadUsers(false); });
  if ($("f-unconfirmed")) $("f-unconfirmed").addEventListener("click", function () { setUnconfirmed(!userUnconfirmed); });
  if ($("users-select-toggle")) $("users-select-toggle").addEventListener("click", function () {
    userSelectMode = !userSelectMode;
    if (!userSelectMode) selectedUserIds = {};
    $("users-select-toggle").setAttribute("aria-pressed", userSelectMode ? "true" : "false");
    $("users-select-toggle").textContent = userSelectMode ? "Done" : "Select";
    renderUsers();
  });
  function selectedUsers() {
    return userCache.filter(function (u) { return selectedUserIds[u.id]; });
  }
  function runBulk(action) {
    var list = selectedUsers();
    if (!list.length) { say("Select at least one person."); return; }
    var i = 0; var failed = 0;
    function next() {
      if (i >= list.length) {
        selectedUserIds = {};
        loadUsers(false); loadAudit();
        say(failed ? (list.length - failed) + " updated, " + failed + " failed." : "Updated " + list.length + " " + (list.length === 1 ? "person." : "people."));
        return;
      }
      var u = list[i++];
      var req;
      if (action === "resend") req = post("/api/admin/users/" + u.id + "/resend-invite");
      else if (action === "disable") req = post("/api/admin/users/" + u.id + "/disable", {});
      else req = post("/api/admin/users/" + u.id + "/enable", {});
      req.then(function (r) { if (!r.res.ok) failed += 1; next(); }, function () { failed += 1; next(); });
    }
    next();
  }
  if ($("users-bulk-disable")) $("users-bulk-disable").addEventListener("click", function () {
    askConfirm({ title: "Disable selected", body: "Disable " + selectedCount() + " selected accounts?", confirmLabel: "Disable", danger: true, onConfirm: function () { runBulk("disable"); } });
  });
  if ($("users-bulk-enable")) $("users-bulk-enable").addEventListener("click", function () {
    askConfirm({ title: "Enable selected", body: "Enable " + selectedCount() + " selected accounts?", confirmLabel: "Enable", onConfirm: function () { runBulk("enable"); } });
  });
  if ($("users-bulk-resend")) $("users-bulk-resend").addEventListener("click", function () {
    askConfirm({ title: "Resend selected", body: "Send a new invite or confirmation to " + selectedCount() + " selected people?", confirmLabel: "Send emails", onConfirm: function () { runBulk("resend"); } });
  });
  if ($("users-bulk-clear")) $("users-bulk-clear").addEventListener("click", function () { selectedUserIds = {}; renderUsers(); });
  if ($("user-search")) $("user-search").addEventListener("submit", function (e) {
    e.preventDefault();
    if (userSearchTimer) clearTimeout(userSearchTimer);
    loadUsers(false);
  });
  if ($("users-more")) $("users-more").addEventListener("click", function () { loadUsers(true); });
  if ($("users-top")) $("users-top").addEventListener("click", function () { window.scrollTo({ top: 0, behavior: reducedMotion ? "auto" : "smooth" }); });
  if (typeof IntersectionObserver !== "undefined" && $("users-sentinel")) {
    var userObserver = new IntersectionObserver(function (entries) {
      if (entries.some(function (en) { return en.isIntersecting; }) && usersReady && !userInFlight && userCache.length < userTotal) {
        loadUsers(true);
      }
    }, { rootMargin: "200px" });
    userObserver.observe($("users-sentinel"));
  }

  bootAdmin(function () {
    if (can.usersView === false) return;
    Promise.all([get("/api/admin/roles"), get("/api/admin/catalogue"), get("/api/admin/orgs").catch(function () { return { organisations: [] }; })]).then(function (r) {
      allRoles = r[0].roles || [];
      catalogue = r[1].groups || [];
      orgNameCache = ((r[2] && r[2].organisations) || []).map(function (o) { return o.name; }).filter(Boolean);
      fillRoleFilter();
      fillOrgFilter();
      loadUsers(false);
    });
  });
`;
