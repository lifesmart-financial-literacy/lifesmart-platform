// Shared bottom-sheet and confirm-dialog runtime for the accounts and admin
// browser scripts. Inlined as classic ES2017 (no backticks, no "${") because
// those pages have no client bundler.

export const FOCUSABLE_SELECTOR =
  'a[href],button:not([disabled]),input:not([disabled]):not([type="hidden"]),select:not([disabled]),textarea:not([disabled]),[tabindex]:not([tabindex="-1"])';

export function confirmButtonClass(danger?: boolean): string {
  return danger ? "btn btn-danger" : "btn btn-primary";
}

export function swipeShouldDismiss(deltaY: number, sheetHeight: number): boolean {
  if (!(deltaY > 0)) return false;
  if (deltaY >= 80) return true;
  return sheetHeight > 0 && deltaY >= sheetHeight * 0.22;
}

type SnapshotField = {
  type?: string;
  name?: string;
  id?: string;
  checked?: boolean;
  value?: string;
};

export function fieldSnapshot(root: {
  querySelectorAll: (selector: string) => ArrayLike<SnapshotField>;
}): string {
  const nodes = root.querySelectorAll("input,select,textarea");
  const parts: string[] = [];
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    if (!el) continue;
    const key = el.name || el.id || String(i);
    if (el.type === "checkbox" || el.type === "radio") {
      parts.push(key + ":" + (el.checked ? "1" : "0") + ":" + (el.value || ""));
    } else {
      parts.push(key + ":" + (el.value || ""));
    }
  }
  return parts.join("|");
}

