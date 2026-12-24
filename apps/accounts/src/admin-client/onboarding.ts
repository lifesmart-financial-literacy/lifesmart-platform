export const ADMIN_ONBOARDING_BODY = String.raw`
  function parseResourceText(raw) {
    return String(raw || "").split(/\n+/).map(function (line) {
      line = line.trim();
      if (!line) return null;
      var parts = line.split("|");
      if (parts.length < 2) return null;
      var label = parts[0].trim();
      var url = parts.slice(1).join("|").trim();
      if (!label || !url) return null;
      return { label: label, url: url };
    }).filter(Boolean);
  }
  function resourceText(links) {
    return (links || []).map(function (l) { return l.label + " | " + l.url; }).join("\n");
  }
  function fillOnboarding(s) {
    if (!s) return;
    ["welcomeEmail","checklist","appsDirectory","adminNotification","inviteReminders","inviteExpiry"].forEach(function (k) {
      var el = $("ob-" + k);
      if (el) el.checked = !!s[k];
    });
    if ($("ob-inviteExpiryDays")) $("ob-inviteExpiryDays").value = String(s.inviteExpiryDays || 7);
    if ($("ob-resource-links")) $("ob-resource-links").value = resourceText(s.resourceLinks);
    if ($("ob-expiry-days-wrap")) $("ob-expiry-days-wrap").hidden = !s.inviteExpiry;
  }
  function setupOnboardingUi() {
    var form = $("onboarding-form");
    if (!form || form.getAttribute("data-bound")) return;
    form.setAttribute("data-bound", "1");
    var expiry = $("ob-inviteExpiry");
    if (expiry) expiry.addEventListener("change", function () {
      if ($("ob-expiry-days-wrap")) $("ob-expiry-days-wrap").hidden = !expiry.checked;
    });
    form.addEventListener("submit", function (ev) {
      ev.preventDefault();
      var status = $("ob-status");
      var body = {
        welcomeEmail: !!$("ob-welcomeEmail").checked,
        checklist: !!$("ob-checklist").checked,
        appsDirectory: !!$("ob-appsDirectory").checked,
        adminNotification: !!$("ob-adminNotification").checked,
        inviteReminders: !!$("ob-inviteReminders").checked,
        inviteExpiry: !!$("ob-inviteExpiry").checked,
        inviteExpiryDays: Number($("ob-inviteExpiryDays").value || 7),
        resourceLinks: parseResourceText($("ob-resource-links").value)
      };
      post("/api/admin/onboarding", body).then(function (r) {
        if (!r.res.ok) return fail(r);
        fillOnboarding(r.data.settings);
        say("Onboarding settings saved.");
        if (status) status.textContent = "Saved.";
      });
    });
    var testBtn = $("ob-test-welcome");
    if (testBtn) testBtn.addEventListener("click", function () {
      testBtn.disabled = true;
      post("/api/admin/onboarding/test-welcome").then(function (r) {
        testBtn.disabled = false;
        if (!r.res.ok) return fail(r);
        say("Test welcome email sent to " + (r.data.to || "you") + ".");
      }).catch(function () { testBtn.disabled = false; say("Could not send the test email."); });
    });
    get("/api/admin/onboarding").then(function (d) {
      fillOnboarding(d.settings || {});
    }, function () { say("Could not load onboarding settings."); });
  }

  bootAdmin(function () { if (can.onboardingManage !== false) setupOnboardingUi(); });
`;
