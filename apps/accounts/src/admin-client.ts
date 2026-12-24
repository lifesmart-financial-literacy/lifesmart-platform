import { labelsRuntimeJs } from "./labels";
import { sheetRuntimeJs } from "./sheet";

export const ADMIN_JS =
  `"use strict";
(function () {
${labelsRuntimeJs()}
` +
  sheetRuntimeJs() +
  String.raw`  function $(id) { return document.getElementById(id); }
  function post(path, body) {
    return fetch(path, { method: "POST", credentials: "include", headers: { "content-type": "application/json" }, body: JSON.stringify(body || {}) })
      .then(function (res) { return res.json().catch(function () { return {}; }).then(function (data) { return { res: res, data: data || {} }; }); });
  }
  function get(path) { return fetch(path, { credentials: "include" }).then(function (r) { return r.ok ? r.json() : Promise.reject(r.status); }); }
  var statusEl = $("admin-status");
  function say(msg) { statusEl.textContent = msg; statusEl.hidden = !msg; if (msg) statusEl.scrollIntoView({ block: "nearest" }); }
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
  function renderWindowed(root, items, paint) {
    if (!root) return;
    root._windowItems = items;
    root._windowPaint = paint;
    function draw() {
      var list = root._windowItems || [];
      var fn = root._windowPaint;
      root.textContent = "";
      if (!list.length || !fn) return;
      if (list.length <= WINDOW_ALL) {
        list.forEach(function (item) { root.appendChild(fn(item)); });
        return;
      }
      var top = window.scrollY || 0;
      var view = window.innerHeight || 800;
      var rootTop = root.getBoundingClientRect().top + top;
      var from = Math.max(0, Math.floor((top - rootTop) / EST_ROW) - 8);
      var to = Math.min(list.length, from + Math.ceil(view / EST_ROW) + 16);
      var padTop = el("div", "list-pad"); padTop.style.height = (from * EST_ROW) + "px"; padTop.setAttribute("aria-hidden", "true");
      var padBot = el("div", "list-pad"); padBot.style.height = ((list.length - to) * EST_ROW) + "px"; padBot.setAttribute("aria-hidden", "true");
      root.appendChild(padTop);
      list.slice(from, to).forEach(function (item) { root.appendChild(fn(item)); });
      root.appendChild(padBot);
    }
    draw();
    if (!root.getAttribute("data-windowed")) {
      root.setAttribute("data-windowed", "1");
      window.addEventListener("scroll", function () {
        var panel = root.closest(".panel");
        var list = root._windowItems || [];
        if (panel && panel.classList.contains("is-current") && list.length > WINDOW_ALL) draw();
      }, { passive: true });
    }
  }
  function setMore(btnId, hasMore) {
    var b = $(btnId); if (!b) return;
    b.hidden = typeof IntersectionObserver !== "undefined" || !hasMore;
  }
  function bindMore(btnId, sentinelId, canLoad, loadMore) {
    if ($(btnId)) $(btnId).addEventListener("click", function () { loadMore(); });
    if (typeof IntersectionObserver !== "undefined" && $(sentinelId)) {
      new IntersectionObserver(function (entries) {
        if (entries.some(function (en) { return en.isIntersecting; }) && canLoad()) loadMore();
      }, { rootMargin: "200px" }).observe($(sentinelId));
    }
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
  function logRow(title, subtitle, status, iso, onOpen) {
    var row = el("article", "item-card log-row");
    row.setAttribute("tabindex", onOpen ? "0" : "-1");
    if (onOpen) {
      row.setAttribute("role", "button");
      row.style.cursor = "pointer";
    } else {
      row.style.cursor = "default";
    }
    var main = el("div", "item-main");
    var line = el("div", "item-line");
    line.appendChild(el("span", "item-title", title));
    if (status) line.appendChild(status);
    main.appendChild(line);
    if (subtitle) main.appendChild(el("p", "item-meta", subtitle));
    row.appendChild(main);
    row.appendChild(bindTime(el("time", "log-time"), iso));
    if (onOpen) {
      row.addEventListener("click", function (ev) {
        if (ev.target.closest(".log-time, .item-actions, button, a")) return;
        onOpen();
      });
      row.addEventListener("keydown", function (ev) {
        if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); onOpen(); }
      });
    }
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
  var auditCache = [];
  var auditActor = "";
  var auditAction = "";
  var auditTarget = "";
  var auditFrom = "";
  var auditTo = "";
  var auditRange = "all";
  var auditHasMore = false;
  var homeSummary = null;
  var STALE_MS = 30000;
  var LIST_PAGE = 50;
  var WINDOW_ALL = 200;
  var EST_ROW = 72;
  var homeFetchedAt = 0;
  var inviteCursor = null;
  var inviteFetchedAt = 0;
  var inviteInFlight = false;
  var emailCursor = null;
  var emailFetchedAt = 0;
  var emailInFlight = false;
  var auditCursor = null;
  var auditFetchedAt = 0;
  var auditInFlight = false;
  var usersFetchedAt = 0;
  var keysUiReady = false;
  var onboardingUiReady = false;
  var SECTIONS = [
    { id: "home", can: true, title: "Home" },
    { id: "users", can: "usersView", title: "Users" },
    { id: "orgs", can: "orgsView", title: "Organisations" },
    { id: "invites", can: "invitesView", title: "Invites" },
    { id: "roles", can: "rolesManage", title: "Roles" },
    { id: "onboarding", can: "onboardingManage", title: "Onboarding" },
    { id: "overrides", can: "usersRoles", title: "Overrides" },
    { id: "emails", can: "emailsView", title: "Email log" },
    { id: "domains", can: "domains", title: "Domains" },
    { id: "audit", can: "audit", title: "Audit log" },
    { id: "keys", can: "apiKeysManage", title: "API keys" }
  ];

  function allowedSections() { return SECTIONS.filter(function (s) { return s.can === true || can[s.can] !== false; }); }
  function currentSection() {
    var id = (location.hash || "").replace(/^#/, "");
    var allowed = allowedSections();
    if (allowed.some(function (s) { return s.id === id; })) return id;
    return allowed.length ? allowed[0].id : "users";
  }
  var sectionScroll = {};
  var shownSection = null;
  var DOCK_SECTIONS = { home: true, users: true, invites: true, orgs: true };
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
  function showSection() {
    var id = currentSection();
    if (shownSection && shownSection !== id) sectionScroll[shownSection] = window.scrollY;
    document.querySelectorAll("main > .panel").forEach(function (p) { p.classList.toggle("is-current", p.id === id); });
    document.querySelectorAll(".dock a[href^='#']").forEach(function (a) {
      var on = a.getAttribute("href") === "#" + id;
      a.classList.toggle("is-active", on);
      if (on) a.setAttribute("aria-current", "page");
      else a.removeAttribute("aria-current");
    });
    var moreBtn = $("dock-more");
    if (moreBtn) {
      var moreOn = !DOCK_SECTIONS[id];
      moreBtn.classList.toggle("is-active", moreOn);
      if (moreOn) moreBtn.setAttribute("aria-current", "page");
      else moreBtn.removeAttribute("aria-current");
    }
    var meta = SECTIONS.filter(function (s) { return s.id === id; })[0];
    if ($("admin-title") && meta) $("admin-title").textContent = meta.title;
    if ($("desk-title") && meta) $("desk-title").textContent = meta.title;
    if ($("fab-invite") && can.invitesSend !== false) {
      $("fab-invite").classList.toggle("hidden-section", ["home","users","invites"].indexOf(id) < 0);
    }
    var hash = "#" + id;
    if (location.hash !== hash && allowedSections().length && (!location.hash || location.hash === "#")) {
      if (history.replaceState) history.replaceState(null, "", hash);
      else location.hash = id;
    }
    ensureSection(id);
    if (shownSection !== id) {
      var y = sectionScroll[id] || 0;
      requestAnimationFrame(function () { window.scrollTo(0, y); });
    }
    shownSection = id;
  }
  function ensureSection(id, force) {
    if (id === "home") loadSummary(force);
    else if (id === "users" || id === "overrides") { loadRolesLite(); loadUsers(false, force); }
    else if (id === "invites") loadInvites(false, force);
    else if (id === "emails") loadEmails(false, force);
    else if (id === "audit") { loadAudit(false, force); loadLogSettings(); }
    else if (id === "domains") loadDomains();
    else if (id === "roles") loadRoleData();
    else if (id === "keys") {
      if (!keysUiReady) { setupKeyUi(); keysUiReady = true; }
      loadKeys(); loadKeyAudit();
    } else if (id === "onboarding") {
      if (!onboardingUiReady) { setupOnboardingUi(); onboardingUiReady = true; }
    } else if (id === "orgs" && can.orgsView !== false) loadOrgs();
  }
  function refreshNow(name) {
    if (name === "invites") { inviteFetchedAt = 0; if (currentSection() === "invites") loadInvites(false, true); }
    if (name === "emails") { emailFetchedAt = 0; if (currentSection() === "emails") loadEmails(false, true); }
    if (name === "audit") { auditFetchedAt = 0; if (currentSection() === "audit") loadAudit(false, true); }
    if (name === "users") { usersFetchedAt = 0; if (currentSection() === "users" || currentSection() === "overrides") loadUsers(false, true); }
    if (currentSection() === "home") loadSummary(true);
    else homeFetchedAt = 0;
  }

  function openInvite() { loadRolesLite(); openSheet("invite-sheet"); }
  if ($("fab-invite")) $("fab-invite").addEventListener("click", openInvite);
  if ($("open-invite")) $("open-invite").addEventListener("click", openInvite);
  if ($("open-invite-users")) $("open-invite-users").addEventListener("click", openInvite);
  function openMore() { openSheet("more-sheet"); }
  if ($("open-more")) $("open-more").addEventListener("click", openMore);
  if ($("dock-more")) $("dock-more").addEventListener("click", openMore);
  document.addEventListener("click", function (e) {
    var a = e.target && e.target.closest ? e.target.closest("a[href^='#']") : null;
    if (!a) return;
    var href = a.getAttribute("href") || "";
    var next = href.replace(/^#/, "");
    if (!next || !SECTIONS.some(function (s) { return s.id === next; })) return;
    e.preventDefault();
    if (shownSection) sectionScroll[shownSection] = window.scrollY;
    if (location.hash !== "#" + next) {
      if (history.pushState) history.pushState(null, "", "#" + next);
      else location.hash = next;
    }
    closeSheets({ force: true });
    showSection();
  });
  window.addEventListener("popstate", function () { closeSheets({ force: true }); showSection(); });
  window.addEventListener("hashchange", function () { closeSheets({ force: true }); showSection(); });

  function bindChips(rootId, onChange) {
    var root = $(rootId); if (!root) return;
    root.addEventListener("click", function (e) {
      var chip = e.target.closest(".chip"); if (!chip) return;
      root.querySelectorAll(".chip").forEach(function (c) { c.classList.toggle("is-on", c === chip); c.setAttribute("aria-pressed", c === chip ? "true" : "false"); });
      onChange(chip.getAttribute("data-filter") || "all");
    });
  }

  function emptyBox(root, text) { root.textContent = ""; root.appendChild(el("p", "empty muted", text)); }

  function inviteActions(i) {
    var actions = el("div", "item-actions");
    if ((i.status === "pending" || i.status === "expired") && can.invitesSend !== false) {
      actions.appendChild(btn("Resend", "btn btn-outline btn-small", "Resend invite to " + i.email, function (b) {
        askConfirm({
          title: "Send a new invite",
          body: "Send a new invite to " + i.email + "? The existing link will stop working.",
          confirmLabel: "Send invite",
          onCancel: function () { b.disabled = false; },
          onConfirm: function () {
            post("/api/admin/invites/" + i.id + "/resend").then(function (r) { b.disabled = false; if (r.res.ok) { say("New invite sent to " + i.email + "."); refreshNow("invites"); refreshNow("audit"); refreshNow("emails"); } else fail(r); });
          }
        });
      }));
    }
    if (i.status === "pending" && can.invitesRevoke !== false) {
      actions.appendChild(btn("Revoke", "btn btn-outline btn-small", "Revoke invite for " + i.email, function (b) {
        askConfirm({
          title: "Revoke invite",
          body: "Revoke the invite for " + i.email + "? Their link will stop working.",
          confirmLabel: "Revoke",
          danger: true,
          onCancel: function () { b.disabled = false; },
          onConfirm: function () {
            post("/api/admin/invites/" + i.id + "/revoke").then(function (r) { if (r.res.ok) { say("Invite revoked."); refreshNow("invites"); refreshNow("audit"); } else { b.disabled = false; fail(r); } });
          }
        });
      }));
    }
    return actions.childNodes.length ? actions : null;
  }
  function loadInvites(append, force) {
    if (append && (inviteInFlight || !inviteCursor)) return;
    if (!append && inviteCache.length && !force) {
      renderInvites();
      setFresh("invites-fresh", inviteFetchedAt);
      if (isFresh(inviteFetchedAt)) return;
    }
    if (!append) {
      inviteCursor = null;
      if (!(inviteCache.length && !force) && $("invite-rows") && !$("invite-rows").querySelector(".item-card")) showSkeleton($("invite-rows"), 4);
    }
    var path = "/api/admin/invites?limit=" + LIST_PAGE;
    if (append && inviteCursor) path += "&cursor=" + encodeURIComponent(inviteCursor);
    inviteInFlight = true;
    get(path).then(function (d) {
      inviteInFlight = false;
      var incoming = d.invites || [];
      if (append) inviteCache = inviteCache.concat(incoming); else inviteCache = incoming;
      inviteCursor = d.nextCursor || null;
      inviteFetchedAt = Date.now();
      setFresh("invites-fresh", inviteFetchedAt);
      renderInvites();
    }, function (e) { inviteInFlight = false; denied(e); });
  }
  function paintInvite(i) {
    var title = i.name || i.email;
    var card = compactRow("article", title, title === i.email ? (i.jobTitle || "") : i.email);
    var chips = chipWrap();
    chips.appendChild(statusBadge(i.status));
    if (typeLabel(i.employeeType)) chips.appendChild(badge(typeLabel(i.employeeType), "sent"));
    card.appendChild(chips);
    var meta = el("p", "item-meta");
    if (i.sentAt) {
      meta.appendChild(document.createTextNode("Sent "));
      meta.appendChild(bindTime(el("time", "log-time"), i.sentAt));
    }
    if (i.status === "pending" && i.expiresAt) {
      meta.appendChild(document.createTextNode((i.sentAt ? " · " : "") + "Expires " + day(i.expiresAt)));
    }
    if (meta.childNodes.length) card.querySelector(".item-main").appendChild(meta);
    var actions = inviteActions(i);
    if (actions) card.appendChild(actions);
    return card;
  }
  function renderInvites() {
    var root = $("invite-rows"); if (!root) return;
    root.removeAttribute("aria-busy");
    var list = inviteCache.filter(function (i) { return inviteFilter === "all" || i.status === inviteFilter; });
    if (!list.length) {
      return emptyState(root,
        inviteCache.length ? "No invites in this filter" : "No invites yet",
        inviteCache.length ? "Try a different filter, or invite someone new." : "Tap Invite to send a link. Pending invites will appear here until they're accepted.");
    }
    renderWindowed(root, list, paintInvite);
    setMore("invites-more", Boolean(inviteCursor));
    updateNavBadges();
  }
  bindChips("invite-filters", function (f) { inviteFilter = f; renderInvites(); renderHome(); });
  $("invite-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, email = f.inviteEmail.value.trim(), name = f.inviteName.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { say("Enter a valid email address."); f.inviteEmail.focus(); return; }
    var submit = f.querySelector("button[type=submit]"); submit.disabled = true;
    post("/api/admin/invites", { email: email, name: name, jobTitle: f.inviteTitle.value.trim(), employeeType: f.inviteType.value, roleIds: checkedRoleIds("invite-roles") }).then(function (r) {
      submit.disabled = false;
      if (r.res.ok) { f.reset(); closeSheets({ force: true }); say("Invite sent to " + email + "."); } else fail(r);
      refreshNow("invites"); refreshNow("audit"); refreshNow("emails");
    });
  });

  var userSort = "newest";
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
  function fillRoleFilter() {
    fillSelect("f-role", allRoles.map(function (r) { return { value: r.id, label: r.name }; }), userRoleFilter, "Any role");
  }
  function fillOrgFilter() {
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
      b.setAttribute("data-tip", "Remove this filter");
      b.setAttribute("aria-label", "Remove " + label);
      b.addEventListener("click", clear);
      root.appendChild(b);
    }
    if (userFilter === "active") chip("Active", function () { setStatusFilter("all"); });
    if (userFilter === "disabled") chip("Disabled", function () { setStatusFilter("all"); });
    if (userUnconfirmed) chip("Unconfirmed", function () { setUnconfirmed(false); });
    if (userRoleFilter) {
      var role = allRoles.filter(function (r) { return r.id === userRoleFilter; })[0];
      chip(role ? role.name : userRoleFilter, function () { userRoleFilter = ""; if ($("f-role")) $("f-role").value = ""; loadUsers(false, true); });
    }
    if (userTypeFilter) chip(typeLabel(userTypeFilter) || userTypeFilter, function () { userTypeFilter = ""; if ($("f-type")) $("f-type").value = ""; loadUsers(false, true); });
    if (userOrgFilter) chip(userOrgFilter, function () { userOrgFilter = ""; if ($("f-org")) $("f-org").value = ""; loadUsers(false, true); });
    var qEl = $("f-q");
    if (qEl && qEl.value.trim()) chip("Search", function () {
      qEl.value = ""; syncClearBtn(); loadUsers(false, true); qEl.focus();
    });
    root.hidden = !root.childNodes.length;
  }
  function loadUsers(append, force) {
    if (append && userInFlight) return;
    if (!append && userCache.length && !force) {
      renderUsers();
      renderActiveFilters();
      updateUserCount();
      setFresh("users-fresh", usersFetchedAt);
      if (currentSection() === "overrides") renderOverrides();
      if (isFresh(usersFetchedAt)) return;
    }
    if (!append) {
      userOffset = 0;
      if (force || !userCache.length) userCache = [];
    }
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
      usersFetchedAt = Date.now();
      fillOrgFilter();
      renderUsers();
      renderActiveFilters();
      var more = $("users-more");
      if (more) more.hidden = typeof IntersectionObserver !== "undefined" || userCache.length >= userTotal;
      updateUserCount();
      setFresh("users-fresh", usersFetchedAt);
      if (currentSection() === "overrides") renderOverrides();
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
      if (r.res.ok) { say("Sent a new email to " + u.email + "."); loadUsers(false, true); refreshNow("audit"); refreshNow("emails"); if (done) done(true); }
      else { fail(r); if (done) done(false); }
    });
  }
  function setUserDisabled(u, disable, reason, done) {
    post("/api/admin/users/" + u.id + "/" + (disable ? "disable" : "enable"), disable ? { reason: reason || undefined } : {}).then(function (r) {
      if (r.res.ok) { say(u.email + (disable ? " disabled." : " enabled.")); loadUsers(false, true); refreshNow("audit"); if (done) done(true); }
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
  function paintUser(u) {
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
    return wrap;
  }
  function renderUsers() {
    var root = $("user-rows");
    root.removeAttribute("aria-busy");
    if (!userCache.length) return emptyState(root, "No people to show", "Try a different search or filter.");
    renderWindowed(root, userCache, paintUser);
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
    loadUsers(false, true);
  }
  function setUnconfirmed(on) {
    userUnconfirmed = on;
    var btn = $("f-unconfirmed");
    if (btn) { btn.classList.toggle("is-on", on); btn.setAttribute("aria-pressed", on ? "true" : "false"); }
    loadUsers(false, true);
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
      loadUsers(false, true);
      qInput.focus();
    });
  }
  if ($("f-sort")) {
    $("f-sort").addEventListener("change", function () {
      var v = $("f-sort").value;
      userSort = v === "name" || v === "last-active" ? v : "newest";
      loadUsers(false, true);
    });
  }
  if ($("f-role")) $("f-role").addEventListener("change", function () { userRoleFilter = $("f-role").value; loadUsers(false, true); });
  if ($("f-type")) $("f-type").addEventListener("change", function () { userTypeFilter = $("f-type").value; loadUsers(false, true); });
  if ($("f-org")) $("f-org").addEventListener("change", function () { userOrgFilter = $("f-org").value; loadUsers(false, true); });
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
        loadUsers(false, true); refreshNow("audit");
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
  $("user-search").addEventListener("submit", function (e) {
    e.preventDefault();
    if (userSearchTimer) clearTimeout(userSearchTimer);
    loadUsers(false, true);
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

  function openUser(u) {
    $("user-sheet-title").textContent = u.name || u.email;
    var body = $("user-sheet-body"); body.textContent = "";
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
          if (r.res.ok) { say("Updated staff details for " + u.email + "."); loadUsers(false, true); refreshNow("audit"); } else fail(r);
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
                  if (r.res.ok) { say("Signed out a device for " + u.email + "."); refreshNow("audit"); openUser(u); }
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
    if ((can.usersDisable !== undefined ? can.usersDisable : can.usersManage) !== false) {
      var action = u.disabled ? "enable" : "disable";
      body.appendChild(btn(u.disabled ? "Enable account" : "Disable account", u.disabled ? "btn btn-secondary" : "btn btn-outline", (u.disabled ? "Enable " : "Disable ") + u.email, function (b) {
        askConfirm({
          title: action === "disable" ? "Disable account" : "Enable account",
          body: action === "disable"
            ? "Disable " + u.email + "? They'll be signed out everywhere, SSO tokens stop working, and they can't sign in until enabled."
            : "Re-enable " + u.email + "? They'll be able to sign in again (previous sessions stay revoked).",
          reason: action === "disable",
          confirmLabel: action === "disable" ? "Disable account" : "Enable account",
          danger: action === "disable",
          onCancel: function () { b.disabled = false; openUser(u); },
          onConfirm: function (reason) {
            post("/api/admin/users/" + u.id + "/" + action, action === "disable" ? { reason: reason || undefined } : {}).then(function (r) {
              if (r.res.ok) { say(u.email + (action === "disable" ? " disabled." : " enabled.")); loadUsers(false, true); refreshNow("audit"); } else { b.disabled = false; fail(r); openUser(u); }
            });
          }
        });
      }));
    }
    if (can.usersRoles || (u.permissions && u.permissions.length)) body.appendChild(userPermsPanel(u));
    if (can.audit !== false) {
      body.appendChild(btn("Last 7 days of activity", "btn btn-secondary", "Show audit actions for " + u.email + " in the last 7 days", function () {
        closeSheets({ force: true });
        showPersonAudit(u);
      }));
    }
    if (can.emailsView !== false) {
      body.appendChild(btn("Email log", "btn btn-outline", "Show emails sent to " + u.email, function () {
        closeSheets({ force: true });
        showPersonEmails(u);
      }));
    }
    openSheet("user-sheet");
  }

  function renderOverrides() {
    var root = $("override-rows"); if (!root) return;
    root.textContent = ""; root.removeAttribute("aria-busy");
    var rows = [];
    userCache.forEach(function (u) {
      (u.overrides || []).forEach(function (o) { rows.push({ u: u, o: o }); });
    });
    if (!rows.length) return emptyState(root, "No overrides yet", "Open a person to grant or deny a permission just for them.");
    rows.forEach(function (row) {
      var card = compactRow("button", row.u.name || row.u.email, row.u.email);
      var chips = chipWrap();
      chips.appendChild(badge(row.o.effect === "deny" ? "Deny" : "Grant", row.o.effect === "deny" ? "warn" : "ok"));
      card.appendChild(chips);
      card.querySelector(".item-main").appendChild(el("p", "item-meta", row.o.permission + (row.o.reason ? " · " + row.o.reason : "")));
      card.addEventListener("click", function () { openUser(row.u); });
      root.appendChild(card);
    });
  }

  function loadDomains() {
    get("/api/admin/domains").then(function (d) {
      var ul = $("domain-rows"); ul.textContent = "";
      if (!d.domains.length) { var li = el("li", "muted", "None. Sign-up is invite-only."); ul.appendChild(li); return; }
      d.domains.forEach(function (x) {
        var li = document.createElement("li"); var s = document.createElement("span");
        s.textContent = "@" + x.domain + (x.note ? " · " + x.note : "") + (x.organisation ? " · attached to " + x.organisation + " (not a staff sign-up)" : ""); li.appendChild(s);
        li.appendChild(btn("Remove", "btn btn-outline btn-small", "Remove " + x.domain, function (b) {
          askConfirm({
            title: "Remove domain",
            body: "Stop allowing sign-up for @" + x.domain + "?",
            confirmLabel: "Remove",
            danger: true,
            onCancel: function () { b.disabled = false; },
            onConfirm: function () {
              post("/api/admin/domains/" + encodeURIComponent(x.domain) + "/remove").then(function (r) { if (r.res.ok) { say("Removed " + x.domain + "."); loadDomains(); refreshNow("audit"); } else { b.disabled = false; fail(r); } });
            }
          });
        }));
        ul.appendChild(li);
      });
    }, denied);
  }
  $("domain-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target;
    post("/api/admin/domains", { domain: f.domain.value, note: f.note.value }).then(function (r) {
      if (r.res.ok) { f.reset(); say("Added " + r.data.domain + "."); loadDomains(); refreshNow("audit"); } else fail(r);
    });
  });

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
        var head = el("h3", "day-head", londonDayLabel(iso));
        root.appendChild(head);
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
  function goHash(id) {
    if (shownSection) sectionScroll[shownSection] = window.scrollY;
    if (location.hash !== "#" + id) {
      if (history.pushState) history.pushState(null, "", "#" + id);
      else location.hash = id;
    }
    closeSheets({ force: true });
    showSection();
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
        var pre = el("pre", "", typeof value === "string" ? value : prettyJson(value));
        body.appendChild(pre);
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
          closeSheets({ force: true });
          openUser(person);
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
          closeSheets({ force: true });
          openUser(personEmail);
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

  function emailQuery(extra) {
    extra = extra || {};
    var qEl = $("email-q");
    var parts = [];
    var q = qEl ? qEl.value.trim() : "";
    if (q) parts.push("q=" + encodeURIComponent(q));
    if (emailFilter && emailFilter !== "all") parts.push("status=" + encodeURIComponent(emailFilter));
    if (emailTo) parts.push("to=" + encodeURIComponent(emailTo));
    if (emailFrom) parts.push("from=" + encodeURIComponent(emailFrom));
    if (emailUntil) parts.push("until=" + encodeURIComponent(emailUntil));
    if (extra.cursor) parts.push("cursor=" + encodeURIComponent(extra.cursor));
    if (extra.limit) parts.push("limit=" + extra.limit);
    return queryFrom(parts);
  }
  function renderEmailFilters() {
    var root = $("email-active-filters"); if (!root) return;
    root.textContent = "";
    function chip(label, clear) {
      var b = el("button", "chip is-on", label); b.type = "button"; b.setAttribute("data-tip", "Remove this filter");
      b.addEventListener("click", clear); root.appendChild(b);
    }
    if (emailTo) chip(emailTo, function () { emailTo = ""; if ($("email-filter-to")) $("email-filter-to").value = ""; loadEmails(false, true); });
    if (emailFrom) chip("From date", function () { emailFrom = ""; if ($("email-filter-from")) $("email-filter-from").value = ""; loadEmails(false, true); });
    if (emailUntil) chip("To date", function () { emailUntil = ""; if ($("email-filter-until")) $("email-filter-until").value = ""; loadEmails(false, true); });
    var qEl = $("email-q");
    if (qEl && qEl.value.trim()) chip("Search", function () { qEl.value = ""; loadEmails(false, true); });
    root.hidden = !root.childNodes.length;
  }
  function renderEmails() {
    var root = $("email-rows"); if (!root) return;
    root.textContent = ""; root.removeAttribute("aria-busy");
    if (!emailCache.length) return emptyState(root, "No emails in this filter", "Try a different status or search.");
    appendDayGroups(root, emailCache, function (e) { return e.sentAt; }, function (e) {
      var who = personLabel(e.to, directory());
      var card = logRow(who, (e.subject || "") + (e.template ? " · " + e.template : ""), statusBadge(e.status || ""), e.sentAt, function () { openLogDetail("email", e); });
      if (e.to && who !== e.to) card.querySelector(".item-main").appendChild(el("p", "item-meta", e.to));
      return card;
    });
    var more = $("emails-more");
    if (more) more.hidden = !emailHasMore;
    renderEmailFilters();
    renderHome();
  }
  function loadEmails(append, force) {
    if (append && (emailInFlight || !emailHasMore)) return;
    if (!append && emailCache.length && !force && isFresh(emailFetchedAt)) {
      renderEmails();
      setFresh("emails-fresh", emailFetchedAt);
      return;
    }
    if (!append) { emailCursor = ""; emailCache = []; emailHasMore = false; }
    if (!append && $("email-rows") && !$("email-rows").querySelector(".item-card") && !$("email-rows").querySelector(".day-head")) showSkeleton($("email-rows"), 5);
    emailInFlight = true;
    get("/api/admin/emails?" + emailQuery({ cursor: append ? emailCursor : "", limit: LIST_PAGE })).then(function (d) {
      emailInFlight = false;
      var incoming = d.emails || [];
      emailCache = append ? emailCache.concat(incoming) : incoming;
      emailCursor = d.nextCursor || "";
      emailHasMore = !!d.hasMore;
      if (incoming.length >= LIST_PAGE && !d.nextCursor) emailHasMore = false;
      emailFetchedAt = Date.now();
      setFresh("emails-fresh", emailFetchedAt);
      renderEmails();
    }, function () { emailInFlight = false; });
  }
  if ($("email-filters")) $("email-filters").addEventListener("click", function (e) {
    var chip = e.target.closest(".chip"); if (!chip || chip.id) return;
    $("email-filters").querySelectorAll("[data-filter]").forEach(function (c) {
      if (c.id) return;
      c.classList.toggle("is-on", c === chip);
      c.setAttribute("aria-pressed", c === chip ? "true" : "false");
    });
    emailFilter = chip.getAttribute("data-filter") || "all";
    loadEmails(false, true);
  });
  if ($("email-search")) $("email-search").addEventListener("submit", function (e) { e.preventDefault(); loadEmails(false, true); });
  if ($("email-open-filters")) $("email-open-filters").addEventListener("click", function () { openSheet("email-filter-sheet"); });
  if ($("email-filter-form")) $("email-filter-form").addEventListener("submit", function (e) {
    e.preventDefault();
    emailTo = ($("email-filter-to") && $("email-filter-to").value.trim()) || "";
    emailFrom = isoFromLocal($("email-filter-from") && $("email-filter-from").value);
    emailUntil = isoFromLocal($("email-filter-until") && $("email-filter-until").value);
    closeSheets();
    loadEmails(false, true);
  });
  if ($("email-filter-clear")) $("email-filter-clear").addEventListener("click", function () {
    emailTo = ""; emailFrom = ""; emailUntil = "";
    ["email-filter-to", "email-filter-from", "email-filter-until", "email-q"].forEach(function (id) { if ($(id)) $(id).value = ""; });
    closeSheets();
    loadEmails(false, true);
  });
  if ($("emails-more")) $("emails-more").addEventListener("click", function () { loadEmails(true); });
  if ($("email-export")) $("email-export").addEventListener("click", function () {
    downloadCsv("/api/admin/emails/export?" + emailQuery({}), "email-log.csv");
  });
  $("refresh-emails").addEventListener("click", function () {
    var b = $("refresh-emails"); b.disabled = true;
    post("/api/admin/emails/refresh?" + emailQuery({ limit: 50 })).then(function (r) {
      b.disabled = false;
      if (r.res.ok) { say("Refreshed " + (r.data.updated || 0) + " email status" + (r.data.updated === 1 ? "" : "es") + "."); loadEmails(false, true); } else fail(r);
    });
  });
  function showPersonEmails(u) {
    emailTo = u.email;
    emailFilter = "all";
    if ($("email-filter-to")) $("email-filter-to").value = u.email;
    if ($("email-filters")) $("email-filters").querySelectorAll("[data-filter]").forEach(function (c) {
      if (c.id) return;
      var on = (c.getAttribute("data-filter") || "") === "all";
      c.classList.toggle("is-on", on); c.setAttribute("aria-pressed", on ? "true" : "false");
    });
    goHash("emails");
    loadEmails(false, true);
  }

  function auditFromValue() {
    if (auditRange === "7d" && !auditFrom) return last7Iso();
    return auditFrom;
  }
  function auditQuery(extra) {
    extra = extra || {};
    var qEl = $("audit-q");
    var parts = [];
    var q = qEl ? qEl.value.trim() : "";
    if (q) parts.push("q=" + encodeURIComponent(q));
    if (auditActor) parts.push("actor=" + encodeURIComponent(auditActor));
    if (auditAction) parts.push("action=" + encodeURIComponent(auditAction));
    if (auditTarget) parts.push("target=" + encodeURIComponent(auditTarget));
    var from = auditFromValue();
    if (from) parts.push("from=" + encodeURIComponent(from));
    if (auditTo) parts.push("to=" + encodeURIComponent(auditTo));
    if (extra.cursor) parts.push("cursor=" + encodeURIComponent(extra.cursor));
    if (extra.limit) parts.push("limit=" + extra.limit);
    return queryFrom(parts);
  }
  function fillAuditActions() {
    var sel = $("audit-filter-action"); if (!sel || sel.options.length > 1) return;
    Object.keys(ACTION_LABELS).sort().forEach(function (key) {
      var opt = document.createElement("option"); opt.value = key; opt.textContent = ACTION_LABELS[key]; sel.appendChild(opt);
    });
  }
  function renderAuditFilters() {
    var root = $("audit-active-filters"); if (!root) return;
    root.textContent = "";
    function chip(label, clear) {
      var b = el("button", "chip is-on", label); b.type = "button"; b.setAttribute("data-tip", "Remove this filter");
      b.addEventListener("click", clear); root.appendChild(b);
    }
    if (auditActor) chip("Actor", function () { auditActor = ""; if ($("audit-filter-actor")) $("audit-filter-actor").value = ""; loadAudit(false, true); });
    if (auditAction) chip(actionLabel(auditAction), function () { auditAction = ""; if ($("audit-filter-action")) $("audit-filter-action").value = ""; loadAudit(false, true); });
    if (auditTarget) chip(auditTarget, function () { auditTarget = ""; if ($("audit-filter-target")) $("audit-filter-target").value = ""; loadAudit(false, true); });
    var qEl = $("audit-q");
    if (qEl && qEl.value.trim()) chip("Search", function () { qEl.value = ""; loadAudit(false, true); });
    root.hidden = !root.childNodes.length;
  }
  function renderAudit() {
    var root = $("audit-rows"); if (!root) return;
    root.textContent = ""; root.removeAttribute("aria-busy");
    if (!auditCache.length) return emptyState(root, "No activity in this filter", "Invites, role changes, overrides and other admin actions will appear here.");
    appendDayGroups(root, auditCache, function (a) { return a.createdAt; }, function (a) {
      return logRow(actionLabel(a.action), peopleLine(a.actorEmail, a.target), null, a.createdAt, function () { openLogDetail("audit", a); });
    });
    var more = $("audit-more");
    if (more) more.hidden = !auditHasMore;
    renderAuditFilters();
  }
  function loadAudit(append, force) {
    if (append && (auditInFlight || !auditHasMore)) return;
    if (!append && auditCache.length && !force && isFresh(auditFetchedAt)) {
      renderAudit();
      setFresh("audit-fresh", auditFetchedAt);
      return;
    }
    if (!append) { auditCursor = ""; auditCache = []; auditHasMore = false; }
    if (!append && $("audit-rows") && !$("audit-rows").querySelector(".item-card") && !$("audit-rows").querySelector(".day-head")) showSkeleton($("audit-rows"), 6);
    auditInFlight = true;
    get("/api/admin/audit?" + auditQuery({ cursor: append ? auditCursor : "", limit: LIST_PAGE })).then(function (d) {
      auditInFlight = false;
      var incoming = d.entries || [];
      if (incoming.length > LIST_PAGE) incoming = incoming.slice(0, LIST_PAGE);
      auditCache = append ? auditCache.concat(incoming) : incoming;
      auditCursor = d.nextCursor || "";
      auditHasMore = !!d.hasMore;
      auditFetchedAt = Date.now();
      setFresh("audit-fresh", auditFetchedAt);
      renderAudit();
    }, function () { auditInFlight = false; });
  }
  fillAuditActions();
  if ($("audit-filters")) $("audit-filters").addEventListener("click", function (e) {
    var chip = e.target.closest("[data-range]"); if (!chip) return;
    $("audit-filters").querySelectorAll("[data-range]").forEach(function (c) {
      c.classList.toggle("is-on", c === chip);
      c.setAttribute("aria-pressed", c === chip ? "true" : "false");
    });
    auditRange = chip.getAttribute("data-range") || "all";
    if (auditRange === "7d") auditFrom = last7Iso();
    else if (!($("audit-filter-from") && $("audit-filter-from").value)) auditFrom = "";
    loadAudit(false, true);
  });
  if ($("audit-search")) $("audit-search").addEventListener("submit", function (e) { e.preventDefault(); loadAudit(false, true); });
  if ($("audit-open-filters")) $("audit-open-filters").addEventListener("click", function () { fillAuditActions(); openSheet("audit-filter-sheet"); });
  if ($("audit-filter-form")) $("audit-filter-form").addEventListener("submit", function (e) {
    e.preventDefault();
    auditActor = ($("audit-filter-actor") && $("audit-filter-actor").value.trim()) || "";
    auditAction = ($("audit-filter-action") && $("audit-filter-action").value) || "";
    auditTarget = ($("audit-filter-target") && $("audit-filter-target").value.trim()) || "";
    auditFrom = isoFromLocal($("audit-filter-from") && $("audit-filter-from").value);
    auditTo = isoFromLocal($("audit-filter-to") && $("audit-filter-to").value);
    if (auditFrom) auditRange = "all";
    closeSheets();
    loadAudit(false, true);
  });
  if ($("audit-filter-clear")) $("audit-filter-clear").addEventListener("click", function () {
    auditActor = ""; auditAction = ""; auditTarget = ""; auditFrom = ""; auditTo = ""; auditRange = "all";
    ["audit-filter-actor", "audit-filter-action", "audit-filter-target", "audit-filter-from", "audit-filter-to", "audit-q"].forEach(function (id) { if ($(id)) $(id).value = ""; });
    if ($("audit-filters")) $("audit-filters").querySelectorAll("[data-range]").forEach(function (c) {
      var on = (c.getAttribute("data-range") || "") === "all";
      c.classList.toggle("is-on", on); c.setAttribute("aria-pressed", on ? "true" : "false");
    });
    closeSheets();
    loadAudit(false, true);
  });
  if ($("audit-more")) $("audit-more").addEventListener("click", function () { loadAudit(true); });
  if ($("audit-export")) $("audit-export").addEventListener("click", function () {
    downloadCsv("/api/admin/audit/export?" + auditQuery({}), "audit-log.csv");
  });
  if ($("refresh-audit")) $("refresh-audit").addEventListener("click", function () { loadAudit(false, true); say("Audit log updated."); });
  if ($("audit-retention")) $("audit-retention").addEventListener("submit", function (e) {
    e.preventDefault();
    post("/api/admin/logs/settings", {
      auditRetentionDays: $("audit-keep-days") ? Number($("audit-keep-days").value) : undefined,
      emailRetentionDays: $("email-keep-days") ? Number($("email-keep-days").value) : undefined
    }).then(function (r) {
      if (r.res.ok) say("Log retention saved."); else fail(r);
    });
  });
  function showPersonAudit(u) {
    auditTarget = u.email;
    auditRange = "7d";
    auditFrom = last7Iso();
    auditTo = "";
    if ($("audit-filter-target")) $("audit-filter-target").value = u.email;
    if ($("audit-filters")) $("audit-filters").querySelectorAll("[data-range]").forEach(function (c) {
      var on = (c.getAttribute("data-range") || "") === "7d";
      c.classList.toggle("is-on", on); c.setAttribute("aria-pressed", on ? "true" : "false");
    });
    goHash("audit");
    loadAudit(false, true);
  }
  function loadLogSettings() {
    if (can.auditExport === false) return;
    if ($("audit-retention")) $("audit-retention").hidden = false;
    get("/api/admin/logs/settings").then(function (d) {
      var s = d.settings || {};
      if ($("audit-keep-days") && s.auditRetentionDays) $("audit-keep-days").value = s.auditRetentionDays;
      if ($("email-keep-days") && s.emailRetentionDays) $("email-keep-days").value = s.emailRetentionDays;
    }, function () {});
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
  attachPull("emails", "email-ptr", function () { $("refresh-emails").click(); });
  attachPull("audit", "audit-ptr", function () { loadAudit(false, true); say("Audit log updated."); });
  attachPull("users", "users-ptr", function () { loadUsers(false, true); say("Users updated."); });
  attachPull("invites", "invite-ptr", function () { loadInvites(false, true); say("Invites updated."); });
  bindMore("invites-more", "invites-sentinel", function () { return Boolean(inviteCursor) && !inviteInFlight; }, function () { loadInvites(true); });
  bindMore("emails-more", "emails-sentinel", function () { return Boolean(emailCursor) && !emailInFlight; }, function () { loadEmails(true); });
  bindMore("audit-more", "audit-sentinel", function () { return Boolean(auditCursor) && !auditInFlight; }, function () { loadAudit(true); });

  var accessLevelCache = [];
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
    var blank = document.createElement("option"); blank.value = ""; blank.textContent = "Choose level…"; levelSel.appendChild(blank);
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
          if (r.res.ok) { say("Updated access for " + u.email + "."); loadUsers(false, true); refreshNow("audit"); closeSheets({ force: true }); } else fail(r);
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
      var blank = document.createElement("option"); blank.value = ""; blank.textContent = "Permission…"; sel.appendChild(blank);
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
          if (r.res.ok) { say("Saved override for " + u.email + "."); loadUsers(false, true); refreshNow("audit"); closeSheets({ force: true }); } else fail(r);
        });
      });
      wrap.appendChild(ov);
      (u.overrides || []).forEach(function (o) {
        var line = el("p", "item-meta");
        line.textContent = (o.effect === "deny" ? "Deny" : "Grant") + " " + o.permission + (o.reason ? " (" + o.reason + ")" : "") + " ";
        line.appendChild(btn("Remove", "btn btn-outline btn-small", "Remove override " + o.permission, function () {
          post("/api/admin/users/" + u.id + "/overrides/delete", { permission: o.permission }).then(function (r) {
            if (r.res.ok) { say("Removed override."); loadUsers(false, true); refreshNow("audit"); closeSheets({ force: true }); } else fail(r);
          });
        }));
        wrap.appendChild(line);
      });
    }
    setTimeout(function () {
      var customOnly = (u.roleIds || []).filter(function (id) {
        return ["owner", "admin", "leadership", "staff", "intern", "viewer"].indexOf(id) === -1;
      });
      // Role chips list only custom roles; access level is the dropdown above.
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

  function roleInitials(name) {
    var parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
    return String(name || "?").slice(0, 2).toUpperCase();
  }
  function roleCountLabel(r) {
    if (r.id === "admin" || r.id === "owner") return "Every permission";
    var n = (r.permissions || []).length;
    return n === 1 ? "1 permission" : n + " permissions";
  }
  function renderRoleCards() {
    var root = $("role-cards");
    if (!root) return;
    root.textContent = "";
    if (!allRoles.length) { root.appendChild(el("p", "muted", "No roles yet.")); return; }
    allRoles.forEach(function (r) {
      var card = el("button", "role-card");
      card.type = "button";
      card.setAttribute("aria-haspopup", "dialog");
      card.setAttribute("aria-label", (can.rolesManage ? "Edit " : "View ") + r.name);
      var mark = el("span", "role-mark", roleInitials(r.name));
      mark.setAttribute("aria-hidden", "true");
      var main = el("span", "role-main");
      main.appendChild(el("span", "role-name", r.name));
      if (r.description) main.appendChild(el("span", "role-desc", r.description));
      var meta = el("span", "role-meta");
      meta.appendChild(badge(r.isSystem ? "Default" : "Custom", r.isSystem ? "owner" : "sent"));
      meta.appendChild(el("span", "role-count", roleCountLabel(r)));
      main.appendChild(meta);
      var chev = el("span", "role-chevron");
      chev.setAttribute("aria-hidden", "true");
      card.appendChild(mark);
      card.appendChild(main);
      card.appendChild(chev);
      card.addEventListener("click", function () { openRole(r); });
      root.appendChild(card);
    });
  }
  function openRole(r) {
    var title = $("role-sheet-title");
    var body = $("role-sheet-body");
    if (!title || !body) return;
    var creating = !r;
    var locked = !creating && (r.id === "admin" || r.id === "owner");
    var readOnly = !can.rolesManage;
    title.textContent = creating ? "New role" : r.name;
    body.textContent = "";
    if (locked) body.appendChild(el("p", "hint", "This default role always has every permission. You can still change its name and description."));
    var nameIn = document.createElement("input");
    nameIn.type = "text"; nameIn.maxLength = 60; nameIn.id = "role-edit-name"; nameIn.autocomplete = "off";
    nameIn.value = creating ? "" : r.name;
    if (readOnly) nameIn.readOnly = true;
    var nameLab = el("label", "", "Name"); nameLab.setAttribute("for", "role-edit-name");
    var nameField = el("div", "field"); nameField.appendChild(nameLab); nameField.appendChild(nameIn);
    var descIn = document.createElement("textarea");
    descIn.maxLength = 240; descIn.rows = 3; descIn.id = "role-edit-desc";
    descIn.value = creating ? "" : (r.description || "");
    if (readOnly) descIn.readOnly = true;
    var descLab = el("label", "", "Description"); descLab.setAttribute("for", "role-edit-desc");
    var descField = el("div", "field"); descField.appendChild(descLab); descField.appendChild(descIn);
    body.appendChild(nameField);
    body.appendChild(descField);
    var perms = document.createElement("div");
    permissionChecks(perms, creating ? [] : (r.permissions || []), readOnly || locked, true);
    body.appendChild(perms);
    if (!readOnly) {
      var actions = el("div", "sheet-actions confirm-actions");
      var save = el("button", "btn btn-primary");
      save.type = "button";
      save.textContent = creating ? "Create role" : "Save role";
      save.addEventListener("click", function () {
        var name = nameIn.value.trim();
        if (!name) { say("Enter a role name."); nameIn.focus(); return; }
        var keys = [];
        Array.prototype.forEach.call(perms.querySelectorAll("input:checked"), function (box) { keys.push(box.value); });
        save.disabled = true;
        var req = creating
          ? post("/api/admin/roles", { name: name, description: descIn.value.trim(), permissions: keys })
          : post("/api/admin/roles/" + r.id, { name: name, description: descIn.value.trim(), permissions: locked ? undefined : keys });
        req.then(function (res) {
          save.disabled = false;
          if (!res.res.ok) return fail(res);
          say((creating ? "Created " : "Saved ") + res.data.role.name + ".");
          closeSheets({ force: true });
          loadRoleData();
          refreshNow("audit");
        });
      });
      actions.appendChild(save);
      if (!creating && !r.isSystem) {
        actions.appendChild(btn("Delete", "btn btn-outline", "Delete " + r.name, function (b) {
          askConfirm({
            title: "Delete role",
            body: "Delete the role " + r.name + "? People keep their other roles.",
            confirmLabel: "Delete",
            danger: true,
            onCancel: function () { b.disabled = false; openRole(r); },
            onConfirm: function () {
              post("/api/admin/roles/" + r.id + "/delete").then(function (res) {
                b.disabled = false;
                if (res.res.ok) { say("Deleted " + r.name + "."); loadRoleData(); loadUsers(false, true); refreshNow("audit"); }
                else { fail(res); openRole(r); }
              });
            }
          });
        }));
      }
      body.appendChild(actions);
    }
    var roleSnap = lsFieldSnapshot(body);
    setSheetDirtyCheck("role-sheet", function () { return lsFieldSnapshot(body) !== roleSnap; });
    openSheet("role-sheet");
  }
  if ($("open-role-create")) $("open-role-create").addEventListener("click", function () { openRole(null); });

  function loadRolesLite() {
    if (allRoles.length) { fillRoleFilter(); return Promise.resolve(); }
    return get("/api/admin/roles").then(function (d) {
      allRoles = d.roles || [];
      fillRoleFilter();
    }, function () {});
  }
  function loadRoleData() {
    return Promise.all([loadRolesLite(), get("/api/admin/catalogue")]).then(function (r) {
      catalogue = r[1].groups || [];
      roleCheckboxes("invite-roles", []);
      fillRoleFilter();
      renderRoleCards();
    }, function () {});
  }
  function loadSummary(force) {
    if (homeSummary && !force) {
      renderHome();
      setFresh("home-fresh", homeFetchedAt);
      if (isFresh(homeFetchedAt)) return;
    }
    get("/api/admin/summary").then(function (d) {
      homeSummary = d;
      homeFetchedAt = Date.now();
      setFresh("home-fresh", homeFetchedAt);
      renderHome();
    }, function () {});
  }

  function renderHome() {
    var stats = $("home-stats");
    if (!stats) return;
    stats.textContent = "";
    function stat(href, value, label, canKey) {
      if (canKey && can[canKey] === false) return;
      var a = el("a", "stat-card"); a.href = href;
      a.appendChild(el("span", "stat-value", String(value)));
      a.appendChild(el("span", "stat-label", label));
      stats.appendChild(a);
    }
    var pending = ((homeSummary && homeSummary.invites) || []).filter(function (i) { return i.status === "pending"; });
    var pendingCount = homeSummary && homeSummary.pendingInvites != null ? homeSummary.pendingInvites : pending.length;
    var people = homeSummary && homeSummary.usersTotal != null ? homeSummary.usersTotal : (usersReady ? (userTotal || userCache.length || 0) : "…");
    stat("#users", people, "People", "usersView");
    stat("#invites", pendingCount, pendingCount === 1 ? "Pending invite" : "Pending invites", "invitesView");
    var emails = (homeSummary && homeSummary.emails) || [];
    var latest = emails[0];
    stat("#emails", latest ? statusLabel(latest.status) : "-", latest ? "Latest email" : "No emails yet", "emailsView");
    var audit = (homeSummary && homeSummary.audit) || [];

    function fill(id, nodes, title, hint) {
      var root = $(id); if (!root) return;
      root.textContent = ""; root.removeAttribute("aria-busy");
      if (!nodes.length) return emptyState(root, title, hint);
      nodes.forEach(function (n) { root.appendChild(n); });
    }
    fill("home-invites", pending.slice(0, 5).map(function (i) {
      var row = compactRow("article", i.name || i.email, i.email);
      var chips = chipWrap(); chips.appendChild(statusBadge(i.status)); row.appendChild(chips);
      var actions = inviteActions(i);
      if (actions) row.appendChild(actions);
      row.addEventListener("click", function (ev) {
        if (ev.target.closest(".item-actions")) return;
        location.hash = "invites";
      });
      row.style.cursor = "pointer";
      return row;
    }), "No pending invites", "When you invite someone, they'll stay here until they accept.");
    fill("home-emails", emails.slice(0, 5).map(function (e) {
      return logRow(personLabel(e.to, directory()), e.subject || e.template || "", statusBadge(e.status || ""), e.sentAt);
    }), "No emails yet", "Invites, confirmation and password-reset emails will appear here.");
    fill("home-audit", audit.slice(0, 5).map(function (a) {
      return logRow(actionLabel(a.action), peopleLine(a.actorEmail, a.target), null, a.createdAt);
    }), "No activity yet", "Invites, role changes and overrides will appear here.");
    updateNavBadges();
  }

  function applyCan() {
    document.querySelectorAll("[data-can]").forEach(function (a) {
      var key = a.getAttribute("data-can");
      if (key && can[key] === false) a.classList.add("hidden-section");
    });
    [["invites", "invitesView"], ["users", "usersView"], ["orgs", "orgsView"], ["roles", "rolesManage"], ["emails", "emailsView"], ["domains", "domains"], ["audit", "audit"], ["overrides", "usersRoles"], ["keys", "apiKeysManage"], ["onboarding", "onboardingManage"]].forEach(function (pair) {
      var node = $(pair[0]);
      if (node && can[pair[1]] === false) node.classList.add("hidden-section");
    });
    if ($("invite-form") && can.invitesSend === false) $("invite-form").classList.add("hidden-section");
    if ($("fab-invite") && can.invitesSend === false) $("fab-invite").classList.add("hidden-section");
    if ($("open-invite-users") && can.invitesSend === false) $("open-invite-users").classList.add("hidden-section");
    if ($("refresh-emails") && can.emailsRefresh === false) $("refresh-emails").hidden = true;
  }

  var keyAppFilter = "all";
  var keyCache = [];
  function showKeySecret(secret) {
    var box = $("key-secret-box");
    var val = $("key-secret-value");
    if (!box || !val) return;
    val.textContent = secret;
    box.hidden = false;
  }
  function loadKeys() {
    var path = "/api/admin/keys" + (keyAppFilter !== "all" ? "?app=" + encodeURIComponent(keyAppFilter) : "");
    get(path).then(function (d) {
      keyCache = d.keys || [];
      var root = $("key-rows");
      if (!root) return;
      if (!keyCache.length) {
        emptyState(root, "No API keys yet", "Create a key for an app, copy the secret once, then push it with the CLI.");
        return;
      }
      root.textContent = "";
      root.removeAttribute("aria-busy");
      keyCache.forEach(function (k) {
        var row = el("div", "item-card key-row");
        var title = el("div", "item-title", k.app + " · " + (k.label || "key"));
        var meta = el("div", "item-meta", k.keyPrefix + "… · " + k.status + (k.expiresAt ? " · expires " + day(k.expiresAt) : ""));
        var actions = el("div", "item-actions");
        if (k.status === "active" || k.status === "overlapping") {
          actions.appendChild(btn("Rotate", "btn btn-outline btn-small", null, function (b) {
            post("/api/admin/keys/" + k.id + "/rotate", { overlapHours: 24 }).then(function (r) {
              b.disabled = false;
              if (!r.res.ok) return fail(r);
              say("Rotated key for " + k.app + ". Copy the new secret.");
              if (r.data.secret) showKeySecret(r.data.secret);
              openSheet("key-sheet");
              loadKeys();
              loadKeyAudit();
            });
          }));
          actions.appendChild(btn("Revoke", "btn btn-outline btn-small", null, function (b) {
            askConfirm({
              title: "Revoke key",
              body: "Revoke this key for " + k.app + "?",
              confirmLabel: "Revoke",
              danger: true,
              onCancel: function () { b.disabled = false; },
              onConfirm: function () {
                post("/api/admin/keys/" + k.id + "/revoke").then(function (r) {
                  b.disabled = false;
                  if (!r.res.ok) return fail(r);
                  say("Key revoked.");
                  loadKeys();
                  loadKeyAudit();
                });
              }
            });
          }));
        }
        row.appendChild(title);
        row.appendChild(meta);
        row.appendChild(actions);
        root.appendChild(row);
      });
    }, function () { say("Could not load API keys."); });
  }
  function loadKeyAudit() {
    var path = "/api/admin/keys/audit" + (keyAppFilter !== "all" ? "?app=" + encodeURIComponent(keyAppFilter) : "");
    get(path).then(function (d) {
      var root = $("key-audit-rows");
      if (!root) return;
      var rows = d.audit || [];
      if (!rows.length) { emptyState(root, "No key audit yet", ""); return; }
      root.textContent = "";
      rows.slice(0, 20).forEach(function (a) {
        root.appendChild(logRow(a.action, (a.actor || "") + (a.app ? " · " + a.app : ""), null, a.createdAt));
      });
    }, function () {});
  }
  function renderKeyFilters(apps) {
    var filters = $("key-app-filters");
    if (!filters) return;
    filters.textContent = "";
    ["all"].concat(apps).forEach(function (id) {
      var b = el("button", "chip" + (id === keyAppFilter ? " is-on" : ""));
      b.type = "button";
      b.textContent = id === "all" ? "All" : id;
      b.setAttribute("aria-pressed", id === keyAppFilter ? "true" : "false");
      b.addEventListener("click", function () {
        keyAppFilter = id;
        renderKeyFilters(apps);
        loadKeys();
        loadKeyAudit();
      });
      filters.appendChild(b);
    });
  }
  function setupKeyUi() {
    get("/api/admin/keys/apps").then(function (d) {
      var apps = d.apps || [];
      var sel = $("key-app");
      if (sel && !sel.options.length) {
        apps.forEach(function (id) {
          var o = document.createElement("option");
          o.value = id; o.textContent = id;
          sel.appendChild(o);
        });
      }
      renderKeyFilters(apps);
    }, function () {});
    var openBtn = $("open-key-create");
    if (openBtn && !openBtn.getAttribute("data-bound")) {
      openBtn.setAttribute("data-bound", "1");
      openBtn.addEventListener("click", function () {
        var box = $("key-secret-box");
        if (box) box.hidden = true;
        openSheet("key-sheet");
      });
    }
    var form = $("key-form");
    if (form && !form.getAttribute("data-bound")) {
      form.setAttribute("data-bound", "1");
      form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var app = ($("key-app") || {}).value;
        var label = (form.keyLabel && form.keyLabel.value || "").trim();
        post("/api/admin/keys", { app: app, label: label || "analytics" }).then(function (r) {
          if (!r.res.ok) return fail(r);
          say("Key created for " + app + ".");
          if (r.data.secret) showKeySecret(r.data.secret);
          loadKeys();
          loadKeyAudit();
        });
      });
    }
    var copyBtn = $("copy-key-secret");
    if (copyBtn && !copyBtn.getAttribute("data-bound")) {
      copyBtn.setAttribute("data-bound", "1");
      copyBtn.addEventListener("click", function () {
        var val = $("key-secret-value");
        if (!val || !val.textContent) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(val.textContent).then(function () { say("Secret copied."); }, function () { say("Could not copy - select it manually."); });
        } else say("Could not copy - select it manually.");
      });
    }
  }

  function parseResourceText(raw) {
    return String(raw || "").split(/\n+/).map(function (line) {
      line = line.trim();
      if (!line) return null;
      var parts = line.split("|");
      if (parts.length < 2) return null;
      var label = parts[0].trim();
      var url = parts.slice(1).join("|").trim();
      if (!label || !url) return null;
      return { label: label, url: url };
    }).filter(Boolean);
  }
  function resourceText(links) {
    return (links || []).map(function (l) { return l.label + " | " + l.url; }).join("\n");
  }
  function fillOnboarding(s) {
    if (!s) return;
    ["welcomeEmail","checklist","appsDirectory","adminNotification","inviteReminders","inviteExpiry"].forEach(function (k) {
      var el = $("ob-" + k);
      if (el) el.checked = !!s[k];
    });
    if ($("ob-inviteExpiryDays")) $("ob-inviteExpiryDays").value = String(s.inviteExpiryDays || 7);
    if ($("ob-resource-links")) $("ob-resource-links").value = resourceText(s.resourceLinks);
    if ($("ob-expiry-days-wrap")) $("ob-expiry-days-wrap").hidden = !s.inviteExpiry;
  }
  function setupOnboardingUi() {
    var form = $("onboarding-form");
    if (!form || form.getAttribute("data-bound")) return;
    form.setAttribute("data-bound", "1");
    var expiry = $("ob-inviteExpiry");
    if (expiry) expiry.addEventListener("change", function () {
      if ($("ob-expiry-days-wrap")) $("ob-expiry-days-wrap").hidden = !expiry.checked;
    });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var status = $("ob-status");
      var body = {
        welcomeEmail: !!$("ob-welcomeEmail").checked,
        checklist: !!$("ob-checklist").checked,
        appsDirectory: !!$("ob-appsDirectory").checked,
        adminNotification: !!$("ob-adminNotification").checked,
        inviteReminders: !!$("ob-inviteReminders").checked,
        inviteExpiry: !!$("ob-inviteExpiry").checked,
        inviteExpiryDays: Number($("ob-inviteExpiryDays").value || 7),
        resourceLinks: parseResourceText($("ob-resource-links").value)
      };
      post("/api/admin/onboarding", body).then(function (r) {
        if (!r.res.ok) return fail(r);
        fillOnboarding(r.data.settings);
        say("Onboarding settings saved.");
        if (status) status.textContent = "Saved.";
      });
    });
    var testBtn = $("ob-test-welcome");
    if (testBtn) testBtn.addEventListener("click", function () {
      testBtn.disabled = true;
      post("/api/admin/onboarding/test-welcome").then(function (r) {
        testBtn.disabled = false;
        if (!r.res.ok) return fail(r);
        say("Test welcome email sent to " + (r.data.to || "you") + ".");
      }).catch(function () { testBtn.disabled = false; say("Could not send the test email."); });
    });
    get("/api/admin/onboarding").then(function (d) {
      fillOnboarding(d.settings || {});
    }, function () { say("Could not load onboarding settings."); });
  }

  var selectedOrgId = "";
  var ORG_TOOL_NAMES = { live: "LifeSmart.live", "financial-quiz": "Financial Quiz", networth: "Net Worth", home: "LifeSmart Home" };
  function orgToolName(id) { return ORG_TOOL_NAMES[id] || id; }
  function fillOrgParents(orgs) {
    var sel = $("org-parent");
    if (!sel) return;
    var current = sel.value;
    sel.textContent = "";
    sel.appendChild(el("option", "", "None")).value = "";
    orgs.forEach(function (org) {
      var opt = el("option", "", org.name);
      opt.value = org.id;
      sel.appendChild(opt);
    });
    sel.value = current;
  }
  function loadOrgs() {
    var root = $("org-list");
    if (!root) return;
    get("/api/admin/orgs").then(function (d) {
      var orgs = d.organisations || [];
      orgNameCache = orgs.map(function (o) { return o.name; }).filter(Boolean);
      fillOrgFilter();
      fillOrgParents(orgs);
      if (selectedOrgId) return;
      root.hidden = false;
      root.textContent = "";
      if (!orgs.length) return emptyState(root, "No organisations yet", "Create a school or business, then turn on the tools they should have.");
      orgs.forEach(function (org) {
        var card = compactRow("button", org.name, org.kind + " · " + org.status + " · " + (org.memberCount || 0) + " people");
        card.addEventListener("click", function () { openOrg(org.id); });
        root.appendChild(card);
      });
    }, function () {});
  }
  function openOrg(id) {
    selectedOrgId = id;
    get("/api/admin/orgs/" + encodeURIComponent(id)).then(function (d) { renderOrg(d); }, function () { say("Couldn't open that organisation."); });
  }
  function renderOrg(d) {
    var org = d.organisation;
    var root = $("org-detail");
    var list = $("org-list");
    if (!root || !org) return;
    if (list) list.hidden = true;
    closeSheets({ force: true });
    root.hidden = false;
    root.textContent = "";
    var head = el("div", "panel-head");
    head.appendChild(btn("All organisations", "btn btn-secondary btn-small", "Back to organisations", function (b) {
      b.disabled = false;
      selectedOrgId = "";
      root.hidden = true;
      root.textContent = "";
      if (list) list.hidden = false;
      loadOrgs();
    }));
    head.appendChild(el("h3", "", org.name));
    root.appendChild(head);
    root.appendChild(el("p", "hint", org.kind + " · " + org.slug + " · " + org.status + (org.country ? " · " + org.country : "") + " · sign-up " + org.signupPolicy));
    if (can.orgsManage !== false) {
      var statusRow = el("div", "sheet-actions");
      statusRow.appendChild(btn(org.status === "suspended" ? "Activate" : "Suspend", org.status === "suspended" ? "btn btn-primary btn-small" : "btn btn-outline btn-small", org.status === "suspended" ? "Activate organisation" : "Suspend organisation", function (b) {
        var path = "/api/admin/orgs/" + encodeURIComponent(org.id) + (org.status === "suspended" ? "/activate" : "/suspend");
        post(path, {}).then(function (r) {
          b.disabled = false;
          if (!r.res.ok) return fail(r);
          say(org.status === "suspended" ? "Organisation active." : "Organisation suspended. Their tools drop on the next sign-in.");
          openOrg(org.id);
        });
      }));
      root.appendChild(statusRow);
    }
    root.appendChild(el("h3", "", "People"));
    var people = el("div", "card-list");
    (org.members || []).forEach(function (m) {
      var card = compactRow("article", m.email || m.userId, m.role);
      if (can.orgsMembers !== false) {
        var actions = el("div", "item-actions");
        ["owner", "admin", "member"].forEach(function (role) {
          if (role === m.role) return;
          actions.appendChild(btn(role, "btn btn-outline btn-small", "Make " + role, function (b) {
            post("/api/admin/orgs/" + encodeURIComponent(org.id) + "/members/" + encodeURIComponent(m.userId), { role: role }).then(function (r) {
              b.disabled = false;
              if (!r.res.ok) return fail(r);
              say("Role updated.");
              openOrg(org.id);
            });
          }));
        });
        actions.appendChild(btn("Remove", "btn btn-outline btn-small", "Remove from organisation", function (b) {
          post("/api/admin/orgs/" + encodeURIComponent(org.id) + "/members/" + encodeURIComponent(m.userId), { remove: true }).then(function (r) {
            b.disabled = false;
            if (!r.res.ok) return fail(r);
            say("Removed from this organisation. Their login stays if they belong somewhere else.");
            openOrg(org.id);
          });
        }));
        card.appendChild(actions);
      }
      people.appendChild(card);
    });
    if (!(org.members || []).length) people.appendChild(el("p", "muted", "No members yet."));
    root.appendChild(people);
    root.appendChild(el("h3", "", "Pending invites"));
    var invites = el("div", "card-list");
    (org.invites || []).forEach(function (invite) {
      var card = compactRow("article", invite.email, invite.role + (invite.expiresAt ? " · expires " + day(invite.expiresAt) : ""));
      invites.appendChild(card);
    });
    if (!(org.invites || []).length) invites.appendChild(el("p", "muted", org.pendingInvites ? "Pending invites exist." : "No pending invites."));
    root.appendChild(invites);
    if (can.orgsMembers !== false) {
      var inviteForm = el("form", "grid-form");
      inviteForm.appendChild(el("h3", "", "Invite someone"));
      var emailIn = el("input", "");
      emailIn.type = "email";
      emailIn.placeholder = "Email";
      emailIn.required = true;
      var nameIn = el("input", "");
      nameIn.type = "text";
      nameIn.placeholder = "Name (optional)";
      var roleIn = el("select", "");
      ["member", "admin", "owner"].forEach(function (role) {
        var opt = el("option", "", role);
        opt.value = role;
        roleIn.appendChild(opt);
      });
      inviteForm.appendChild(emailIn);
      inviteForm.appendChild(nameIn);
      inviteForm.appendChild(roleIn);
      var sendBtn = el("button", "btn btn-secondary", "Send invite");
      sendBtn.type = "submit";
      inviteForm.appendChild(sendBtn);
      inviteForm.addEventListener("submit", function (ev) {
        ev.preventDefault();
        post("/api/admin/orgs/" + encodeURIComponent(org.id) + "/invites", { email: emailIn.value, name: nameIn.value, role: roleIn.value }).then(function (r) {
          if (!r.res.ok) return fail(r);
          say(r.data.emailed === false ? "Invite saved. Email isn't configured, so share the link from Invites." : "Invite sent.");
          openOrg(org.id);
        });
      });
      root.appendChild(inviteForm);
    }
    root.appendChild(el("h3", "", "Tools"));
    var tools = el("div", "card-list");
    (org.entitlements || []).forEach(function (tool) {
      var card = compactRow("article", orgToolName(tool.toolId), tool.status + (tool.seats == null ? "" : " · " + tool.seats + " seats") + (tool.endsAt ? " · until " + day(tool.endsAt) : ""));
      if (can.orgsEntitlements !== false) {
        var actions = el("div", "item-actions");
        var next = tool.status === "paused" ? "active" : "paused";
        actions.appendChild(btn(next === "paused" ? "Pause" : "Resume", "btn btn-outline btn-small", next + " " + tool.toolId, function (b) {
          post("/api/admin/orgs/" + encodeURIComponent(org.id) + "/entitlements", { toolId: tool.toolId, status: next, seats: tool.seats, endsAt: tool.endsAt }).then(function (r) {
            b.disabled = false;
            if (!r.res.ok) return fail(r);
            say(next === "paused" ? "Tool paused." : "Tool resumed.");
            openOrg(org.id);
          });
        }));
        card.appendChild(actions);
      }
      tools.appendChild(card);
    });
    if (!(org.entitlements || []).length) tools.appendChild(el("p", "muted", "No tools turned on."));
    root.appendChild(tools);
    root.appendChild(el("h3", "", "Domains"));
    var domains = el("ul", "list");
    (org.domains || []).forEach(function (domain) {
      var li = el("li", "", domain.domain);
      if (can.orgsManage !== false) {
        li.appendChild(btn("Remove", "btn btn-outline btn-small", "Remove " + domain.domain, function (b) {
          post("/api/admin/orgs/" + encodeURIComponent(org.id) + "/domains/" + encodeURIComponent(domain.domain) + "/remove", {}).then(function (r) {
            b.disabled = false;
            if (!r.res.ok) return fail(r);
            say("Domain removed.");
            openOrg(org.id);
          });
        }));
      }
      domains.appendChild(li);
    });
    if (!(org.domains || []).length) domains.appendChild(el("li", "muted", "No domains."));
    root.appendChild(domains);
    if (can.orgsManage !== false) {
      var domainForm = el("form", "grid-form");
      var domainIn = el("input", "");
      domainIn.type = "text";
      domainIn.placeholder = "school.org.uk";
      domainIn.required = true;
      var addDomain = el("button", "btn btn-secondary", "Add domain");
      addDomain.type = "submit";
      domainForm.appendChild(domainIn);
      domainForm.appendChild(addDomain);
      domainForm.addEventListener("submit", function (ev) {
        ev.preventDefault();
        post("/api/admin/orgs/" + encodeURIComponent(org.id) + "/domains", { domain: domainIn.value }).then(function (r) {
          if (!r.res.ok) return fail(r);
          say("Domain attached. It no longer creates a staff account.");
          openOrg(org.id);
        });
      });
      root.appendChild(domainForm);
    }
    root.appendChild(el("h3", "", "Child organisations"));
    var children = el("div", "card-list");
    (org.children || []).forEach(function (child) {
      var card = compactRow("button", child.name, child.kind + " · " + child.status);
      card.addEventListener("click", function () { openOrg(child.id); });
      children.appendChild(card);
    });
    if (!(org.children || []).length) children.appendChild(el("p", "muted", "None. A parent only groups organisations; it does not share tools."));
    root.appendChild(children);
    if (can.orgsSupport !== false && org.kind !== "internal") {
      root.appendChild(el("h3", "", "Support"));
      var support = el("div", "sheet-actions");
      support.appendChild(btn("Open support session", "btn btn-secondary btn-small", "Open a support session", function (b) {
        post("/api/admin/orgs/" + encodeURIComponent(org.id) + "/support", { reason: "Accounts admin" }).then(function (r) {
          b.disabled = false;
          if (!r.res.ok) return fail(r);
          say("Support session open for 8 hours. Your staff permissions stay; this organisation is added beside them.");
        });
      }));
      support.appendChild(btn("Close support session", "btn btn-outline btn-small", "Close support session", function (b) {
        post("/api/admin/orgs/support/close", {}).then(function (r) {
          b.disabled = false;
          if (!r.res.ok) return fail(r);
          say("Support session closed.");
        });
      }));
      root.appendChild(support);
    }
    root.appendChild(el("h3", "", "Recent changes"));
    var audit = el("div", "card-list");
    (d.audit || []).slice(0, 12).forEach(function (entry) {
      audit.appendChild(logRow(entry.action, entry.actorEmail || "", null, entry.createdAt));
    });
    if (!(d.audit || []).length) audit.appendChild(el("p", "muted", "Nothing recorded for this organisation yet."));
    root.appendChild(audit);
  }
  var orgNew = $("org-new");
  if (orgNew) orgNew.addEventListener("click", function () {
    var detail = $("org-detail");
    selectedOrgId = "";
    if (detail) { detail.hidden = true; detail.textContent = ""; }
    if ($("org-list")) $("org-list").hidden = false;
    var orgForm = $("org-create");
    var orgSnap = lsFieldSnapshot(orgForm);
    setSheetDirtyCheck("org-sheet", function () { return lsFieldSnapshot(orgForm) !== orgSnap; });
    openSheet("org-sheet");
  });
  var orgCreate = $("org-create");
  if (orgCreate) orgCreate.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var f = ev.target;
    var tools = [];
    f.querySelectorAll("input[name='orgTool']:checked").forEach(function (box) { tools.push(box.value); });
    var seats = f.orgSeats.value.trim();
    var ends = f.orgEnds.value;
    var entitlements = tools.map(function (toolId) {
      return { toolId: toolId, status: f.orgToolStatus.value, seats: seats === "" ? null : Number(seats), endsAt: ends ? ends : null };
    });
    var body = {
      name: f.orgName.value,
      kind: f.orgKind.value,
      parentId: f.orgParent.value || null,
      country: f.orgCountry.value,
      signupPolicy: f.orgPolicy.value,
      domains: f.orgDomains.value,
      entitlements: entitlements,
      firstUser: f.orgFirstEmail.value.trim() ? { email: f.orgFirstEmail.value, name: f.orgFirstName.value, role: f.orgFirstRole.value } : null
    };
    post("/api/admin/orgs", body).then(function (r) {
      if (!r.res.ok) return fail(r);
      f.reset();
      closeSheets({ force: true });
      say("Organisation created.");
      var id = r.data.organisation && r.data.organisation.id;
      if (id) openOrg(id);
      else { selectedOrgId = ""; loadOrgs(); }
    });
  });

  var orgSwitch = $("org-switch");
  if (orgSwitch) orgSwitch.addEventListener("change", function () {
    post("/api/me/active-org", { organisationId: orgSwitch.value }).then(function (r) {
      if (r.res.ok) window.location.reload();
      else fail(r);
    });
  });

  get("/api/admin/me").then(function (d) {
    accessLevelCache = d.accessLevels || [];
    can = d.can || {};
    applyCan();
    showSection();
  }, denied);

})();
`;
