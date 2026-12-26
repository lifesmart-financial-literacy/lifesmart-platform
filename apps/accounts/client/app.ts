/** Signed-in pages. The server renders everything; this makes it quicker and kinder to use. */
import { t } from "./i18n";
import { bindAccount } from "./account";
import { bindActions } from "./actions";
import { bindAdmin } from "./admin";
import { bindDialogs } from "./dialogs";
import { $, $$, on } from "./dom";
import { bindForms } from "./forms";
import { bindMotion } from "./motion";
import { bindPalette } from "./palette";
import { bindShortcuts } from "./shortcuts";
import { showPendingToast, toast } from "./toast";
import { bindTooltips } from "./tooltip";

bindForms();
bindMotion();
bindDialogs();
bindActions();
bindPalette();
bindShortcuts();
bindTooltips();
bindAccount();
bindAdmin();
showPendingToast();

/** Scrolls the menu and any tabs, never the page, until the current one is in view. */
function showCurrent() {
  for (const link of $$('#rail nav [aria-current="page"], .tabs [aria-current="page"]')) {
    const box = link.closest("nav")!;
    const at = link.getBoundingClientRect();
    const view = box.getBoundingClientRect();
    // A little further than needed, so the next one shows too.
    if (at.bottom > view.bottom) box.scrollTop += at.bottom - view.bottom + at.height;
    if (at.right > view.right) box.scrollLeft += at.right - view.right + at.height;
  }
}
showCurrent();
document.addEventListener("ls:refresh", showCurrent);

/** Tick boxes in a table: "select all" and the bar that acts on the selection. */
function syncSelection() {
  const boxes = $$<HTMLInputElement>("[data-select]");
  const chosen = boxes.filter((box) => box.checked);
  const all = $<HTMLInputElement>("[data-select-all]");
  if (all) {
    all.checked = boxes.length > 0 && chosen.length === boxes.length;
    all.indeterminate = chosen.length > 0 && chosen.length < boxes.length;
  }
  const bar = $("[data-bulk-bar]");
  if (!bar) return;
  bar.hidden = chosen.length === 0;
  for (const count of $$("[data-bulk-count]")) count.textContent = t`${chosen.length} selected`;
  const ids = chosen.map((box) => box.dataset.select!);
  // Some of the actions are in dialogs, outside the bar.
  for (const button of $$("[data-bulk-key]")) {
    const base = JSON.parse(button.dataset.bulkBase ?? "{}") as Record<string, unknown>;
    button.dataset.payload = JSON.stringify({ ...base, [button.dataset.bulkKey!]: ids });
  }
}
on("change", "[data-select-all]", (_event, el) => {
  for (const box of $$<HTMLInputElement>("[data-select]")) {
    box.checked = (el as HTMLInputElement).checked;
  }
  syncSelection();
});
on("change", "[data-select]", syncSelection);
document.addEventListener("ls:refresh", syncSelection);

window.addEventListener("offline", () =>
  toast(t("You are offline. Changes will not save until you reconnect."), { tone: "warn" }),
);
window.addEventListener("online", () => toast(t("You are back online.")));
