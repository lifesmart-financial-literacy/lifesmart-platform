import { t } from "./i18n";
import { $, $$, h, on } from "./dom";

/** Keyboard shortcuts. The single-key ones can be turned off: they clash with speech control. */
const KEY = "ls-shortcuts";
export const typing = (el: Element | null) =>
  Boolean(el?.closest("input, select, textarea, [contenteditable]"));

export function lettersOn(): boolean {
  try {
    return localStorage.getItem(KEY) !== "off";
  } catch {
    return true;
  }
}

const apple = /Mac|iPhone|iPad/.test(navigator.platform);
const command = apple ? "⌘" : "Ctrl";

/** The first thing to open in each row of the lists on this page. */
const rows = () =>
  $$("main .rows > li, main tbody > tr").flatMap((row) => {
    const target = row.querySelector<HTMLElement>("a[href], summary, button:not([disabled])");
    return target && target.offsetParent && !target.closest("dialog") ? [target] : [];
  });

function step(by: 1 | -1) {
  const all = rows();
  if (!all.length) return;
  const row = document.activeElement?.closest("li, tr");
  const at = all.findIndex((el) => el.closest("li, tr") === row);
  const next = all[at < 0 ? (by > 0 ? 0 : all.length - 1) : at + by];
  next?.focus();
  next?.scrollIntoView({ block: "nearest" });
}

/** The form Ctrl+S means: the one in use, the one with edits, or the only one there is. */
function formToSave(): HTMLFormElement | null {
  const here = document.activeElement?.closest<HTMLFormElement>("form[data-action]");
  if (here) return here;
  const within = $("dialog[open]") ?? $("main");
  if (!within) return null;
  const edited = $$<HTMLFormElement>("form[data-dirty]", within);
  if (edited.length === 1) return edited[0]!;
  const all = $$<HTMLFormElement>("form[data-action]", within).filter((f) => f.offsetParent);
  return all.length === 1 ? all[0]! : null;
}

function help() {
  if ($("dialog[open]")) return;
  const line = (keys: string[], what: string) =>
    h(
      "li",
      { class: "row" },
      h("span", { class: "row-main" }, what),
      h("span", { class: "row-end" }, ...keys.map((k) => h("kbd", {}, k))),
    );
  const letters = h("input", { type: "checkbox", id: "single-keys" });
  letters.checked = lettersOn();
  letters.addEventListener("change", () => {
    try {
      localStorage.setItem(KEY, letters.checked ? "on" : "off");
    } catch {
      // Private mode: it lasts until the page closes.
    }
  });
  const el = h(
    "dialog",
    { class: "dialog", "aria-labelledby": "keys-title" },
    h("div", { class: "dialog-head" }, h("h2", { id: "keys-title" }, t("Keyboard shortcuts"))),
    h(
      "div",
      { class: "dialog-body" },
      h(
        "ul",
        { class: "rows" },
        line([command, "K"], t("Search pages, people and organisations")),
        line([command, "S"], t("Save the form you are in")),
        line(["Esc"], t("Close a window")),
        line(["/"], t("Search this list")),
        line(["J"], t("Next row")),
        line(["K"], t("Previous row")),
        line(["?"], t("Show this list")),
      ),
      h("label", { class: "check" }, letters, h("span", {}, t("Use the single-key shortcuts"))),
      h(
        "div",
        { class: "form-actions" },
        h(
          "button",
          { class: "btn btn-primary", type: "button", "data-close": true },
          h("span", { class: "btn-label" }, t("Done")),
        ),
      ),
    ),
  );
  el.addEventListener("close", () => el.remove());
  document.body.append(el);
  el.showModal();
}

export function bindShortcuts() {
  on("click", "[data-shortcuts]", help);
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && !event.altKey && event.key.toLowerCase() === "s") {
      const form = formToSave();
      if (!form) return;
      event.preventDefault();
      form.requestSubmit();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey || event.defaultPrevented) return;
    if (!lettersOn() || typing(event.target as Element) || $("dialog[open]")) return;
    if (event.key === "?") {
      event.preventDefault();
      help();
    } else if (event.key === "j" || event.key === "k") {
      event.preventDefault();
      step(event.key === "j" ? 1 : -1);
    }
  });
}
