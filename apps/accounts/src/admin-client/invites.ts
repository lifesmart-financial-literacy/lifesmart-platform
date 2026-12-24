export const ADMIN_INVITES_BODY = String.raw`  function inviteActions(i) {
    var actions = el("div", "item-actions");
    if ((i.status === "pending" || i.status === "expired") && can.invitesSend !== false) {
      actions.appendChild(btn("Resend", "btn btn-outline btn-small", "Resend invite to " + i.email, function (b) {
        askConfirm({
          title: "Send a new invite",
          body: "Send a new invite to " + i.email + "? The existing link will stop working.",
          confirmLabel: "Send invite",
          onCancel: function () { b.disabled = false; },
          onConfirm: function () {
            post("/api/admin/invites/" + i.id + "/resend").then(function (r) { b.disabled = false; if (r.res.ok) { say("New invite sent to " + i.email + "."); loadInvites(); loadAudit(); loadEmails(); } else fail(r); });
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
            post("/api/admin/invites/" + i.id + "/revoke").then(function (r) { if (r.res.ok) { say("Invite revoked."); loadInvites(); loadAudit(); } else { b.disabled = false; fail(r); } });
          }
        });
      }));
    }
    return actions.childNodes.length ? actions : null;
  }
  loadInvites = function (append, force) {
    if (append && (inviteInFlight || !inviteCursor)) return;
    if (!append && inviteCache.length && !force && isFresh(inviteFetchedAt)) {
      renderInvites();
      return;
    }
    if (!append) { inviteCursor = null; inviteCache = []; }
    if (!append && $("invite-rows") && !$("invite-rows").querySelector(".item-card")) showSkeleton($("invite-rows"), 4);
    inviteInFlight = true;
    var path = "/api/admin/invites?limit=" + LIST_PAGE;
    if (append && inviteCursor) path += "&cursor=" + encodeURIComponent(inviteCursor);
    get(path).then(function (d) {
      inviteInFlight = false;
      var incoming = d.invites || [];
      inviteCache = append ? inviteCache.concat(incoming) : incoming;
      inviteCursor = d.nextCursor || null;
      inviteFetchedAt = Date.now();
      renderInvites();
      updateNavBadges();
      var more = $("invites-more");
      if (more) more.hidden = !inviteCursor;
    }, function (e) { inviteInFlight = false; denied(e); });
  }
  function renderInvites() {
    var root = $("invite-rows"); if (!root) return; root.textContent = ""; root.removeAttribute("aria-busy");
    var list = inviteCache.filter(function (i) { return inviteFilter === "all" || i.status === inviteFilter; });
    if (!list.length) {
      return emptyState(root,
        inviteCache.length ? "No invites in this filter" : "No invites yet",
        inviteCache.length ? "Try a different filter, or invite someone new." : "Tap Invite to send a link. Pending invites will appear here until they're accepted.");
    }
    list.forEach(function (i) {
      var title = i.name || i.email;
      var card = compactRow("article", title, title === i.email ? (i.jobTitle || "") : i.email);
      var chips = chipWrap();
      chips.appendChild(statusBadge(i.status));
      if (typeLabel(i.employeeType)) chips.appendChild(badge(typeLabel(i.employeeType), "sent"));
      card.appendChild(chips);
      var sub = [];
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
      root.appendChild(card);
    });

  }
  bindChips("invite-filters", function (f) { inviteFilter = f; renderInvites(); });
  if ($("invites-more")) $("invites-more").addEventListener("click", function () { loadInvites(true); });
  attachPull("invites", "invite-ptr", function () { loadInvites(false, true); });
  if ($("invite-form")) $("invite-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target, email = f.inviteEmail.value.trim(), name = f.inviteName.value.trim();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { say("Enter a valid email address."); f.inviteEmail.focus(); return; }
    var submit = f.querySelector("button[type=submit]"); submit.disabled = true;
    post("/api/admin/invites", { email: email, name: name, jobTitle: f.inviteTitle.value.trim(), employeeType: f.inviteType.value, roleIds: checkedRoleIds("invite-roles") }).then(function (r) {
      submit.disabled = false;
      if (r.res.ok) { f.reset(); closeSheets({ force: true }); say("Invite sent to " + email + "."); } else fail(r);
      loadInvites(); loadAudit(); loadEmails();
    });
  });

  bootAdmin(function () {
    if (can.invitesView === false) return;
    get("/api/admin/roles").then(function (d) {
      allRoles = d.roles || [];
      roleCheckboxes("invite-roles", []);
    }, function () {});
    loadInvites();
  });
`;
