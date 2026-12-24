export const ADMIN_DOMAINS_BODY = String.raw`  function loadDomains() {
    get("/api/admin/domains").then(function (d) {
      var ul = $("domain-rows"); ul.textContent = "";
      if (!d.domains.length) { var li = el("li", "muted", "None. Sign-up is invite-only."); ul.appendChild(li); return; }
      d.domains.forEach(function (x) {
        var li = document.createElement("li"); var s = document.createElement("span");
        s.textContent = "@" + x.domain + (x.note ? " · " + x.note : "") + (x.organisation ? " · attached to " + x.organisation + " (not a staff sign-up)" : ""); li.appendChild(s);
        li.appendChild(btn("Remove", "btn btn-outline btn-small", "Remove " + x.domain, function (b) {
          askConfirm({
            title: "Remove domain",
            body: "Stop allowing sign-up for @" + x.domain + "?",
            confirmLabel: "Remove",
            danger: true,
            onCancel: function () { b.disabled = false; },
            onConfirm: function () {
              post("/api/admin/domains/" + encodeURIComponent(x.domain) + "/remove").then(function (r) { if (r.res.ok) { say("Removed " + x.domain + "."); loadDomains(); loadAudit(); } else { b.disabled = false; fail(r); } });
            }
          });
        }));
        ul.appendChild(li);
      });
    }, denied);
  }
  $("domain-form").addEventListener("submit", function (e) {
    e.preventDefault();
    var f = e.target;
    post("/api/admin/domains", { domain: f.domain.value, note: f.note.value }).then(function (r) {
      if (r.res.ok) { f.reset(); say("Added " + r.data.domain + "."); loadDomains(); loadAudit(); } else fail(r);
    });
  });


  bootAdmin(function () { if (can.domains !== false) loadDomains(); });
`;
