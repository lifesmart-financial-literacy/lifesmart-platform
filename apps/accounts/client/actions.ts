import { t } from "./i18n";
import type { ApiResult } from "./api";
import { api, messageFor } from "./api";
import { askConfirm } from "./dialogs";
import { $, isBusy, on, setBusy } from "./dom";
import { clearErrors, showFieldError, showFormError, validate, values } from "./forms";
import { stepUp } from "./stepup";
import { toast, toastAfterNavigation } from "./toast";

/** Runs a call; when the server wants a fresh sign-in first, asks for one and tries again. */
export async function send(
  path: string,
  body: unknown,
  method = "POST",
): Promise<ApiResult & { abandoned?: boolean }> {
  const first = await api(path, { method, body: body ?? {} });
  if (first.data.error !== "STEP_UP_REQUIRED") return first;
  if (!(await stepUp())) return { ...first, abandoned: true };
  return api(path, { method, body: body ?? {} });
}

/** Swaps in the server's current version of this page's content, keeping scroll and focus. */
export async function refresh(url = location.href): Promise<void> {
  const focused = document.activeElement?.id;
  try {
    const res = await fetch(url, { credentials: "include", headers: { accept: "text/html" } });
    if (res.redirected && new URL(res.url).pathname !== new URL(url, location.href).pathname) {
      location.assign(res.url);
      return;
    }
    const next = new DOMParser().parseFromString(await res.text(), "text/html");
    for (const id of ["main", "rail", "dock", "topbar"]) {
      const now = document.getElementById(id);
      const then = next.getElementById(id);
      if (now && then) now.replaceWith(document.adoptNode(then));
    }
    // Theme, accent, text size and contrast live on <html>, beside the head stylesheets.
    const root = document.documentElement;
    for (const { name, value } of next.documentElement.attributes) root.setAttribute(name, value);
    for (const { name } of [...root.attributes]) {
      if (!next.documentElement.hasAttribute(name)) root.removeAttribute(name);
    }
    for (const id of ["org-theme", "accent-theme"]) {
      const old = document.getElementById(id);
      const fresh = next.getElementById(id);
      if (fresh && old) old.replaceWith(document.adoptNode(fresh));
      else if (fresh) document.head.append(document.adoptNode(fresh));
      else old?.remove();
    }
    document.title = next.title;
    if (focused) document.getElementById(focused)?.focus();
    document.dispatchEvent(new CustomEvent("ls:refresh"));
  } catch {
    location.reload();
  }
}

type Undo = { path: string; body?: unknown; label?: string };

async function run(el: HTMLElement, body: Record<string, unknown>, form: HTMLFormElement | null) {
  const { action, method, done, next, confirm, confirmBody, confirmButton, confirmDanger } =
    el.dataset;
  if (confirm) {
    const yes = await askConfirm({
      title: confirm,
      body: confirmBody ?? "",
      button: confirmButton ?? t("Continue"),
      danger: confirmDanger === "true",
    });
    if (!yes) return;
  }
  const trigger = form ? ($("[type=submit]", form) ?? el) : el;
  if (isBusy(trigger)) return;
  setBusy(trigger, true);
  const payload = el.dataset.payload ? JSON.parse(el.dataset.payload) : {};
  if (el.dataset.withQuery) payload[el.dataset.withQuery] = location.search.slice(1);
  const result = await send(action!, { ...body, ...payload }, method);
  setBusy(trigger, false);
  if (result.abandoned) return;
  if (!result.ok) {
    const message = messageFor(result);
    if (form) {
      clearErrors(form);
      if (result.data.field && showFieldError(form, result.data.field, message)) return;
      if ($("[data-form-error]", form)) return showFormError(form, message);
    }
    return toast(message, { tone: "error" });
  }
  form?.removeAttribute("data-dirty");
  // Pages with something to show (a new secret, a file) handle the result themselves.
  const handled = !el.dispatchEvent(
    new CustomEvent("ls:done", { bubbles: true, cancelable: true, detail: result.data }),
  );
  if (handled) return;
  const target = next ?? (result.data as { next?: string }).next;
  if (target) {
    if (done) toastAfterNavigation(done);
    location.assign(target);
    return;
  }
  el.closest("dialog")?.close();
  await refresh();
  const undo = (result.data as { undo?: Undo }).undo;
  const said = (result.data as { said?: string }).said ?? done;
  if (said) {
    toast(said, {
      action: undo
        ? {
            label: undo.label ?? t("Undo"),
            run: async () => {
              const back = await send(undo.path, undo.body ?? {});
              if (!back.ok) return toast(messageFor(back), { tone: "error" });
              await refresh();
              toast(t("Undone."));
            },
          }
        : undefined,
    });
  }
}

export function bindActions() {
  document.addEventListener("submit", (event) => {
    const form = event.target as HTMLFormElement;
    if (!form.dataset.action) return;
    event.preventDefault();
    if (validate(form)) void run(form, values(form), form);
  });
  on("click", "button[data-action]", (_event, el) => void run(el, {}, null));

  // Filters apply as soon as they change; typing waits for a pause.
  let timer = 0;
  const apply = (form: HTMLFormElement) => {
    const params = new URLSearchParams();
    for (const [key, value] of new FormData(form)) if (value) params.append(key, String(value));
    const url = `${form.getAttribute("action") || location.pathname}?${params}`;
    history.replaceState(null, "", url);
    void refresh(url);
  };
  on("input", "form[data-filter]", (event, form) => {
    window.clearTimeout(timer);
    const typing = (event.target as HTMLInputElement).type === "search";
    timer = window.setTimeout(() => apply(form as HTMLFormElement), typing ? 300 : 0);
  });
  on("submit" as "input", "form[data-filter]", (event, form) => {
    event.preventDefault();
    window.clearTimeout(timer);
    apply(form as HTMLFormElement);
  });

  // Warn before losing edits, on forms that ask for it.
  on("input", "form[data-guard]", (_event, form) => form.setAttribute("data-dirty", "true"));
  window.addEventListener("beforeunload", (event) => {
    if ($("form[data-dirty]")) event.preventDefault();
  });
}

/** Saves text the server produced as a file. */
export function download(filename: string, body: string, type = "text/plain") {
  const url = URL.createObjectURL(new Blob([body], { type }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