/** Classic JS inlined into ACCOUNT_JS and ADMIN_JS. */
export function sheetRuntimeJs(): string {
  return `
  var LS_FOCUSABLE = ${JSON.stringify(FOCUSABLE_SELECTOR)};
  var lsSheetStack = [];
  var lsSheetOpener = null;
  var lsScrollY = 0;
  var lsConfirm = null;
  var lsDirty = {};
  var lsKbBound = false;
  var lsPointer = null;
  function lsEl(id) { return document.getElementById(id); }
  function lsConfirmId() {
    if (lsEl("confirm-sheet")) return "confirm-sheet";
    if (lsEl("account-confirm")) return "account-confirm";
    return "";
  }
  function lsConfirmTitle() { return lsEl("confirm-title") || lsEl("account-confirm-title"); }
  function lsConfirmBody() { return lsEl("confirm-body") || lsEl("account-confirm-body"); }
  function lsConfirmSubmit() { return lsEl("confirm-submit") || lsEl("account-confirm-submit"); }
  function lsPrefersReduce() {
    return window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  }
  function lsIsPhoneSheet() {
    return !(window.matchMedia && window.matchMedia("(min-width: 720px)").matches);
  }
  function lsVisible(el) {
    return !!(el && !el.hidden && el.getAttribute("aria-hidden") !== "true");
  }
  function lsTopSheet() {
    for (var i = lsSheetStack.length - 1; i >= 0; i--) {
      var node = lsEl(lsSheetStack[i]);
      if (lsVisible(node)) return node;
    }
    return document.querySelector(".sheet:not([hidden])");
  }
  function lsFocusables(root) {
    return Array.prototype.filter.call(root.querySelectorAll(LS_FOCUSABLE), function (n) {
      if (n.disabled) return false;
      if (n.hidden || n.getAttribute("aria-hidden") === "true") return false;
      return n.offsetParent !== null || n === document.activeElement || n.getClientRects().length > 0;
    });
  }
  function lsSetInert(on) {
    var sheet = lsTopSheet();
    var node = sheet;
    var seen = [];
    while (node && node !== document.body) {
      var parent = node.parentNode;
      if (!parent || !parent.children) break;
      Array.prototype.forEach.call(parent.children, function (sib) {
        if (sib === node) return;
        if (sib.classList && sib.classList.contains("backdrop")) return;
        if (sib.classList && sib.classList.contains("sheet") && lsVisible(sib)) return;
        if (seen.indexOf(sib) !== -1) return;
        seen.push(sib);
        if (on) {
          sib.setAttribute("inert", "");
          sib.setAttribute("aria-hidden", "true");
        } else {
          sib.removeAttribute("inert");
          if (sib.getAttribute("aria-hidden") === "true") sib.removeAttribute("aria-hidden");
        }
      });
      node = parent;
    }
    if (!on) {
      Array.prototype.forEach.call(document.querySelectorAll("[inert]"), function (el) {
        el.removeAttribute("inert");
        if (el.getAttribute("aria-hidden") === "true") el.removeAttribute("aria-hidden");
      });
    }
  }
  function lsLockScroll() {
    if (document.documentElement.classList.contains("sheet-open")) return;
    lsScrollY = window.scrollY || window.pageYOffset || 0;
    document.documentElement.classList.add("sheet-open");
    document.body.classList.add("sheet-open");
    document.body.style.position = "fixed";
    document.body.style.top = "-" + lsScrollY + "px";
    document.body.style.left = "0";
    document.body.style.right = "0";
    document.body.style.width = "100%";
  }
  function lsUnlockScroll() {
    document.documentElement.classList.remove("sheet-open");
    document.body.classList.remove("sheet-open");
    document.body.style.position = "";
    document.body.style.top = "";
    document.body.style.left = "";
    document.body.style.right = "";
    document.body.style.width = "";
    if (window.scrollTo) window.scrollTo(0, lsScrollY);
  }
  function lsSetBackdrops(show) {
    Array.prototype.forEach.call(document.querySelectorAll(".backdrop"), function (b) {
      b.hidden = !show;
    });
  }
  function lsSyncKeyboard() {
    var vv = window.visualViewport;
    var kb = 0;
    if (vv) kb = Math.max(0, window.innerHeight - vv.height - vv.offsetTop);
    document.documentElement.style.setProperty("--kb", kb + "px");
  }
  function lsBindKeyboard() {
    if (lsKbBound) return;
    lsKbBound = true;
    var vv = window.visualViewport;
    if (!vv) return;
    vv.addEventListener("resize", lsSyncKeyboard);
    vv.addEventListener("scroll", lsSyncKeyboard);
    lsSyncKeyboard();
  }
  function lsRestoreOpener() {
    var el = lsSheetOpener;
    lsSheetOpener = null;
    if (el && typeof el.focus === "function") {
      try { el.focus(); } catch (err) {}
    }
  }
  function lsFieldSnapshot(root) {
    if (!root) return "";
    var parts = [];
    Array.prototype.forEach.call(root.querySelectorAll("input,select,textarea"), function (el) {
      var key = el.name || el.id || "";
      if (el.type === "checkbox" || el.type === "radio") parts.push(key + ":" + (el.checked ? "1" : "0") + ":" + (el.value || ""));
      else parts.push(key + ":" + (el.value || ""));
    });
    return parts.join("|");
  }
  function lsFinishCloseAll(opts) {
    opts = opts || {};
    var pending = lsConfirm;
    lsConfirm = null;
    lsSheetStack = [];
    Array.prototype.forEach.call(document.querySelectorAll(".sheet"), function (s) {
      s.hidden = true;
      s.classList.remove("is-dragging");
      s.style.transform = "";
    });
    lsSetBackdrops(false);
    lsSetInert(false);
    lsUnlockScroll();
    document.documentElement.style.setProperty("--kb", "0px");
    if (!opts.skipCancel && pending && pending.onCancel) pending.onCancel();
    lsRestoreOpener();
  }
  function setSheetDirtyCheck(id, fn) {
    if (fn) lsDirty[id] = fn;
    else delete lsDirty[id];
  }
  function closeSheets(opts) {
    opts = opts || {};
    if (opts.keepConfirm) {
      var keep = lsConfirmId();
      lsSheetStack = keep ? [keep] : [];
      Array.prototype.forEach.call(document.querySelectorAll(".sheet"), function (s) {
        if (s.id !== keep) s.hidden = true;
      });
      return;
    }
    if (opts.force) {
      lsFinishCloseAll(opts);
      return;
    }
    closeTop();
  }
  function closeTop() {
    var top = lsTopSheet();
    if (!top) {
      lsFinishCloseAll({ skipCancel: true });
      return;
    }
    var id = top.id;
    var confirmId = lsConfirmId();
    if (id !== confirmId && lsDirty[id] && lsDirty[id]()) {
      askConfirm({
        title: "Discard unsaved changes?",
        body: "You have unsaved changes in this panel. Close it anyway?",
        confirmLabel: "Discard",
        danger: true,
        onConfirm: function () { closeSheets({ force: true, skipCancel: true }); }
      });
      return;
    }
    var cancel = null;
    if (id === confirmId && lsConfirm) {
      cancel = lsConfirm.onCancel;
      lsConfirm = null;
    }
    top.hidden = true;
    top.classList.remove("is-dragging");
    top.style.transform = "";
    if (lsSheetStack[lsSheetStack.length - 1] === id) lsSheetStack.pop();
    else lsSheetStack = lsSheetStack.filter(function (x) { return x !== id; });
    var prevId = lsSheetStack[lsSheetStack.length - 1];
    var prev = prevId ? lsEl(prevId) : null;
    if (prev) {
      prev.hidden = false;
      lsSetInert(true);
      var next = lsFocusables(prev)[0] || prev;
      if (next && next.focus) next.focus();
    } else {
      lsFinishCloseAll({ skipCancel: true });
    }
    if (cancel) cancel();
  }
  function openSheet(id) {
    var sheet = lsEl(id);
    if (!sheet) return;
    var confirmId = lsConfirmId();
    var stacking = id === confirmId && lsSheetStack.length && lsSheetStack[lsSheetStack.length - 1] !== id;
    var alreadyLocked = document.documentElement.classList.contains("sheet-open");
    if (!stacking) {
      Array.prototype.forEach.call(document.querySelectorAll(".sheet"), function (s) {
        if (s !== sheet) {
          s.hidden = true;
          s.classList.remove("is-dragging");
          s.style.transform = "";
        }
      });
      lsSheetStack = [];
    } else {
      var under = lsTopSheet();
      if (under && under !== sheet) under.hidden = true;
    }
    if (!alreadyLocked) {
      lsSheetOpener = document.activeElement;
      lsLockScroll();
      lsBindKeyboard();
      lsSyncKeyboard();
    }
    if (lsSheetStack[lsSheetStack.length - 1] !== id) lsSheetStack.push(id);
    lsSetBackdrops(true);
    sheet.hidden = false;
    document.body.classList.add("sheet-open");
    document.documentElement.classList.add("sheet-open");
    lsSetInert(true);
    var focus = sheet.querySelector("input, select, textarea, button:not(.sheet-close)") || sheet.querySelector("button");
    if (focus && focus.focus) focus.focus();
  }
  function askConfirm(opts) {
    opts = opts || {};
    var title = lsConfirmTitle();
    var bodyEl = lsConfirmBody();
    var submit = lsConfirmSubmit();
    var reasonField = lsEl("confirm-reason-field");
    var reasonIn = lsEl("confirm-reason");
    if (!title || !bodyEl || !submit) {
      if (opts.onCancel) opts.onCancel();
      return;
    }
    title.textContent = opts.title || "Confirm";
    bodyEl.textContent = opts.body || "";
    if (reasonField && reasonIn) {
      reasonField.hidden = !opts.reason;
      reasonIn.value = "";
    }
    submit.textContent = opts.confirmLabel || "Confirm";
    submit.className = opts.danger ? "btn btn-danger" : "btn btn-primary";
    lsConfirm = opts;
    var id = lsConfirmId();
    if (id) openSheet(id);
  }
  function lsOnKeydown(e) {
    var top = lsTopSheet();
    if (!top) return;
    if (e.key === "Escape") {
      e.preventDefault();
      closeTop();
      return;
    }
    if (e.key !== "Tab") return;
    var nodes = lsFocusables(top);
    if (!nodes.length) { e.preventDefault(); return; }
    var first = nodes[0], last = nodes[nodes.length - 1];
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    } else if (!top.contains(document.activeElement)) {
      e.preventDefault();
      first.focus();
    }
  }
  function lsEndPointer(finish) {
    if (!lsPointer) return;
    var sheet = lsPointer.sheet;
    var dy = lsPointer.dy || 0;
    lsPointer = null;
    sheet.classList.remove("is-dragging");
    if (finish && swipeShouldDismissInline(dy, sheet.getBoundingClientRect().height)) {
      sheet.style.transform = "";
      closeTop();
      return;
    }
    sheet.style.transform = "";
  }
  function swipeShouldDismissInline(deltaY, height) {
    if (!(deltaY > 0)) return false;
    if (deltaY >= 80) return true;
    return height > 0 && deltaY >= height * 0.22;
  }
  function lsOnPointerDown(e) {
    if (!lsIsPhoneSheet() || lsPrefersReduce()) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    var handle = e.target && e.target.closest ? e.target.closest(".sheet-handle") : null;
    if (!handle) return;
    var sheet = handle.closest(".sheet");
    if (!sheet || sheet !== lsTopSheet()) return;
    lsPointer = { sheet: sheet, y: e.clientY, dy: 0 };
    sheet.classList.add("is-dragging");
    if (sheet.setPointerCapture && e.pointerId != null) {
      try { sheet.setPointerCapture(e.pointerId); } catch (err) {}
    }
  }
  function lsOnPointerMove(e) {
    if (!lsPointer) return;
    var dy = Math.max(0, e.clientY - lsPointer.y);
    lsPointer.dy = dy;
    lsPointer.sheet.style.transform = "translateY(" + dy + "px)";
  }
  function lsOnPointerUp() { lsEndPointer(true); }
  function lsOnPointerCancel() { lsEndPointer(false); }
  function bindSheets() {
    document.addEventListener("keydown", lsOnKeydown, true);
    document.addEventListener("pointerdown", lsOnPointerDown);
    document.addEventListener("pointermove", lsOnPointerMove);
    document.addEventListener("pointerup", lsOnPointerUp);
    document.addEventListener("pointercancel", lsOnPointerCancel);
    Array.prototype.forEach.call(document.querySelectorAll(".backdrop"), function (b) {
      b.addEventListener("click", function () { closeTop(); });
    });
    document.addEventListener("click", function (e) {
      var closeBtn = e.target && e.target.closest ? e.target.closest("[data-close-sheet]") : null;
      if (!closeBtn) return;
      closeTop();
    });
    function onConfirmSubmit(e) {
      e.preventDefault();
      var opts = lsConfirm;
      lsConfirm = null;
      var reason = lsEl("confirm-reason") ? lsEl("confirm-reason").value.trim() : "";
      closeSheets({ force: true, skipCancel: true });
      if (opts && opts.onConfirm) opts.onConfirm(reason);
    }
    var forms = [lsEl("confirm-form"), lsEl("account-confirm-form")];
    forms.forEach(function (form) {
      if (form) form.addEventListener("submit", onConfirmSubmit);
    });
    lsBindKeyboard();
  }
  bindSheets();
`;
}
