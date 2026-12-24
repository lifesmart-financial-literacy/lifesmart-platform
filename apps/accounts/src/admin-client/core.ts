export const ADMIN_CORE_JS = String.raw`  function $(id) { return document.getElementById(id); }
  function post(path, body) {
    return fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (data) { return { res: res, data: data || {} }; }); });
  }
  function get(path) { return fetch(path, { credentials: "include" }).then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); }); }
  var statusEl = $("admin-status");
  function say(msg) { if (!statusEl) return; statusEl.textContent = msg; statusEl.hidden = !msg; if (msg) statusEl.scrollIntoView({ block: "nearest" }); }
  function fail(r) { say((r.data && r.data.message) || ("That didn't work (" + (r.data && r.data.error || r.res.status) + ").")); }
  function day(iso) { return iso ? new Date(iso).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }) : ""; }
  function when(iso) { return new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" }); }
  function denied(e) { if (e === 401) window.location.assign("/sign-in?redirect=/admin"); else say("You don't have access to the admin area."); }
  function el(tag, cls, text) { var n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; }
  function btn(label, cls, aria, onClick) {
    var b = el("button", cls || "btn btn-outline btn-small"); b.type = "button"; b.textContent = label;
    if (aria) b.setAttribute("aria-label", aria);
    b.addEventListener("click", function (ev) { ev.stopPropagation(); b.disabled = true; onClick(b); });
    return b;
  }
  function badge(text, cls) { return el("span", "badge " + (cls || (text || "").toLowerCase()), text || ""); }
  var TYPE_LABELS = { intern: "Intern", "full-time": "Full-time", "part-time": "Part-time", fractional: "Fractional", contractor: "Contractor" };
  function typeLabel(v) { return (v && TYPE_LABELS[v]) || v || ""; }
  function shortStatus(s) { return s ? statusLabel(s) : "-"; }
  function statusBadge(code) { return badge(statusLabel(code), statusTone(code)); }
  function directory() {
    var people = [];
    userCache.forEach(function (u) { people.push({ email: u.email, name: u.name, id: u.id }); });
    inviteCache.forEach(function (i) { people.push({ email: i.email, name: i.name, id: i.acceptedUserId || i.userId || i.id }); });
    return people;
  }
  function bindTime(node, iso) {
    if (!node || !iso) return node;
    var exact = exactTimeUk(iso);
    var rel = relativeTimeUk(iso);
    node.dateTime = iso;
    node.textContent = rel;
    node.title = exact;
    node.setAttribute("aria-label", rel + ". " + exact + ". Tap to show the exact time.");
    node.classList.add("log-time");
    node.style.cursor = "pointer";
    function flip(ev) {
      ev.preventDefault();
      ev.stopPropagation();
      var showExact = node.getAttribute("data-exact") !== "1";
      node.setAttribute("data-exact", showExact ? "1" : "0");
      node.textContent = showExact ? exact : rel;
    }
    node.addEventListener("click", flip);
    node.addEventListener("contextmenu", flip);
    return node;
  }
  function peopleLine(actor, target) {
    var dir = directory();
    var who = personLabel(actor, dir);
    var whom = target ? personLabel(target, dir) : "";
    if (whom && whom !== who) return who + " · " + whom;
    return who;
  }
  function emptyState(root, title, hint) {
    root.textContent = "";
    root.removeAttribute("aria-busy");
    var box = el("div", "empty-state");
    box.appendChild(el("p", "empty-title", title));
    if (hint) box.appendChild(el("p", "empty-hint", hint));
    root.appendChild(box);
  }
  function showSkeleton(root, n) {
    if (!root) return;
    root.textContent = "";
    root.setAttribute("aria-busy", "true");
    for (var i = 0; i < (n || 4); i++) {
      var row = el("div", "skeleton-row");
      row.setAttribute("aria-hidden", "true");
      row.appendChild(el("span", "skeleton avatar-sk"));
      var mid = el("span", "skeleton-lines");
      mid.appendChild(el("span", "skeleton line"));
      mid.appendChild(el("span", "skeleton line short"));
      row.appendChild(mid);
      row.appendChild(el("span", "skeleton line chip"));
      root.appendChild(row);
    }
  }
  function typeSelect(current) {
    var s = document.createElement("select");
    [["", "Not set"], ["intern", "Intern"], ["full-time", "Full-time"], ["part-time", "Part-time"], ["fractional", "Fractional"], ["contractor", "Contractor"]].forEach(function (o) {
      var opt = document.createElement("option"); opt.value = o[0]; opt.textContent = o[1]; if (o[0] === (current || "")) opt.selected = true; s.appendChild(opt);
    });
    return s;
  }
  function initialsOf(name, email) {
    var parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return String(email || "?").split("@")[0].slice(0, 2).toUpperCase();
  }
  function compactRow(tag, title, subtitle) {
    var row = el(tag, "item-card item-row-compact");
    if (tag === "button") row.type = "button";
    var av = el("span", "avatar", initialsOf(title, subtitle));
    av.setAttribute("aria-hidden", "true");
    var main = el("div", "item-main");
    var line = el("div", "item-line");
    line.appendChild(el("span", "item-title", title));
    if (subtitle) line.appendChild(el("span", "item-email", subtitle));
    main.appendChild(line);
    row.appendChild(av);
    row.appendChild(main);
    return row;
  }
  function logRow(title, subtitle, status, iso, onClick) {
    var row = el("article", "item-card log-row");
    row.style.cursor = onClick ? "pointer" : "default";
    var main = el("div", "item-main");
    var line = el("div", "item-line");
    line.appendChild(el("span", "item-title", title));
    if (status) line.appendChild(status);
    main.appendChild(line);
    if (subtitle) main.appendChild(el("p", "item-meta", subtitle));
    row.appendChild(main);
    row.appendChild(bindTime(el("time", "log-time"), iso));
    if (onClick) row.addEventListener("click", function (e) {
      if (e.target.closest("button, a, time")) return;
      onClick();
    });
    return row;
  }
  function chipWrap() { return el("div", "item-chips"); }

  var can = {};
  var allRoles = [];
  var catalogue = [];
  var inviteCache = [];
  var inviteFilter = "all";
  var userCache = [];
  var userFilter = "all";
  var userOffset = 0;
  var userTotal = 0;
  var usersReady = false;
  var orgNameCache = [];
  var emailCache = [];
  var emailFilter = "all";
  var emailTo = "";
  var emailFrom = "";
  var emailUntil = "";
  var emailHasMore = false;
  var emailCursor = null;
  var emailFetchedAt = 0;
  var emailInFlight = false;
  var auditCache = [];
  var auditActor = "";
  var auditAction = "";
  var auditTarget = "";
  var auditFrom = "";
  var auditTo = "";
  var auditRange = "all";
  var auditHasMore = false;
  var auditCursor = null;
  var auditFetchedAt = 0;
  var auditInFlight = false;
  var homeSummary = null;
  var STALE_MS = 30000;
  var LIST_PAGE = 50;
  var inviteCursor = null;
  var inviteFetchedAt = 0;
  var inviteInFlight = false;
  var accessLevelCache = [];
  function agoLabel(at) {
    if (!at) return "";
    var m = Math.max(0, Math.round((Date.now() - at) / 60000));
    if (m < 1) return "Updated just now";
    if (m === 1) return "Updated 1 min ago";
    return "Updated " + m + " min ago";
  }
  function setFresh(id, at) {
    var node = $(id); if (!node) return;
    if (!at) { node.hidden = true; return; }
    node.hidden = false;
    node.textContent = agoLabel(at);
  }
  function isFresh(at) { return at && (Date.now() - at) < STALE_MS; }
  function setBadge(id, count) {
    var node = $(id);
    if (!node) return;
    if (!count) { node.hidden = true; node.textContent = ""; return; }
    node.hidden = false;
    node.textContent = count > 9 ? "9+" : String(count);
  }
  function attentionCounts() {
    var pending = inviteCache.filter(function (i) { return i.status === "pending"; }).length;
    if (!inviteCache.length && homeSummary && homeSummary.pendingInvites != null) pending = homeSummary.pendingInvites;
    var bounced = emailCache.filter(function (e) { return statusTone(e.status || "") === "warn"; }).length;
    if (!emailCache.length && homeSummary && homeSummary.emails) {
      bounced = homeSummary.emails.filter(function (e) { return statusTone(e.status || "") === "warn"; }).length;
    }
    return { pending: pending, bounced: bounced };
  }
  function updateNavBadges() {
    var n = attentionCounts();
    setBadge("dock-invites-badge", n.pending);
    setBadge("more-emails-badge", n.bounced);
    setBadge("dock-more-badge", n.bounced);
  }
  function isoFromLocal(value) {
    if (!value) return "";
    var d = new Date(value);
    return isNaN(d.getTime()) ? "" : d.toISOString();
  }
  function last7Iso() {
    return new Date(Date.now() - 7 * 24 * 60 * 60 * 1000).toISOString();
  }
  function londonDay(iso) {
    return new Date(iso).toLocaleDateString("en-CA", { timeZone: "Europe/London" });
  }
  function londonDayLabel(iso) {
    return new Date(iso).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "short", year: "numeric", timeZone: "Europe/London" });
  }
  function appendDayGroups(root, items, isoOf, renderItem) {
    var last = "";
    items.forEach(function (item) {
      var iso = isoOf(item);
      var key = iso ? londonDay(iso) : "";
      if (key && key !== last) {
        last = key;
        root.appendChild(el("h3", "day-head", londonDayLabel(iso)));
      }
      root.appendChild(renderItem(item));
    });
  }
  function prettyJson(value) {
    try { return JSON.stringify(value, null, 2); } catch (e) { return String(value); }
  }
  function copyText(text, okMsg) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(text).then(function () { say(okMsg); }, function () { say("Could not copy - select it manually."); });
    } else say("Could not copy - select it manually.");
  }
  function downloadCsv(path, filename) {
    return fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: "{}" }).then(function (res) {
      if (!res.ok) {
        return res.json().catch(function () { return {}; }).then(function (data) { fail({ res: res, data: data || {} }); });
      }
      return res.blob().then(function (blob) {
        var a = document.createElement("a");
        a.href = URL.createObjectURL(blob);
        a.download = filename;
        document.body.appendChild(a);
        a.click();
        a.remove();
        URL.revokeObjectURL(a.href);
        say("Download started.");
      });
    });
  }
  function queryFrom(parts) {
    return parts.filter(Boolean).join("&");
  }
  function attachPull(panelId, cueId, refresh) {
    var panel = $(panelId); var cue = $(cueId); if (!panel || !cue) return;
    var startY = 0, pulling = false;
    panel.addEventListener("touchstart", function (e) {
      if (panel.scrollTop > 0 || window.scrollY > 40) return;
      startY = e.touches[0].clientY; pulling = true;
    }, { passive: true });
    panel.addEventListener("touchmove", function (e) {
      if (!pulling) return;
      var dy = e.touches[0].clientY - startY;
      if (dy > 24) { cue.classList.add("is-shown"); cue.textContent = dy > 64 ? "Release to refresh" : "Pull to refresh"; }
    }, { passive: true });
    panel.addEventListener("touchend", function (e) {
      if (!pulling) return;
      var dy = (e.changedTouches[0] ? e.changedTouches[0].clientY : startY) - startY;
      pulling = false; cue.classList.remove("is-shown");
      if (dy > 64) refresh();
    });
  }
  function findUserByTarget(target) {
    if (!target) return null;
    var needle = String(target).toLowerCase();
    for (var i = 0; i < userCache.length; i++) {
      var u = userCache[i];
      if ((u.email && u.email.toLowerCase() === needle) || u.id === target) return u;
    }
    return null;
  }
  function openLogDetail(kind, row) {
    var title = $("log-detail-title");
    var body = $("log-detail-body");
    if (!title || !body) return;
    body.textContent = "";
    body.className = "log-detail";
    function add(label, value, asPre) {
      if (value == null || value === "") return;
      body.appendChild(el("dt", "", label));
      if (asPre) {
        body.appendChild(el("pre", "", typeof value === "string" ? value : prettyJson(value)));
      } else {
        body.appendChild(el("dd", "", String(value)));
      }
    }
    if (kind === "audit") {
      title.textContent = actionLabel(row.action);
      add("When", exactTimeUk(row.createdAt) || row.createdAt);
      add("Actor", personLabel(row.actorEmail, directory()));
      add("Target", row.target ? personLabel(row.target, directory()) : "");
      add("Request id", row.requestId);
      add("IP", row.ip);
      var detail = row.detail || {};
      add("Before", detail.from || detail.before, true);
      add("After", detail.patch || detail.after || (detail.from || detail.before ? null : detail), true);
      var person = findUserByTarget(row.target) || findUserByTarget(detail.userId);
      var actions = el("div", "sheet-actions stacked-actions");
      if (person) {
        actions.appendChild(btn("Open person", "btn btn-primary", "Open " + person.email, function () {
          window.location.assign("/admin/users/" + encodeURIComponent(person.id));
        }));
      }
      body.appendChild(actions);
    } else {
      title.textContent = row.subject || "Email";
      add("To", row.to);
      add("Status", statusLabel(row.status || ""));
      add("Template", row.template);
      add("When", exactTimeUk(row.sentAt) || row.sentAt);
      add("Resend id", row.resendId);
      add("Error", row.error);
      var emailActions = el("div", "sheet-actions stacked-actions");
      var personEmail = findUserByTarget(row.to);
      if (personEmail) {
        emailActions.appendChild(btn("Open person", "btn btn-secondary", "Open " + row.to, function () {
          window.location.assign("/admin/users/" + encodeURIComponent(personEmail.id));
        }));
      }
      if (row.resendId && can.emailsRefresh !== false) {
        emailActions.appendChild(btn("Refresh status", "btn btn-outline", "Refresh status for " + row.to, function (b) {
          post("/api/admin/emails/" + row.id + "/refresh").then(function (r) {
            b.disabled = false;
            if (r.res.ok) { say("Updated status for " + row.to + ": " + statusLabel(r.data.email.status) + "."); loadEmails(false, true); openLogDetail("email", r.data.email); }
            else fail(r);
          });
        }));
      }
      if (can.invitesSend !== false && (row.inviteId || row.template === "invite")) {
        emailActions.appendChild(btn("Resend invite", "btn btn-primary", "Resend invite to " + row.to, function (b) {
          post("/api/admin/emails/" + row.id + "/resend").then(function (r) {
            b.disabled = false;
            if (r.res.ok) { say("New invite sent to " + row.to + "."); loadEmails(false, true); loadAudit(false, true); loadInvites(false, true); }
            else fail(r);
          });
        }));
        emailActions.appendChild(btn("Copy invite link", "btn btn-outline", "Copy a fresh invite link for " + row.to, function (b) {
          post("/api/admin/emails/" + row.id + "/invite-link").then(function (r) {
            b.disabled = false;
            if (r.res.ok && r.data.url) { copyText(r.data.url, "Invite link copied."); loadAudit(false, true); }
            else fail(r);
          });
        }));
      }
      body.appendChild(emailActions);
    }
    openSheet("log-detail-sheet");
  }
  function bindChips(rootId, onChange) {
    var root = $(rootId); if (!root) return;
    root.addEventListener("click", function (e) {
      var chip = e.target.closest(".chip"); if (!chip) return;
      root.querySelectorAll(".chip").forEach(function (c) { c.classList.toggle("is-on", c === chip); c.setAttribute("aria-pressed", c === chip ? "true" : "false"); });
      onChange(chip.getAttribute("data-filter") || "all");
    });
  }
  function emptyBox(root, text) { root.textContent = ""; root.appendChild(el("p", "empty muted", text)); }
  function applyCan() {
    document.querySelectorAll("[data-can]").forEach(function (a) {
      var key = a.getAttribute("data-can");
      if (key && can[key] === false) a.classList.add("hidden-section");
    });
    if ($("invite-form") && can.invitesSend === false) $("invite-form").classList.add("hidden-section");
    if ($("open-invite-users") && can.invitesSend === false) $("open-invite-users").classList.add("hidden-section");
    if ($("refresh-emails") && can.emailsRefresh === false) $("refresh-emails").hidden = true;
  }
  var loadAudit = function (append, force) {};
  var loadEmails = function (append, force) {};
  var renderHome = function () {};
  var fillRoleFilter = function () {};
  var fillOrgFilter = function () {};
  var renderOverrides = function () {};
  var renderAudit = function () {};
  var renderEmails = function () {};
  var loadInvites = function (append, force) {};
  var loadUsers = function (reset, force) { if (reset) userOffset = 0; };
  var reloadUser = function () {};
  function bootAdmin(then) {
    get("/api/admin/me").then(function (d) {
      accessLevelCache = d.accessLevels || [];
      can = d.can || {};
      applyCan();
      if (then) then(d);
    }, denied);
  }
  function roleLabel(u) {
    if (u.owner || u.accessLevel === "owner" || (u.roleIds && u.roleIds.indexOf("owner") !== -1)) return "Owner";
    if (u.accessLevel) {
      var match = accessLevelCache.find(function (l) { return l.id === u.accessLevel; });
      if (match) return match.name;
      return u.accessLevel.charAt(0).toUpperCase() + u.accessLevel.slice(1);
    }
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
    root.className = "role-chips";
    root.setAttribute("role", "group");
    root.textContent = "";
    var selectedIds = selected || [];
    allRoles.forEach(function (r) {
      var lab = document.createElement("label");
      lab.className = "role-chip";
      var cb = document.createElement("input");
      cb.type = "checkbox"; cb.value = r.id;
      if (selectedIds.indexOf(r.id) !== -1) cb.checked = true;
      lab.appendChild(cb);
      lab.appendChild(document.createTextNode(r.name));
      root.appendChild(lab);
    });
    if (!allRoles.length) root.textContent = "No roles yet.";
  }
  function permissionChecks(container, selected, readOnly, collapsed) {
    container.textContent = "";
    container.className = "perm-groups";
    var selectedSet = {};
    (selected || []).forEach(function (k) { selectedSet[k] = true; });
    catalogue.forEach(function (group) {
      var box = document.createElement("details"); box.className = "perm-group"; box.open = !collapsed && group === catalogue[0];
      var h = document.createElement("summary"); box.appendChild(h);
      var rows = document.createElement("div"); rows.className = "perm-rows";
      group.permissions.forEach(function (p) {
        var lab = document.createElement("label"); lab.className = "perm-switch";
        var span = document.createElement("span"); span.textContent = p.label; span.title = p.key;
        var cb = document.createElement("input");
        cb.type = "checkbox"; cb.value = p.key; cb.setAttribute("role", "switch");
        cb.setAttribute("aria-label", p.label);
        cb.checked = !!selectedSet[p.key];
        if (readOnly) cb.disabled = true;
        lab.appendChild(span); lab.appendChild(cb);
        rows.appendChild(lab);
      });
      function paint() {
        var on = rows.querySelectorAll("input:checked").length;
        h.textContent = group.label + " · " + on + " of " + group.permissions.length;
      }
      rows.addEventListener("change", paint);
      paint();
      box.appendChild(rows);
      container.appendChild(box);
    });
  }
  function userPermsPanel(u) {
    var wrap = document.createElement("div");
    wrap.className = "user-perms";
    if (u.owner || u.accessLevel === "owner") {
      var ownerNote = el("p", "hint");
      ownerNote.appendChild(badge("Owner", "owner"));
      ownerNote.appendChild(document.createTextNode(" Holds every permission, including ones added later."));
      wrap.appendChild(ownerNote);
    }
    wrap.appendChild(el("h3", "", "Access level"));
    var levelField = el("div", "field");
    var levelLab = el("label", "", "Access level");
    levelLab.setAttribute("for", "access-level-" + u.id);
    var levelSel = document.createElement("select");
    levelSel.id = "access-level-" + u.id;
    levelSel.setAttribute("aria-label", "Access level for " + u.email);
    var blankLevel = document.createElement("option"); blankLevel.value = ""; blankLevel.textContent = "Choose level..."; levelSel.appendChild(blankLevel);
    var currentLevel = u.accessLevel || (u.roleIds && u.roleIds.filter(function (id) {
      return ["owner", "admin", "leadership", "staff", "intern", "viewer"].indexOf(id) !== -1;
    })[0]) || "";
    (accessLevelCache.length ? accessLevelCache : [
      { id: "owner", name: "Owner", summary: "Full control", assignable: false },
      { id: "admin", name: "Admin", summary: "All current permissions", assignable: true },
      { id: "leadership", name: "Leadership", summary: "Ops across apps", assignable: true },
      { id: "staff", name: "Staff", summary: "Day-to-day work", assignable: true },
      { id: "intern", name: "Intern", summary: "Limited sessions", assignable: true },
      { id: "viewer", name: "Viewer", summary: "Analytics only", assignable: true }
    ]).forEach(function (lvl) {
      var opt = document.createElement("option");
      opt.value = lvl.id;
      opt.textContent = lvl.name + (lvl.summary ? " - " + lvl.summary : "");
      if (lvl.id === currentLevel) opt.selected = true;
      if (lvl.assignable === false && lvl.id !== currentLevel) opt.disabled = true;
      levelSel.appendChild(opt);
    });
    if (u.alwaysOwner) levelSel.disabled = true;
    levelField.appendChild(levelLab);
    levelField.appendChild(levelSel);
    var levelHint = el("p", "hint", u.alwaysOwner ? "Always-owner emails keep Owner and can't be demoted here." : "Higher levels inherit everything below. You can only assign levels below your own.");
    levelField.appendChild(levelHint);
    wrap.appendChild(levelField);
    var rolesBox = document.createElement("div");
    rolesBox.id = "roles-for-" + u.id;
    wrap.appendChild(el("h3", "", "Extra custom roles"));
    wrap.appendChild(el("p", "hint", "Optional. Access level is the main bundle; custom roles add more."));
    wrap.appendChild(rolesBox);
    if (can.usersRoles) {
      wrap.appendChild(btn("Save access", "btn btn-secondary", null, function (b) {
        var payload = { roleIds: checkedRoleIds("roles-for-" + u.id) };
        if (levelSel.value) payload.accessLevel = levelSel.value;
        post("/api/admin/users/" + u.id + "/roles", payload).then(function (r) {
          b.disabled = false;
          if (r.res.ok) { say("Updated access for " + u.email + "."); reloadUser(); loadUsers(false); loadAudit(); } else fail(r);
        });
      }));
    }
    var matrix = document.createElement("details");
    matrix.className = "perm-matrix";
    var matrixSum = document.createElement("summary");
    matrixSum.textContent = "Permission matrix by app";
    matrix.appendChild(matrixSum);
    var matrixBody = document.createElement("div");
    permissionChecks(matrixBody, u.permissions || [], true);
    matrix.appendChild(matrixBody);
    wrap.appendChild(matrix);
    var det = document.createElement("details");
    var sum = document.createElement("summary");
    sum.textContent = "Effective permissions (" + ((u.permissions && u.permissions.length) || 0) + ")";
    det.appendChild(sum);
    var ul = document.createElement("ul"); ul.className = "perm-list";
    (u.permissionsClaim || u.permissions || []).forEach(function (k) { var li = document.createElement("li"); var code = document.createElement("code"); code.textContent = k; li.appendChild(code); ul.appendChild(li); });
    det.appendChild(ul);
    wrap.appendChild(det);
    if (can.usersRoles) {
      wrap.appendChild(el("h3", "", "Overrides"));
      var ov = document.createElement("form");
      ov.className = "grid-form";
      var sel = document.createElement("select"); sel.setAttribute("aria-label", "Override permission for " + u.email);
      var blankPerm = document.createElement("option"); blankPerm.value = ""; blankPerm.textContent = "Permission..."; sel.appendChild(blankPerm);
      catalogue.forEach(function (group) {
        group.permissions.forEach(function (p) {
          var opt = document.createElement("option"); opt.value = p.key; opt.textContent = group.label + " · " + p.label; sel.appendChild(opt);
        });
      });
      var effect = document.createElement("select"); effect.setAttribute("aria-label", "Grant or deny");
      [["grant", "Grant"], ["deny", "Deny"]].forEach(function (o) { var opt = document.createElement("option"); opt.value = o[0]; opt.textContent = o[1]; effect.appendChild(opt); });
      var reason = document.createElement("input"); reason.type = "text"; reason.placeholder = "Reason (optional)"; reason.maxLength = 200;
      var add = document.createElement("button"); add.type = "submit"; add.className = "btn btn-secondary"; add.textContent = "Add override";
      ov.appendChild(sel); ov.appendChild(effect); ov.appendChild(reason); ov.appendChild(add);
      ov.addEventListener("submit", function (e) {
        e.preventDefault();
        if (!sel.value) { say("Choose a permission to override."); return; }
        add.disabled = true;
        post("/api/admin/users/" + u.id + "/overrides", { permission: sel.value, effect: effect.value, reason: reason.value }).then(function (r) {
          add.disabled = false;
          if (r.res.ok) { say("Saved override for " + u.email + "."); reloadUser(); loadUsers(false); loadAudit(); } else fail(r);
        });
      });
      wrap.appendChild(ov);
      (u.overrides || []).forEach(function (o) {
        var line = el("p", "item-meta");
        line.textContent = (o.effect === "deny" ? "Deny" : "Grant") + " " + o.permission + (o.reason ? " (" + o.reason + ")" : "") + " ";
        line.appendChild(btn("Remove", "btn btn-outline btn-small", "Remove override " + o.permission, function () {
          post("/api/admin/users/" + u.id + "/overrides/delete", { permission: o.permission }).then(function (r) {
            if (r.res.ok) { say("Removed override."); reloadUser(); loadUsers(false); loadAudit(); } else fail(r);
          });
        }));
        wrap.appendChild(line);
      });
    }
    setTimeout(function () {
      var customOnly = (u.roleIds || []).filter(function (id) {
        return ["owner", "admin", "leadership", "staff", "intern", "viewer"].indexOf(id) === -1;
      });
      var root = $("roles-for-" + u.id);
      if (!root) return;
      root.className = "role-chips";
      root.setAttribute("role", "group");
      root.textContent = "";
      var customs = allRoles.filter(function (r) {
        return ["owner", "admin", "leadership", "staff", "intern", "viewer"].indexOf(r.id) === -1;
      });
      customs.forEach(function (r) {
        var lab = document.createElement("label");
        lab.className = "role-chip";
        var cb = document.createElement("input");
        cb.type = "checkbox"; cb.value = r.id;
        if (customOnly.indexOf(r.id) !== -1) cb.checked = true;
        lab.appendChild(cb);
        lab.appendChild(document.createTextNode(r.name));
        root.appendChild(lab);
      });
      if (!customs.length) root.textContent = "No custom roles yet.";
    }, 0);
    return wrap;
  }
`;
