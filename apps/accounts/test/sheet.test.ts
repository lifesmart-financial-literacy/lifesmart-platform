import { Script } from "node:vm";
import { describe, expect, it } from "vitest";
import { ADMIN_JS } from "../src/admin-client";
import { ACCOUNT_JS } from "../src/client";
import { CSS } from "../src/ui-css";
import { page } from "../src/old-pages";
import {
  FOCUSABLE_SELECTOR,
  confirmButtonClass,
  fieldSnapshot,
  sheetRuntimeJs,
  swipeShouldDismiss,
} from "../src/sheet";

describe("shared sheet and confirm dialog module (ENG-25)", () => {
  const runtime = sheetRuntimeJs();

  it("parses as classic script", () => {
    expect(() => new Script(runtime)).not.toThrow();
  });

  it("is inlined into both account and admin browser scripts", () => {
    expect(ACCOUNT_JS).toContain("function openSheet(id)");
    expect(ACCOUNT_JS).toContain("function askConfirm(opts)");
    expect(ACCOUNT_JS).toContain("function bindSheets()");
    expect(ADMIN_JS).toContain("function openSheet(id)");
    expect(ADMIN_JS).toContain("function askConfirm(opts)");
    expect(ADMIN_JS).toContain("function bindSheets()");
    expect(ACCOUNT_JS).toContain(runtime.trim());
    expect(ADMIN_JS).toContain(runtime.trim());
  });

  it("does not keep a second confirm implementation in either client", () => {
    expect(ACCOUNT_JS).not.toContain("function closeAccountConfirm");
    expect(ACCOUNT_JS).not.toContain("function askConfirm(title, body, label, go)");
    expect(ADMIN_JS).not.toContain('submit.className = opts.danger ? "btn btn-outline"');
    expect(ADMIN_JS).not.toContain("var confirmCallback = null");
  });

  it("traps focus, locks iOS scroll, and dismisses on swipe, backdrop, Escape and close", () => {
    expect(runtime).toContain("inert");
    expect(runtime).toContain("aria-hidden");
    expect(runtime).toContain('e.key === "Escape"');
    expect(runtime).toContain('e.key !== "Tab"');
    expect(runtime).toContain('body.style.position = "fixed"');
    expect(runtime).toContain("visualViewport");
    expect(runtime).toContain('translateY(" + dy + "px)"');
    expect(runtime).toContain(".sheet-handle");
    expect(runtime).toContain("[data-close-sheet]");
    expect(runtime).toContain(".backdrop");
    expect(FOCUSABLE_SELECTOR).toContain("a[href],button:not([disabled])");
    expect(runtime).toContain("LS_FOCUSABLE");
    expect(runtime).toContain("a[href],button:not([disabled])");
  });

  it("uses a filled danger button for destructive confirms", () => {
    expect(confirmButtonClass(true)).toBe("btn btn-danger");
    expect(confirmButtonClass(false)).toBe("btn btn-primary");
    expect(runtime).toContain('opts.danger ? "btn btn-danger" : "btn btn-primary"');
  });

  it("dismisses a sheet after a downward swipe past the threshold", () => {
    expect(swipeShouldDismiss(80, 400)).toBe(true);
    expect(swipeShouldDismiss(90, 200)).toBe(true);
    expect(swipeShouldDismiss(40, 400)).toBe(false);
    expect(swipeShouldDismiss(50, 200)).toBe(true);
    expect(swipeShouldDismiss(-10, 400)).toBe(false);
  });

  it("snapshots form fields so role and org sheets can warn on unsaved changes", () => {
    const fields = [
      { name: "name", type: "text", value: "Teacher" },
      { name: "perm", type: "checkbox", checked: true, value: "usersView" },
      { name: "perm", type: "checkbox", checked: false, value: "audit" },
    ];
    const root = {
      querySelectorAll: () => fields,
    };
    expect(fieldSnapshot(root)).toBe("name:Teacher|perm:1:usersView|perm:0:audit");
    expect(runtime).toContain("setSheetDirtyCheck");
    expect(runtime).toContain("Discard unsaved changes?");
    expect(ADMIN_JS).toContain('setSheetDirtyCheck("role-sheet"');
    expect(ADMIN_JS).toContain('setSheetDirtyCheck("org-sheet"');
  });

  it("keeps Cancel on the left of confirm actions", () => {
    const html = page("admin", { redirect: "/", google: false });
    const confirm = html.slice(
      html.indexOf('id="confirm-sheet"'),
      html.indexOf('id="confirm-submit"') + 80,
    );
    expect(confirm.indexOf("confirm-cancel")).toBeLessThan(confirm.indexOf("confirm-submit"));
    const account = page("security", { redirect: "/", google: false });
    const accountConfirm = account.slice(
      account.indexOf('id="account-confirm"'),
      account.indexOf("account-confirm-submit") + 40,
    );
    expect(accountConfirm.indexOf("account-confirm-cancel")).toBeLessThan(
      accountConfirm.indexOf("account-confirm-submit"),
    );
  });
});

describe("sheet CSS (ENG-25)", () => {
  it("locks background scroll and keeps actions above the keyboard", () => {
    expect(CSS).toContain("overscroll-behavior:contain");
    expect(CSS).toContain(
      "html.sheet-open,body.sheet-open{overflow:hidden;overscroll-behavior:none}",
    );
    expect(CSS).toContain("var(--kb,0px)");
    expect(CSS).toContain("touch-action:none");
  });

  it("fades sheets when reduced motion is requested instead of sliding", () => {
    expect(CSS).toContain(".backdrop,.sheet{animation:ls-fade-in 180ms linear both!important}");
    expect(CSS).toContain(
      "@keyframes ls-sheet-in{from{transform:translateY(28px)}to{transform:translateY(0)}}",
    );
  });
});
