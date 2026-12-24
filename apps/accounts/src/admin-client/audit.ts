export const ADMIN_AUDIT_BODY = String.raw`  loadAudit = function () {
    if ($("audit-rows") && !$("audit-rows").querySelector(".item-card")) showSkeleton($("audit-rows"), 6);
    get("/api/admin/audit").then(function (d) {
      auditCache = d.entries || [];
      renderAudit();
    }, function () {});
  }
  if ($("refresh-audit")) $("refresh-audit").addEventListener("click", function () { loadAudit(); say("Audit log updated."); });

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
  attachPull("audit", "audit-ptr", function () { loadAudit(); say("Audit log updated."); });

  bootAdmin(function () { if (can.audit !== false) loadAudit(); });
`;
