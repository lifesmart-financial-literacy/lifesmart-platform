export const ADMIN_ORGS_BODY = String.raw`
  function loadOrgs() {
    var root = $("org-list");
    if (!root) return;
    get("/api/admin/orgs").then(function (d) {
      var orgs = d.organisations || [];
      root.textContent = "";
      if (!orgs.length) return emptyState(root, "No organisations yet", "Create a school or business, then turn on the tools they should have.");
      orgs.forEach(function (org) {
        var card = compactRow("a", org.name, org.kind + " · " + org.status + " · " + (org.memberCount || 0) + " people");
        card.href = "/admin/orgs/" + encodeURIComponent(org.id);
        root.appendChild(card);
      });
    }, function () {});
  }
  bootAdmin(function () { if (can.orgsView !== false) loadOrgs(); });
`;
