export const ADMIN_ORG_NEW_BODY = String.raw`
  var step = 1;
  function showStep() {
    document.querySelectorAll(".wizard-step").forEach(function (n) {
      n.hidden = Number(n.getAttribute("data-step")) !== step;
    });
    var label = $("org-wizard-step");
    var names = ["Organisation", "Who can join and tools", "First person"];
    if (label) label.textContent = "Step " + step + " of 3: " + names[step - 1];
    if ($("org-wizard-back")) $("org-wizard-back").hidden = step === 1;
    if ($("org-wizard-next")) $("org-wizard-next").hidden = step === 3;
    if ($("org-wizard-submit")) $("org-wizard-submit").hidden = step !== 3;
  }
  if ($("org-wizard-next")) $("org-wizard-next").addEventListener("click", function () {
    if (step === 1) {
      var name = ($("f-orgName") || {}).value;
      if (!name || !String(name).trim()) { say("Enter an organisation name."); return; }
    }
    step = Math.min(3, step + 1);
    showStep();
  });
  if ($("org-wizard-back")) $("org-wizard-back").addEventListener("click", function () {
    step = Math.max(1, step - 1);
    showStep();
  });
  function fillOrgParents(orgs) {
    var sel = $("org-parent");
    if (!sel) return;
    var current = sel.value;
    sel.textContent = "";
    var blank = el("option", "", "None"); blank.value = ""; sel.appendChild(blank);
    orgs.forEach(function (org) {
      var opt = el("option", "", org.name);
      opt.value = org.id;
      sel.appendChild(opt);
    });
    sel.value = current;
  }
  var orgCreate = $("org-create");
  if (orgCreate) orgCreate.addEventListener("submit", function (ev) {
    ev.preventDefault();
    var f = ev.target;
    var tools = [];
    f.querySelectorAll("input[name='orgTool']:checked").forEach(function (box) { tools.push(box.value); });
    var seats = f.orgSeats.value.trim();
    var ends = f.orgEnds.value;
    var entitlements = tools.map(function (toolId) {
      return { toolId: toolId, status: f.orgToolStatus.value, seats: seats === "" ? null : Number(seats), endsAt: ends ? ends : null };
    });
    var body = {
      name: f.orgName.value,
      kind: f.orgKind.value,
      parentId: f.orgParent.value || null,
      country: f.orgCountry.value,
      signupPolicy: f.orgPolicy.value,
      domains: f.orgDomains.value,
      entitlements: entitlements,
      firstUser: f.orgFirstEmail.value.trim() ? { email: f.orgFirstEmail.value, name: f.orgFirstName.value, role: f.orgFirstRole.value } : null
    };
    post("/api/admin/orgs", body).then(function (r) {
      if (!r.res.ok) return fail(r);
      say("Organisation created.");
      var id = r.data.organisation && r.data.organisation.id;
      if (id) window.location.assign("/admin/orgs/" + encodeURIComponent(id));
      else window.location.assign("/admin/orgs");
    });
  });
  bootAdmin(function () {
    get("/api/admin/orgs").then(function (d) { fillOrgParents(d.organisations || []); }, function () {});
    showStep();
    var orgForm = $("org-create");
    if (orgForm) {
      var orgSnap = lsFieldSnapshot(orgForm);
      setSheetDirtyCheck("org-sheet", function () { return lsFieldSnapshot(orgForm) !== orgSnap; });
    }
  });
`;
