export const ADMIN_ROLES_BODY = String.raw`
  function roleInitials(name) {
    var parts = String(name || "").trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0].charAt(0) + parts[1].charAt(0)).toUpperCase();
    return String(name || "?").slice(0, 2).toUpperCase();
  }
  function roleCountLabel(r) {
    if (r.id === "admin" || r.id === "owner") return "Every permission";
    var n = (r.permissions || []).length;
    return n === 1 ? "1 permission" : n + " permissions";
  }
  function renderRoleCards() {
    var root = $("role-cards");
    if (!root) return;
    root.textContent = "";
    if (!allRoles.length) { root.appendChild(el("p", "muted", "No roles yet.")); return; }
    allRoles.forEach(function (r) {
      var card = el("button", "role-card");
      card.type = "button";
      
      card.setAttribute("aria-label", (can.rolesManage ? "Edit " : "View ") + r.name);
      var mark = el("span", "role-mark", roleInitials(r.name));
      mark.setAttribute("aria-hidden", "true");
      var main = el("span", "role-main");
      main.appendChild(el("span", "role-name", r.name));
      if (r.description) main.appendChild(el("span", "role-desc", r.description));
      var meta = el("span", "role-meta");
      meta.appendChild(badge(r.isSystem ? "Default" : "Custom", r.isSystem ? "owner" : "sent"));
      meta.appendChild(el("span", "role-count", roleCountLabel(r)));
      main.appendChild(meta);
      var chev = el("span", "role-chevron");
      chev.setAttribute("aria-hidden", "true");
      card.appendChild(mark);
      card.appendChild(main);
      card.appendChild(chev);
      card.addEventListener("click", function () { window.location.assign("/admin/roles/" + encodeURIComponent(r.id)); });
      root.appendChild(card);
    });
  }
  function openRole(r) {
    var title = $("role-sheet-title");
    var body = $("role-sheet-body");
    if (!title || !body) return;
    var creating = !r;
    var locked = !creating && (r.id === "admin" || r.id === "owner");
    var readOnly = !can.rolesManage;
    title.textContent = creating ? "New role" : r.name;
    body.textContent = "";
    if (locked) body.appendChild(el("p", "hint", "This default role always has every permission. You can still change its name and description."));
    var nameIn = document.createElement("input");
    nameIn.type = "text"; nameIn.maxLength = 60; nameIn.id = "role-edit-name"; nameIn.autocomplete = "off";
    nameIn.value = creating ? "" : r.name;
    if (readOnly) nameIn.readOnly = true;
    var nameLab = el("label", "", "Name"); nameLab.setAttribute("for", "role-edit-name");
    var nameField = el("div", "field"); nameField.appendChild(nameLab); nameField.appendChild(nameIn);
    var descIn = document.createElement("textarea");
    descIn.maxLength = 240; descIn.rows = 3; descIn.id = "role-edit-desc";
    descIn.value = creating ? "" : (r.description || "");
    if (readOnly) descIn.readOnly = true;
    var descLab = el("label", "", "Description"); descLab.setAttribute("for", "role-edit-desc");
    var descField = el("div", "field"); descField.appendChild(descLab); descField.appendChild(descIn);
    body.appendChild(nameField);
    body.appendChild(descField);
    var perms = document.createElement("div");
    permissionChecks(perms, creating ? [] : (r.permissions || []), readOnly || locked, true);
    body.appendChild(perms);
    if (!readOnly) {
      var actions = el("div", "sheet-actions confirm-actions");
      var save = el("button", "btn btn-primary");
      save.type = "button";
      save.textContent = creating ? "Create role" : "Save role";
      save.addEventListener("click", function () {
        var name = nameIn.value.trim();
        if (!name) { say("Enter a role name."); nameIn.focus(); return; }
        var keys = [];
        Array.prototype.forEach.call(perms.querySelectorAll("input:checked"), function (box) { keys.push(box.value); });
        save.disabled = true;
        var req = creating
          ? post("/api/admin/roles", { name: name, description: descIn.value.trim(), permissions: keys })
          : post("/api/admin/roles/" + r.id, { name: name, description: descIn.value.trim(), permissions: locked ? undefined : keys });
        req.then(function (res) {
          save.disabled = false;
          if (!res.res.ok) return fail(res);
          say((creating ? "Created " : "Saved ") + res.data.role.name + ".");
          closeSheets({ force: true });
          loadRoleData();
        });
      });
      actions.appendChild(save);
      if (!creating && !r.isSystem) {
        actions.appendChild(btn("Delete", "btn btn-outline", "Delete " + r.name, function (b) {
          askConfirm({
            title: "Delete role",
            body: "Delete the role " + r.name + "? People keep their other roles.",
            confirmLabel: "Delete",
            danger: true,
            onCancel: function () { b.disabled = false; openRole(r); },
            onConfirm: function () {
              post("/api/admin/roles/" + r.id + "/delete").then(function (res) {
                b.disabled = false;
                if (res.res.ok) { say("Deleted " + r.name + "."); loadRoleData();  }
                else { fail(res); openRole(r); }
              });
            }
          });
        }));
      }
      body.appendChild(actions);
    }
    var roleSnap = lsFieldSnapshot(body);
    setSheetDirtyCheck("role-sheet", function () { return lsFieldSnapshot(body) !== roleSnap; });
    openSheet("role-sheet");
  }
  if ($("open-role-create")) $("open-role-create").addEventListener("click", function () { openRole(null); });

  function loadRoleData() {
    return Promise.all([get("/api/admin/roles"), get("/api/admin/catalogue")]).then(function (r) {
      allRoles = r[0].roles || [];
      catalogue = r[1].groups || [];
      renderRoleCards();
    }, function () {});
  }
  bootAdmin(function () { if (can.rolesManage !== false) loadRoleData(); });
`;
