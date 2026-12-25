import { h } from "./dom";

/** Hints for people who can see and point. The control already has an accessible name. */
export function bindTooltips() {
  let tip: HTMLElement | null = null;
  let timer = 0;
  const hide = () => {
    window.clearTimeout(timer);
    tip?.remove();
    tip = null;
  };
  const show = (el: HTMLElement) => {
    hide();
    tip = h("div", { class: "tooltip", "aria-hidden": "true" }, el.dataset.tooltip!);
    (el.closest("dialog") ?? document.body).append(tip);
    const box = el.getBoundingClientRect();
    const x = box.left + box.width / 2 - tip.offsetWidth / 2;
    const below = box.bottom + 8;
    tip.style.left = `${Math.min(Math.max(8, x), innerWidth - tip.offsetWidth - 8)}px`;
    tip.style.top = `${below + tip.offsetHeight > innerHeight ? box.top - tip.offsetHeight - 8 : below}px`;
  };
  const find = (event: Event) =>
    (event.target as Element | null)?.closest?.<HTMLElement>("[data-tooltip]") ?? null;
  document.addEventListener("pointerover", (event) => {
    const el = find(event);
    if (!el || event.pointerType !== "mouse") return;
    window.clearTimeout(timer);
    timer = window.setTimeout(() => show(el), 500);
  });
  document.addEventListener("pointerout", (event) => {
    if (find(event)) hide();
  });
  document.addEventListener("focusin", (event) => {
    const el = find(event);
    if (el?.matches(":focus-visible")) show(el);
  });
  for (const type of ["focusout", "click", "scroll", "keydown"]) {
    document.addEventListener(type, hide, true);
  }
}
