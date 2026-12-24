import { Script } from "node:vm";
import { describe, expect, it } from "vitest";
import { ADMIN_JS } from "../src/admin-client";
import { ACCOUNT_JS, ANALYTICS_BOOT_JS } from "../src/client";
import { page } from "../src/pages";

// The browser scripts are plain strings (String.raw templates) with no build step, so a
// typo only shows up in the browser. A syntax error there stops every form on the page,
// and the sign-in form then falls back to a native GET that puts the password in the URL.
describe("browser scripts served by accounts", () => {
  it.each([
    ["accounts.js", ACCOUNT_JS],
    ["admin.js", ADMIN_JS],
  ])("%s parses as a classic script", (_name, source) => {
    expect(() => new Script(source)).not.toThrow();
  });

  it("live-searches users, filters on the server and infinite-scrolls", () => {
    const html = page("admin", { redirect: "/", google: false });
    expect(html).toContain('id="f-q-clear"');
    expect(html).toContain('id="users-sentinel"');
    expect(html).toContain('id="users-top"');
    expect(html).toContain('id="f-role"');
    expect(html).toContain('id="f-org"');
    expect(html).toContain('id="f-unconfirmed"');
    expect(html).toContain('id="users-bulk"');
    expect(html).toContain('value="last-active"');
    expect(html).toContain('id="user-actions-sheet"');
    expect(ADMIN_JS).toContain("setTimeout(function () { loadUsers(false); }, 250)");
    expect(ADMIN_JS).toContain("IntersectionObserver");
    expect(ADMIN_JS).toContain('params.push("status=" + encodeURIComponent(userFilter))');
    expect(ADMIN_JS).toContain("unconfirmed=1");
    expect(ADMIN_JS).toContain("bindUserGestures");
    expect(ADMIN_JS).toContain("userSelectMode");
    expect(ADMIN_JS).toContain("shown + \" of \" + total");
    expect(ADMIN_JS).not.toContain("renderOverrides(); renderAudit(); renderEmails");
  });

  it("pages audit and email logs with filters, day groups and a detail sheet", () => {
    const html = page("admin", { redirect: "/", google: false });
    expect(html).toContain('id="audit-filter-sheet"');
    expect(html).toContain('id="email-filter-sheet"');
    expect(html).toContain('id="log-detail-sheet"');
    expect(html).toContain('id="audit-open-filters"');
    expect(html).toContain('id="email-open-filters"');
    expect(html).toContain('data-filter="complained"');
    expect(html).toContain('id="audit-export"');
    expect(ADMIN_JS).toContain("function loadAudit(append)");
    expect(ADMIN_JS).toContain("function loadEmails(append)");
    expect(ADMIN_JS).toContain("openLogDetail");
    expect(ADMIN_JS).toContain("showPersonAudit");
    expect(ADMIN_JS).toContain("/api/admin/audit/export");
    expect(ADMIN_JS).toContain("appendDayGroups");
    expect(ADMIN_JS).toContain("limit: 50");
  });

  it("opens a role in a sheet instead of an inline form", () => {
    const html = page("admin", { redirect: "/", google: false });
    expect(html).toContain('id="role-sheet"');
    expect(html).toContain('id="open-role-create"');
    expect(html).not.toContain('id="role-form"');
    expect(ADMIN_JS).toContain("function openRole");
    expect(ADMIN_JS).toContain('openSheet("role-sheet")');
  });

  it("saves a photo address only after that field changes", () => {
    expect(ACCOUNT_JS).toContain("imageAtLoad");
    expect(ACCOUNT_JS).toContain("if (imageNow !== imageAtLoad) payload.image = imageNow || null");
  });

  it("resizes photos, previews theme, and guards unsaved profile edits", () => {
    expect(ACCOUNT_JS).toContain("cropAndCompress");
    expect(ACCOUNT_JS).toContain("canvas.width = size");
    expect(ACCOUNT_JS).toContain("var size = 512");
    expect(ACCOUNT_JS).toContain("beforeunload");
    expect(ACCOUNT_JS).toContain("Unsaved changes");
    expect(ACCOUNT_JS).toContain("profile-save-bar");
    expect(ACCOUNT_JS).toContain("profile-discard");
    expect(ACCOUNT_JS).toContain("showToast(\"profile-toast\", \"Saved\")");
    expect(ACCOUNT_JS).toContain("notifyEmailProduct");
    expect(ACCOUNT_JS).toContain("tz-device");
    expect(ACCOUNT_JS).toContain("/api/profile/avatar");
    expect(ACCOUNT_JS).toContain("previewAvatar");
  });

  it("loads one merged app grid instead of two overlapping lists", () => {
    expect(ACCOUNT_JS).toContain('$("apps-grid")');
    expect(ACCOUNT_JS).toContain('getJson("/api/me/apps")');
    expect(ACCOUNT_JS).not.toContain('var ul = $("apps")');
    expect(ACCOUNT_JS).not.toContain('id="apps-directory"');
  });

  it("shares one sheet module between account and admin scripts", () => {
    expect(ACCOUNT_JS).toContain("function bindSheets()");
    expect(ADMIN_JS).toContain("function bindSheets()");
    expect(ADMIN_JS).toContain('openSheet("role-sheet")');
  });

  it("validates auth fields on blur, blocks double submit, and keeps the keyboard off the button", () => {
    expect(ACCOUNT_JS).toContain("bindLiveValidation");
    expect(ACCOUNT_JS).toContain('scrollIntoView({ block: "center" })');
    expect(ACCOUNT_JS).toContain("visualViewport");
    expect(ACCOUNT_JS).toContain('setProperty("--kb"');
    expect(ACCOUNT_JS).toContain("data-submitting");
    expect(ACCOUNT_JS).toContain("Please wait…");
    expect(ACCOUNT_JS).toContain("startResendCountdown");
    expect(ACCOUNT_JS).toContain("You can send again in ");
    expect(ACCOUNT_JS).toContain('window.location.assign("/sign-in?redirect="');
  });

  it("does not call the browser alert, confirm, or prompt", () => {
    for (const source of [ACCOUNT_JS, ADMIN_JS, ANALYTICS_BOOT_JS]) {
      expect(source).not.toMatch(/\bwindow\.(alert|confirm|prompt)\s*\(/);
      expect(source).not.toMatch(/(?<![\w$.])(alert|confirm|prompt)\s*\(/);
    }
  });

  it("analytics-boot.js parses as a module", async () => {
    const { SourceTextModule } = (await import("node:vm")) as unknown as {
      SourceTextModule?: new (src: string) => unknown;
    };
    if (SourceTextModule) {
      expect(() => new SourceTextModule(ANALYTICS_BOOT_JS)).not.toThrow();
    } else {
      // Module syntax only adds import/export; a classic parse still catches typos.
      const body = ANALYTICS_BOOT_JS.replace(/^\s*import[^;]+;/gm, "").replace(
        /^\s*export\s+/gm,
        "",
      );
      expect(() => new Script(body)).not.toThrow();
    }
  });
});
