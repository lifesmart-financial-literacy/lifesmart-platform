export const ADMIN_AUDIT_BODY = String.raw`  function auditFromValue() {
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
      var b = el("button", "chip is-on", label); b.type = "button"; b.setAttribute("data-tooltip", "Remove this filter");
      b.addEventListener("click", clear); root.appendChild(b);
    }
    if (auditActor) chip("Actor", function () { auditActor = ""; if ($("audit-filter-actor")) $("audit-filter-actor").value = ""; loadAudit(false, true); });
    if (auditAction) chip(actionLabel(auditAction), function () { auditAction = ""; if ($("audit-filter-action")) $("audit-filter-action").value = ""; loadAudit(false, true); });
    if (auditTarget) chip(auditTarget, function () { auditTarget = ""; if ($("audit-filter-target")) $("audit-filter-target").value = ""; loadAudit(false, true); });
    var qEl = $("audit-q");
    if (qEl && qEl.value.trim()) chip("Search", function () { qEl.value = ""; loadAudit(false, true); });
    root.hidden = !root.childNodes.length;
  }
  renderAudit = function () {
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
  loadAudit = function loadAudit(append, force) {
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
  function loadLogSettings() {
    if (can.auditExport === false) return;
    if ($("audit-retention")) $("audit-retention").hidden = false;
    get("/api/admin/logs/settings").then(function (d) {
      var s = d.settings || {};
      if ($("audit-keep-days") && s.auditRetentionDays) $("audit-keep-days").value = s.auditRetentionDays;
      if ($("email-keep-days") && s.emailRetentionDays) $("email-keep-days").value = s.emailRetentionDays;
    }, function () {});
  }
  attachPull("audit", "audit-ptr", function () { loadAudit(false, true); say("Audit log updated."); });
  (function readQuery() {
    var params = new URLSearchParams(location.search);
    if (params.get("target")) {
      auditTarget = params.get("target");
      if ($("audit-filter-target")) $("audit-filter-target").value = auditTarget;
    }
    if (params.get("q") && $("audit-q")) $("audit-q").value = params.get("q");
  })();
  bootAdmin(function () { if (can.audit !== false) { loadAudit(false, true); loadLogSettings(); } });
`;
