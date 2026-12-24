export const ADMIN_HOME_BODY = String.raw`
  function renderHomeCards(d) {
    var stats = $("home-stats");
    if (stats) {
      stats.textContent = "";
      function stat(href, value, label) {
        var a = el("a", "stat-card"); a.href = href;
        a.appendChild(el("span", "stat-value", String(value)));
        a.appendChild(el("span", "stat-label", label));
        stats.appendChild(a);
      }
      var c = d.counts || {};
      if (can.invitesView !== false) stat("/admin/invites", c.pendingInvites || 0, (c.pendingInvites === 1) ? "Pending invite" : "Pending invites");
      if (can.emailsView !== false) stat("/admin/emails", c.bouncedEmails || 0, (c.bouncedEmails === 1) ? "Bounced email" : "Bounced emails");
      if (can.usersView !== false) stat("/admin/users", c.usersWithoutRoles || 0, (c.usersWithoutRoles === 1) ? "User without a role" : "Users without roles");
    }
    function fill(id, rows, emptyTitle, emptyHint, hrefFor) {
      var root = $(id); if (!root) return;
      root.textContent = "";
      root.removeAttribute("aria-busy");
      if (!rows.length) return emptyState(root, emptyTitle, emptyHint);
      rows.forEach(function (row) {
        var card = compactRow("a", row.title, row.subtitle);
        card.href = hrefFor(row);
        if (row.status) card.appendChild(statusBadge(row.status));
        root.appendChild(card);
      });
    }
    fill("home-invites", (d.pendingInvites || []).map(function (i) {
      return { title: i.name || i.email, subtitle: i.email, status: i.status, href: "/admin/invites" };
    }), "No pending invites to chase", "When you invite someone, they'll stay here until they accept.", function () { return "/admin/invites"; });
    fill("home-emails", (d.bouncedEmails || []).map(function (e) {
      return { title: e.to || e.subject || "Email", subtitle: e.subject || e.template || "", status: e.status, href: "/admin/emails" };
    }), "No bounced emails", "Failed deliveries will appear here so you can follow up.", function () { return "/admin/emails"; });
    fill("home-noroles", (d.usersWithoutRoles || []).map(function (u) {
      return { title: u.name || u.email, subtitle: u.email, id: u.id };
    }), "Everyone has a role", "People without a role will appear here.", function (row) { return "/admin/users/" + encodeURIComponent(row.id); });
  }
  bootAdmin(function () {
    get("/api/admin/summary").then(function (d) {
      homeSummary = d;
      updateNavBadges();
      setFresh("home-fresh", Date.now());
    }, function () {});
    get("/api/admin/home").then(renderHomeCards, function () { say("Could not load the admin home."); });
  });
`;
