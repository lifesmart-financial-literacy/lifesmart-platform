export const ADMIN_ORG_BODY = String.raw`
  var ORG_TOOL_NAMES = { live: "LifeSmart.live", "financial-quiz": "Financial Quiz", networth: "Net Worth", home: "LifeSmart Home" };
  function orgToolName(id) { return ORG_TOOL_NAMES[id] || id; }
  function orgId() {
    var root = document.querySelector("main");
    return (root && root.getAttribute("data-entity-id")) || "";
  }
  function currentOrgTab() {
    return new URLSearchParams(location.search).get("tab") || "members";
  }
  function openOrg(id) {
    get("/api/admin/orgs/" + encodeURIComponent(id)).then(function (d) { renderOrg(d); }, function () { say("Couldn't open that organisation."); });
  }
  function renderOrg(d) {
    var org = d.organisation;
    var root = $("org-detail-body");
    if (!root || !org) return;
    root.textContent = "";
    root.removeAttribute("aria-busy");
    if ($("h-org")) $("h-org").textContent = org.name;
    if ($("desk-title")) $("desk-title").textContent = org.name;
    if ($("admin-title")) $("admin-title").textContent = org.name;
    if ($("org-meta")) $("org-meta").textContent = org.kind + " · " + org.slug + " · " + org.status + (org.country ? " · " + org.country : "") + " · sign-up " + org.signupPolicy;
    var tab = currentOrgTab();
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
    if (tab === "members") {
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
        invites.appendChild(compactRow("article", invite.email, invite.role + (invite.expiresAt ? " · expires " + day(invite.expiresAt) : "")));
      });
      if (!(org.invites || []).length) invites.appendChild(el("p", "muted", org.pendingInvites ? "Pending invites exist." : "No pending invites."));
      root.appendChild(invites);
      if (can.orgsMembers !== false) {
        var inviteForm = el("form", "grid-form");
        inviteForm.appendChild(el("h3", "", "Invite someone"));
        var emailIn = el("input", ""); emailIn.type = "email"; emailIn.placeholder = "Email"; emailIn.required = true;
        var nameIn = el("input", ""); nameIn.type = "text"; nameIn.placeholder = "Name (optional)";
        var roleIn = el("select", "");
        ["member", "admin", "owner"].forEach(function (role) { var opt = el("option", "", role); opt.value = role; roleIn.appendChild(opt); });
        inviteForm.appendChild(emailIn); inviteForm.appendChild(nameIn); inviteForm.appendChild(roleIn);
        var sendBtn = el("button", "btn btn-secondary", "Send invite"); sendBtn.type = "submit"; inviteForm.appendChild(sendBtn);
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
    }
    if (tab === "tools") {
      root.appendChild(el("h3", "", "Tools and seats"));
      var tools = el("div", "card-list");
      (org.entitlements || []).forEach(function (tool) {
        var card = compactRow("article", orgToolName(tool.toolId), tool.status + (tool.seats == null ? "" : " · " + tool.seats + " seats") + (tool.endsAt ? " · until " + day(tool.endsAt) : ""));
        if (can.orgsEntitlements !== false) {
          var tActions = el("div", "item-actions");
          var next = tool.status === "paused" ? "active" : "paused";
          tActions.appendChild(btn(next === "paused" ? "Pause" : "Resume", "btn btn-outline btn-small", next + " " + tool.toolId, function (b) {
            post("/api/admin/orgs/" + encodeURIComponent(org.id) + "/entitlements", { toolId: tool.toolId, status: next, seats: tool.seats, endsAt: tool.endsAt }).then(function (r) {
              b.disabled = false;
              if (!r.res.ok) return fail(r);
              say(next === "paused" ? "Tool paused." : "Tool resumed.");
              openOrg(org.id);
            });
          }));
          card.appendChild(tActions);
        }
        tools.appendChild(card);
      });
      if (!(org.entitlements || []).length) tools.appendChild(el("p", "muted", "No tools turned on."));
      root.appendChild(tools);
    }
    if (tab === "domains") {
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
        var domainIn = el("input", ""); domainIn.type = "text"; domainIn.placeholder = "school.org.uk"; domainIn.required = true;
        var addDomain = el("button", "btn btn-secondary", "Add domain"); addDomain.type = "submit";
        domainForm.appendChild(domainIn); domainForm.appendChild(addDomain);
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
        var card = compactRow("a", child.name, child.kind + " · " + child.status);
        card.href = "/admin/orgs/" + encodeURIComponent(child.id);
        children.appendChild(card);
      });
      if (!(org.children || []).length) children.appendChild(el("p", "muted", "None. A parent only groups organisations; it does not share tools."));
      root.appendChild(children);
    }
    if (tab === "support") {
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
  }
  bootAdmin(function () {
    var id = orgId();
    if (id) openOrg(id);
  });
`;
