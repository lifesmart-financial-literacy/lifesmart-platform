export const ADMIN_KEYS_BODY = String.raw`
  var keyAppFilter = "all";
  var keyCache = [];
  function showKeySecret(secret) {
    var box = $("key-secret-box");
    var val = $("key-secret-value");
    if (!box || !val) return;
    val.textContent = secret;
    box.hidden = false;
  }
  function loadKeys() {
    var path = "/api/admin/keys" + (keyAppFilter !== "all" ? "?app=" + encodeURIComponent(keyAppFilter) : "");
    get(path).then(function (d) {
      keyCache = d.keys || [];
      var root = $("key-rows");
      if (!root) return;
      if (!keyCache.length) {
        emptyState(root, "No API keys yet", "Create a key for an app, copy the secret once, then push it with the CLI.");
        return;
      }
      root.textContent = "";
      root.removeAttribute("aria-busy");
      keyCache.forEach(function (k) {
        var row = el("div", "item-card key-row");
        var title = el("div", "item-title", k.app + " · " + (k.label || "key"));
        var meta = el("div", "item-meta", k.keyPrefix + "… · " + k.status + (k.expiresAt ? " · expires " + day(k.expiresAt) : ""));
        var actions = el("div", "item-actions");
        if (k.status === "active" || k.status === "overlapping") {
          actions.appendChild(btn("Rotate", "btn btn-outline btn-small", null, function (b) {
            post("/api/admin/keys/" + k.id + "/rotate", { overlapHours: 24 }).then(function (r) {
              b.disabled = false;
              if (!r.res.ok) return fail(r);
              say("Rotated key for " + k.app + ". Copy the new secret.");
              if (r.data.secret) showKeySecret(r.data.secret);
              openSheet("key-sheet");
              loadKeys();
              loadKeyAudit();
            });
          }));
          actions.appendChild(btn("Revoke", "btn btn-outline btn-small", null, function (b) {
            askConfirm({
              title: "Revoke key",
              body: "Revoke this key for " + k.app + "?",
              confirmLabel: "Revoke",
              danger: true,
              onCancel: function () { b.disabled = false; },
              onConfirm: function () {
                post("/api/admin/keys/" + k.id + "/revoke").then(function (r) {
                  b.disabled = false;
                  if (!r.res.ok) return fail(r);
                  say("Key revoked.");
                  loadKeys();
                  loadKeyAudit();
                });
              }
            });
          }));
        }
        row.appendChild(title);
        row.appendChild(meta);
        row.appendChild(actions);
        root.appendChild(row);
      });
    }, function () { say("Could not load API keys."); });
  }
  function loadKeyAudit() {
    var path = "/api/admin/keys/audit" + (keyAppFilter !== "all" ? "?app=" + encodeURIComponent(keyAppFilter) : "");
    get(path).then(function (d) {
      var root = $("key-audit-rows");
      if (!root) return;
      var rows = d.audit || [];
      if (!rows.length) { emptyState(root, "No key audit yet", ""); return; }
      root.textContent = "";
      rows.slice(0, 20).forEach(function (a) {
        root.appendChild(logRow(a.action, (a.actor || "") + (a.app ? " · " + a.app : ""), null, a.createdAt));
      });
    }, function () {});
  }
  function renderKeyFilters(apps) {
    var filters = $("key-app-filters");
    if (!filters) return;
    filters.textContent = "";
    ["all"].concat(apps).forEach(function (id) {
      var b = el("button", "chip" + (id === keyAppFilter ? " is-on" : ""));
      b.type = "button";
      b.textContent = id === "all" ? "All" : id;
      b.setAttribute("aria-pressed", id === keyAppFilter ? "true" : "false");
      b.addEventListener("click", function () {
        keyAppFilter = id;
        renderKeyFilters(apps);
        loadKeys();
        loadKeyAudit();
      });
      filters.appendChild(b);
    });
  }
  function setupKeyUi() {
    get("/api/admin/keys/apps").then(function (d) {
      var apps = d.apps || [];
      var sel = $("key-app");
      if (sel && !sel.options.length) {
        apps.forEach(function (id) {
          var o = document.createElement("option");
          o.value = id; o.textContent = id;
          sel.appendChild(o);
        });
      }
      renderKeyFilters(apps);
    }, function () {});
    var openBtn = $("open-key-create");
    if (openBtn && !openBtn.getAttribute("data-bound")) {
      openBtn.setAttribute("data-bound", "1");
      openBtn.addEventListener("click", function () {
        var box = $("key-secret-box");
        if (box) box.hidden = true;
        openSheet("key-sheet");
      });
    }
    var form = $("key-form");
    if (form && !form.getAttribute("data-bound")) {
      form.setAttribute("data-bound", "1");
      form.addEventListener("submit", function (ev) {
        ev.preventDefault();
        var app = ($("key-app") || {}).value;
        var label = (form.keyLabel && form.keyLabel.value || "").trim();
        post("/api/admin/keys", { app: app, label: label || "analytics" }).then(function (r) {
          if (!r.res.ok) return fail(r);
          say("Key created for " + app + ".");
          if (r.data.secret) showKeySecret(r.data.secret);
          loadKeys();
          loadKeyAudit();
        });
      });
    }
    var copyBtn = $("copy-key-secret");
    if (copyBtn && !copyBtn.getAttribute("data-bound")) {
      copyBtn.setAttribute("data-bound", "1");
      copyBtn.addEventListener("click", function () {
        var val = $("key-secret-value");
        if (!val || !val.textContent) return;
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(val.textContent).then(function () { say("Secret copied."); }, function () { say("Could not copy - select it manually."); });
        } else say("Could not copy - select it manually.");
      });
    }
  }

  bootAdmin(function () { if (can.apiKeysManage !== false) { setupKeyUi(); loadKeys(); loadKeyAudit(); } });
`;
