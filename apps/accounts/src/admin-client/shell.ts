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
  function openInvite() { if ($("invite-sheet")) openSheet("invite-sheet"); }
  if ($("fab-invite")) $("fab-invite").addEventListener("click", openInvite);
  if ($("open-invite")) $("open-invite").addEventListener("click", openInvite);
  function openMore() { openSheet("more-sheet"); }
  if ($("open-more")) $("open-more").addEventListener("click", openMore);
  if ($("dock-more")) $("dock-more").addEventListener("click", openMore);
  bootAdmin(function () {});
`;
