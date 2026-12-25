import { t } from "./i18n";
import { h } from "./dom";

let region: HTMLElement | null = null;

/** Announced politely, except failures, which interrupt. Hovering or focusing keeps it open. */
export function toast(
  message: string,
  opts: { tone?: "ok" | "warn" | "error"; action?: { label: string; run: () => void } } = {},
) {
  if (!region?.isConnected) {
    region = h("div", { class: "toasts" });
    document.body.append(region);
  }
  // The same news twice, or a tower of it, helps nobody.
  const showing = [...document.querySelectorAll<HTMLElement>(".toast")];
  for (const old of showing) if (old.dataset.message === message) old.remove();
  if (showing.length > 2) showing[0]!.remove();
  const tone = opts.tone ?? "ok";
  const el = h("div", {
    class: `toast toast-${tone}`,
    role: tone === "ok" ? "status" : "alert",
    "data-message": message,
  });
  const close = () => el.remove();
  const parts: Node[] = [h("span", {}, message)];
  if (opts.action) {
    const { label, run } = opts.action;
    parts.push(
      h(
        "button",
        {
          type: "button",
          click: () => {
            close();
            run();
          },
        },
        label,
      ),
    );
  }
  parts.push(h("button", { type: "button", click: close }, t("Dismiss")));
  // A modal dialog makes the rest of the page inert, so the toast goes inside it.
  const modal = document.querySelector("dialog[open]");
  (modal ?? region).append(el);
  // Screen readers speak what changes inside a message they already know about. One that
  // arrives with its words in place is often missed.
  window.setTimeout(() => el.append(...parts), 50);
  if (modal) el.style.margin = "0 1.5rem 1.5rem";
  let timer = 0;
  const start = () => {
    timer = window.setTimeout(close, opts.action || tone !== "ok" ? 9000 : 5000);
  };
  const stop = () => window.clearTimeout(timer);
  el.addEventListener("pointerenter", stop);
  el.addEventListener("pointerleave", start);
  el.addEventListener("focusin", stop);
  el.addEventListener("focusout", start);
  start();
}

const LATER = "ls-toast";
/** Shows after the next page load, for actions that navigate. */
export function toastAfterNavigation(message: string) {
  try {
    sessionStorage.setItem(LATER, message);
  } catch {
    // Private mode: the page change itself is the feedback.
  }
}
export function showPendingToast() {
  try {
    const message = sessionStorage.getItem(LATER);
    if (!message) return;
    sessionStorage.removeItem(LATER);
    toast(message);
  } catch {
    // Nothing to show.
  }
}
