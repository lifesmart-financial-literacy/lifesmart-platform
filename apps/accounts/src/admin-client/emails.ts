export const ADMIN_EMAILS_BODY = String.raw`  function emailQuery(extra) {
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
      var b = el("button", "chip is-on", label); b.type = "button"; b.setAttribute("data-tooltip", "Remove this filter");
      b.addEventListener("click", clear); root.appendChild(b);
    }
    if (emailTo) chip(emailTo, function () { emailTo = ""; if ($("email-filter-to")) $("email-filter-to").value = ""; loadEmails(false, true); });
    if (emailFrom) chip("From date", function () { emailFrom = ""; if ($("email-filter-from")) $("email-filter-from").value = ""; loadEmails(false, true); });
    if (emailUntil) chip("To date", function () { emailUntil = ""; if ($("email-filter-until")) $("email-filter-until").value = ""; loadEmails(false, true); });
    var qEl = $("email-q");
    if (qEl && qEl.value.trim()) chip("Search", function () { qEl.value = ""; loadEmails(false, true); });
    root.hidden = !root.childNodes.length;
  }
  renderEmails = function () {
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
    updateNavBadges();
  }
  loadEmails = function loadEmails(append, force) {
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
  if ($("refresh-emails")) $("refresh-emails").addEventListener("click", function () {
    var b = $("refresh-emails"); b.disabled = true;
    post("/api/admin/emails/refresh?" + emailQuery({ limit: 50 })).then(function (r) {
      b.disabled = false;
      if (r.res.ok) { say("Refreshed " + (r.data.updated || 0) + " email status" + (r.data.updated === 1 ? "" : "es") + "."); loadEmails(false, true); } else fail(r);
    });
  });
  attachPull("emails", "email-ptr", function () { if ($("refresh-emails")) $("refresh-emails").click(); });
  bootAdmin(function () { if (can.emailsView !== false) loadEmails(false, true); });
`;
