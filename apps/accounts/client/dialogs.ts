import { t } from "./i18n";
import { $, h, on } from "./dom";

let count = 0;

/** A dialog built here, removed again when it closes. Resolves with the value it closed with. */
export function modal(
  title: string,
  build: (close: (value?: string) => void) => (Node | string)[],
  text?: string,
): Promise<string> {
  return new Promise((resolve) => {
    const id = `modal-${++count}`;
    const opener = document.activeElement as HTMLElement | null;
    const el = h("dialog", { class: "dialog", "aria-labelledby": id });
    // Read out with the title, so nobody answers a question they only heard the name of.
    if (text) el.setAttribute("aria-describedby", `${id}-text`);
    const close = (value = "") => el.close(value);
    el.append(
      h("div", { class: "dialog-head" }, h("h2", { id }, title)),
      h(
        "div",
        { class: "dialog-body" },
        ...(text ? [h("p", { id: `${id}-text` }, text)] : []),
        ...build(close),
      ),
    );
    el.addEventListener("close", () => {
      el.remove();
      if (opener?.isConnected) opener.focus();
      resolve(el.returnValue);
    });
    closeOnBackdrop(el);
    document.body.append(el);
    el.showModal();
  });
}

export async function askConfirm(opts: {
  title: string;
  body: string;
  button: string;
  danger?: boolean;
}): Promise<boolean> {
  const buttons = (close: (value?: string) => void) => [
    h(
      "div",
      { class: "form-actions" },
      h(
        "button",
        {
          class: `btn ${opts.danger ? "btn-danger-solid" : "btn-primary"}`,
          type: "button",
          click: () => close("yes"),
        },
        opts.button,
      ),
      h(
        "button",
        { class: "btn", type: "button", autofocus: true, click: () => close() },
        // Two buttons that both say cancel would leave people guessing.
        opts.button.startsWith(t("Cancel")) ? t("Go back") : t("Cancel"),
      ),
    ),
  ];
  return (await modal(opts.title, buttons, opts.body)) === "yes";
}

function closeOnBackdrop(el: HTMLDialogElement) {
  el.addEventListener("mousedown", (event) => {
    if (event.target !== el) return;
    const box = el.getBoundingClientRect();
    const inside =
      event.clientX >= box.left &&
      event.clientX <= box.right &&
      event.clientY >= box.top &&
      event.clientY <= box.bottom;
    if (!inside) el.close();
  });
}

const prepared = new WeakSet<HTMLDialogElement>();
export function openDialog(id: string) {
  const el = document.getElementById(id);
  if (!(el instanceof HTMLDialogElement) || el.open) return;
  if (!prepared.has(el)) {
    prepared.add(el);
    closeOnBackdrop(el);
  }
  el.showModal();
  // The first thing to fill in, rather than the close button.
  $<HTMLElement>(
    ".dialog-body :is(input:not([type=hidden]), select, textarea, button):not([disabled])",
    el,
  )?.focus();
  el.dispatchEvent(new CustomEvent("ls:open", { bubbles: true }));
}

export function bindDialogs() {
  on("click", "[data-open]", (event, el) => {
    // A link here is the fallback for when scripts are off.
    event.preventDefault();
    el.closest("dialog")?.close();
    closeMenus();
    openDialog(el.dataset.open!);
  });
  on("click", "[data-close]", (_event, el) => el.closest("dialog")?.close());

  // Menus are <details>: close on Escape, on choosing, and on clicking elsewhere.
  document.addEventListener("click", (event) => {
    const inside = (event.target as Element).closest?.("[data-menu]");
    for (const menu of document.querySelectorAll<HTMLDetailsElement>("[data-menu][open]")) {
      if (menu !== inside || (event.target as Element).closest(".menu-item")) menu.open = false;
    }
  });
  document.addEventListener("keydown", (event) => {
    if (event.key !== "Escape") return;
    const menu = $<HTMLDetailsElement>("[data-menu][open]");
    if (!menu) return;
    menu.open = false;
    $("summary", menu)?.focus();
  });
}

export function closeMenus() {
  for (const menu of document.querySelectorAll<HTMLDetailsElement>("[data-menu][open]")) {
    menu.open = false;
  }
}
