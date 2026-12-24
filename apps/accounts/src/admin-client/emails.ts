export const ADMIN_EMAILS_BODY = String.raw`  loadEmails = function () {
    if ($("email-rows") && !$("email-rows").querySelector(".item-card")) showSkeleton($("email-rows"), 5);
    get("/api/admin/emails").then(function (d) { emailCache = d.emails || []; renderEmails(emailCache); }, function () {});
  }
  function emailMatchesFilter(e, filter) {
    if (filter === "all") return true;
    return statusTone(e.status || "") === filter || normalizeCode(e.status || "") === filter;
  }
  renderEmails = function (list) {
    emailCache = list || emailCache;
    var root = $("email-rows"); if (!root) return; root.textContent = ""; root.removeAttribute("aria-busy");
    var shown = emailCache.filter(function (e) { return emailMatchesFilter(e, emailFilter); });
    if (!shown.length) return emptyState(root, emailCache.length ? "No emails in this filter" : "No emails yet", emailCache.length ? "Try a different status filter." : "Invites, confirmation and password-reset emails will appear here.");
    shown.forEach(function (e) {
      var who = personLabel(e.to, directory());
      var card = logRow(who, (e.subject || "") + (e.template ? " · " + e.template : ""), statusBadge(e.status || ""), e.sentAt);
      if (e.to && who !== e.to) card.querySelector(".item-main").appendChild(el("p", "item-meta", e.to));
      if (e.resendId) {
        var actions = el("div", "item-actions");
        actions.appendChild(btn("Refresh status", "btn btn-outline btn-small", "Refresh status for " + e.to, function (b) {
          post("/api/admin/emails/" + e.id + "/refresh").then(function (r) {
            b.disabled = false;
            if (r.res.ok) { say("Updated status for " + e.to + ": " + statusLabel(r.data.email.status) + "."); loadEmails(); } else fail(r);
          });
        }));
        card.appendChild(actions);
      }
      root.appendChild(card);
    });
  }
  bindChips("email-filters", function (f) { emailFilter = f; renderEmails(emailCache); });
  if ($("refresh-emails")) $("refresh-emails").addEventListener("click", function () {
    var b = $("refresh-emails"); b.disabled = true;
    post("/api/admin/emails/refresh").then(function (r) {
      b.disabled = false;
      if (r.res.ok) { say("Refreshed " + (r.data.updated || 0) + " email status" + (r.data.updated === 1 ? "" : "es") + "."); renderEmails(r.data.emails || []); } else fail(r);
    });
  });

  renderAudit = function () {
    var root = $("audit-rows"); if (!root) return;
    root.textContent = ""; root.removeAttribute("aria-busy");
    if (!auditCache.length) return emptyState(root, "No activity yet", "Invites, role changes, overrides and other admin actions will appear here.");
    auditCache.forEach(function (a) {
      var card = logRow(actionLabel(a.action), peopleLine(a.actorEmail, a.target), null, a.createdAt);
      root.appendChild(card);
    });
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
  attachPull("emails", "email-ptr", function () { if ($("refresh-emails")) $("refresh-emails").click(); });

  bootAdmin(function () { if (can.emailsView !== false) loadEmails(); });
`;
