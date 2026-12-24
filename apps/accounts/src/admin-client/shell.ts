export const ADMIN_SHELL_BODY = String.raw`
  var HASH_REDIRECTS = { home: "/admin", users: "/admin/users", invites: "/admin/invites", roles: "/admin/roles", domains: "/admin/domains", orgs: "/admin/orgs", audit: "/admin/audit", emails: "/admin/emails", keys: "/admin/keys", onboarding: "/admin/onboarding", overrides: "/admin/users" };
  if (location.pathname === "/admin" && location.hash) {
    var key = (location.hash || "").replace(/^#/, "").split("?")[0].split("/")[0];
    if (HASH_REDIRECTS[key]) {
      location.replace(HASH_REDIRECTS[key]);
      return;
    }
  }
  if (history.scrollRestoration) history.scrollRestoration = "auto";
  var sectionScroll = {};
  window.addEventListener("popstate", function () { closeSheets({ force: true }); });
  function openInvite() { if ($("invite-sheet")) openSheet("invite-sheet"); }
  if ($("open-invite")) $("open-invite").addEventListener("click", openInvite);
  if ($("open-invite-users")) $("open-invite-users").addEventListener("click", openInvite);
  function openMore() { openSheet("more-sheet"); }
  if ($("dock-more")) $("dock-more").addEventListener("click", openMore);
  var moreBtn = $("dock-more");
  if (moreBtn) {
    var path = location.pathname;
    var onDock = path === "/admin" || path.indexOf("/admin/users") === 0 || path.indexOf("/admin/invites") === 0 || path.indexOf("/admin/orgs") === 0;
    if (!onDock) {
      moreBtn.classList.add("is-active");
      moreBtn.setAttribute("aria-current", "page");
    }
  }
  bootAdmin(function () { updateNavBadges(); });
`;
