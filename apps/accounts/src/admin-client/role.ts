export const ADMIN_ROLE_BODY = String.raw`
  function openRole(r) {
    var title = $("h-role") || $("role-sheet-title");
    var body = $("role-detail-body") || $("role-sheet-body");
    if (!title || !body) return;
    var creating = !r;
    var locked = !creating && (r.id === "admin" || r.id === "owner");
    var readOnly = !can.rolesManage;
    title.textContent = creating ? "New role" : r.name;
    if ($("desk-title") && r && r.name) $("desk-title").textContent = r.name;
    if ($("admin-title") && r && r.name) $("admin-title").textContent = r.name;
    body.textContent = "";
    body.removeAttribute("aria-busy");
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
          if (creating) window.location.assign("/admin/roles");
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
            onCancel: function () { b.disabled = false; },
            onConfirm: function () {
              post("/api/admin/roles/" + r.id + "/delete").then(function (res) {
                b.disabled = false;
                if (res.res.ok) { say("Deleted " + r.name + "."); window.location.assign("/admin/roles"); }
                else fail(res);
              });
            }
          });
        }));
      }
      body.appendChild(actions);
    }
  }
  function loadRolePage() {
    var root = document.querySelector("main");
    var id = root && root.getAttribute("data-entity-id");
    if (!id) return;
    get("/api/admin/roles/" + encodeURIComponent(id)).then(function (d) {
      openRole(d.role);
      var members = d.members || [];
      var body = $("role-detail-body");
      if (!body) return;
      body.appendChild(el("h3", "", "Who has this role"));
      var list = el("div", "card-list");
      if (!members.length) list.appendChild(el("p", "muted", "Nobody has this role yet."));
      members.forEach(function (m) {
        var card = compactRow("a", m.name || m.email, m.email);
        card.href = "/admin/users/" + encodeURIComponent(m.id);
        list.appendChild(card);
      });
      body.appendChild(list);
    }, function () { say("Could not load that role."); });
  }
  bootAdmin(function () {
    Promise.all([get("/api/admin/roles"), get("/api/admin/catalogue")]).then(function (r) {
      allRoles = r[0].roles || [];
      catalogue = r[1].groups || [];
      loadRolePage();
    });
  });
`;
