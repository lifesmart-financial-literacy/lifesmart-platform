import { t } from "./i18n";
import { api } from "./api";
import { $, $$, h, on } from "./dom";
import { lettersOn, typing } from "./shortcuts";

interface Hit {
  label: string;
  hint?: string;
  href: string;
}

/** Every page this person can open, read from the navigation the server already filtered. */
function pages(): Hit[] {
  const seen = new Set<string>();
  return $$<HTMLAnchorElement>("#rail a[href], #dock a[href]").flatMap((a) => {
    const href = a.getAttribute("href")!;
    const label = (a.dataset.label ?? a.textContent ?? "").trim();
    if (!label || seen.has(href)) return [];
    seen.add(href);
    return [{ label, href, hint: a.dataset.hint ?? t("Page") }];
  });
}

function open() {
  if ($("dialog[open]")) return;
  const list = h("ul", { class: "palette-list", id: "palette-list", role: "listbox" });
  const input = h("input", {
    class: "palette-input",
    type: "text",
    role: "combobox",
    "aria-expanded": "true",
    "aria-controls": "palette-list",
    "aria-label": t("Search pages, people and organisations"),
    placeholder: t("Search pages, people and organisations"),
    autocomplete: "off",
  });
  const el = h("dialog", { class: "dialog palette", "aria-label": t("Search") }, input, list);
  const search = document.documentElement.dataset.search;
  const all = pages();
  let hits: Hit[] = [];
  let at = 0;
  let turn = 0;
  let timer = 0;

  const mark = () => {
    [...list.children].forEach((row, i) => row.setAttribute("aria-selected", String(i === at)));
    const row = list.children[at];
    row?.scrollIntoView({ block: "nearest" });
    if (hits.length && row) input.setAttribute("aria-activedescendant", row.id);
    else input.removeAttribute("aria-activedescendant");
  };
  const show = (next: Hit[], empty: string) => {
    hits = next;
    at = 0;
    list.replaceChildren(
      ...(hits.length
        ? hits.map((hit, i) =>
            h(
              "li",
              { role: "option", id: `palette-${i}`, click: () => location.assign(hit.href) },
              h("span", {}, hit.label),
              h("span", { class: "muted small" }, hit.hint ?? ""),
            ),
          )
        : [h("li", { class: "muted", role: "presentation" }, empty)]),
    );
    mark();
  };
  const update = () => {
    const q = input.value.trim().toLowerCase();
    const local = all.filter((page) => page.label.toLowerCase().includes(q));
    const mine = ++turn;
    window.clearTimeout(timer);
    const remote = Boolean(search && q.length >= 2);
    show(local, remote ? t("Searching...") : t("Nothing matches that."));
    if (!remote) return;
    timer = window.setTimeout(async () => {
      const res = await api<{ results?: Hit[] }>(`${search}?q=${encodeURIComponent(q)}`);
      if (mine === turn) show([...local, ...(res.data.results ?? [])], t("Nothing matches that."));
    }, 200);
  };
  input.addEventListener("input", update);
  input.addEventListener("keydown", (event) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") {
      event.preventDefault();
      if (!hits.length) return;
      at = (at + (event.key === "ArrowDown" ? 1 : hits.length - 1)) % hits.length;
      mark();
    } else if (event.key === "Enter" && hits[at]) {
      event.preventDefault();
      location.assign(hits[at]!.href);
    }
  });
  el.addEventListener("click", (event) => {
    if (event.target === el) el.close();
  });
  el.addEventListener("close", () => {
    turn++;
    window.clearTimeout(timer);
    el.remove();
  });
  document.body.append(el);
  update();
  el.showModal();
  input.focus();
}

export function bindPalette() {
  on("click", "[data-palette]", open);
  document.addEventListener("keydown", (event) => {
    if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      open();
      return;
    }
    if (event.metaKey || event.ctrlKey || event.altKey || typing(event.target as Element)) return;
    if (event.key === "/" && lettersOn() && !$("dialog[open]")) {
      const box = $<HTMLInputElement>("main input[type=search]");
      event.preventDefault();
      if (box) box.focus();
      else open();
    }
  });
}
