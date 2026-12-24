/** Signed-in pages. The server renders everything; this makes it quicker and kinder to use. */
import { bindAccount } from "./account";
import { bindActions } from "./actions";
import { bindDialogs } from "./dialogs";
import { $, $$, on } from "./dom";
import { bindForms } from "./forms";
import { bindPalette } from "./palette";
import { showPendingToast, toast } from "./toast";
import { bindTooltips } from "./tooltip";

bindForms();
bindDialogs();
bindActions();
bindPalette();
bindTooltips();
bindAccount();
showPendingToast();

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
  const count = $("[data-bulk-count]", bar);
  if (count) count.textContent = `${chosen.length} selected`;
  const ids = chosen.map((box) => box.dataset.select!);
  for (const button of $$("[data-bulk-key]", bar)) {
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
  toast("You are offline. Changes will not save until you reconnect.", { tone: "error" }),
);
window.addEventListener("online", () => toast("You are back online."));
