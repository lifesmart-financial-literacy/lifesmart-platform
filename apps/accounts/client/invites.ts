/** Inviting many people from the staff console: check a list, send it, and show a shared link. */
import { refresh, send } from "./actions";
import { messageFor } from "./api";
import { askConfirm } from "./dialogs";
import { $, $$, h, on, setBusy } from "./dom";
import { clearErrors, showFieldError, showFormError, validate, values } from "./forms";
import { toast, toastAfterNavigation } from "./toast";

interface Row {
  email: string;
  name: string | null;
  joining: string;
  organisationId: string | null;
  role: string;
  problem: string | null;
}
interface Checked {
  rows: Row[];
  ready: number;
  atOnce: number;
  warning: string | null;
}

const people = (n: number) => (n === 1 ? "1 person" : `${n} people`);

/** Everyone on the list, those left out first, with the reason beside them. */
function table(rows: Row[]) {
  const order = [...rows].sort((a, b) => Number(!a.problem) - Number(!b.problem));
  const cell = (label: string, ...inside: (Node | string)[]) =>
    h("td", label ? { "data-label": label } : {}, ...inside);
  return h(
    "div",
    { class: "table-wrap" },
    h(
      "table",
      { class: "table" },
      h("caption", { class: "sr-only" }, "People on the list"),
      h(
        "thead",
        {},
        h("tr", {}, ...["Who", "Joining", "Result"].map((name) => h("th", { scope: "col" }, name))),
      ),
      h(
        "tbody",
        {},
        ...order.map((row) =>
          h(
            "tr",
            {},
            cell(
              "",
              h("strong", {}, row.name || row.email || "Empty row"),
              ...(row.name && row.email ? [h("br", {}), h("small", {}, row.email)] : []),
            ),
            cell("Joining", row.joining),
            cell(
              "Result",
              h(
                "span",
                { class: `badge ${row.problem ? "badge-warn" : "badge-ok"}` },
                row.problem ?? "Ready",
              ),
            ),
          ),
        ),
      ),
    ),
  );
}

function show(form: HTMLFormElement, list: Checked) {
  const box = $("[data-list-result]")!;
  const left = list.rows.length - list.ready;
  const status = h("p", { role: "status" });
  const go = h(
    "button",
    { class: "btn btn-primary", type: "button" },
    `Send ${list.ready === 1 ? "1 invitation" : `${list.ready} invitations`}`,
  );
  go.addEventListener("click", () => void sendAll(form, list, go, status));
  box.replaceChildren(
    h("h3", {}, `${people(list.ready)} ready${left ? `, ${left} left out` : ""}`),
    ...(list.warning ? [h("div", { class: "note note-warn" }, h("div", {}, list.warning))] : []),
    table(list.rows),
    ...(list.ready ? [h("div", { class: "form-actions" }, go), status] : []),
  );
  box.hidden = false;
  box.focus();
}

async function sendAll(
  form: HTMLFormElement,
  list: Checked,
  button: HTMLElement,
  status: HTMLElement,
) {
  const ready = list.rows.filter((row) => !row.problem);
  const { text: _text, ...shared } = values(form);
  const problems: { email: string; problem: string }[] = [];
  let sent = 0;
  let stopped = "";
  setBusy(button, true);
  const leaving = (event: BeforeUnloadEvent) => event.preventDefault();
  addEventListener("beforeunload", leaving);
  for (let at = 0; at < ready.length; at += list.atOnce) {
    status.textContent = `${at} of ${ready.length} done. Keep this page open.`;
    const rows = ready.slice(at, at + list.atOnce);
    const result = await send("/api/admin/invites/bulk", { ...shared, confirm: true, rows });
    if (!result.ok) {
      stopped = messageFor(result);
      break;
    }
    for (const { email, problem } of result.data.results as { email: string; problem: string }[]) {
      if (problem) problems.push({ email, problem });
      else sent += 1;
    }
  }
  removeEventListener("beforeunload", leaving);
  setBusy(button, false);
  const skipped = list.rows.length - list.ready;
  const said = [
    `${sent} sent`,
    ...(skipped ? [`${skipped} left out`] : []),
    ...(problems.length ? [`${problems.length} did not send`] : []),
  ].join(", ");
  if (!problems.length && !stopped) {
    toastAfterNavigation(`${said}.`);
    location.assign("/admin/invites?status=pending");
    return;
  }
  // Something went wrong, so stay here and say who still needs an invitation.
  $("[data-list-result]")!.replaceChildren(
    h("h3", {}, `${said}.`),
    ...(stopped
      ? [
          h(
            "div",
            { class: "note note-danger", role: "alert" },
            h("div", {}, `${stopped} Check the list again to send the rest.`),
          ),
        ]
      : []),
    h("ul", {}, ...problems.map((p) => h("li", {}, `${p.email}: ${p.problem}`))),
  );
  $("[data-list-result]")!.focus();
}

/** A few at a time until none are left, so a long list cannot run out of time. */
async function sweep(button: HTMLElement) {
  const { sweep: action, organisation, title, body, button: yes } = button.dataset;
  const danger = action === "revoke";
  if (!(await askConfirm({ title: title!, body: body!, button: yes!, danger }))) return;
  setBusy(button, true);
  const skip: string[] = [];
  let done = 0;
  for (;;) {
    const result = await send(`/api/admin/invites/${action}-all`, {
      organisationId: organisation,
      skip,
    });
    if (!result.ok) {
      toast(messageFor(result), { tone: "error" });
      break;
    }
    const now = result.data as unknown as { done: number; failed: string[]; left: number };
    done += now.done;
    skip.push(...now.failed);
    if (now.left > 0 && now.done + now.failed.length > 0) continue;
    const failed = skip.length ? ` ${skip.length} did not work.` : "";
    toast(`${done} ${danger ? "cancelled" : "sent again"}.${failed}`);
    break;
  }
  setBusy(button, false);
  await refresh();
}

export function bindInvites() {
  // Staff and organisations need different answers, so only one set shows.
  on("change", "[data-joining] select[name=organisationId]", (_event, el) => {
    const to = (el as HTMLSelectElement).value ? "organisation" : "staff";
    for (const part of $$("[data-joins]", el.closest("[data-joining]")!))
      part.hidden = part.dataset.joins !== to;
  });

  on("change", "[data-list-file]", async (_event, el) => {
    const file = (el as HTMLInputElement).files?.[0];
    const form = el.closest("form")!;
    const text = $<HTMLTextAreaElement>("textarea[name=text]", form)!;
    if (!file) return;
    if (file.size > 200_000) return showFormError(form, "That file is too big for 100 people.");
    clearErrors(form);
    text.value = await file.text();
    text.dispatchEvent(new Event("input", { bubbles: true }));
  });
  // A list that has changed since it was checked must be checked again.
  on("input", "[data-invite-list]", () => {
    $("[data-list-result]")!.hidden = true;
  });
  on("submit" as "input", "[data-invite-list]", async (event, el) => {
    event.preventDefault();
    const form = el as HTMLFormElement;
    if (!validate(form)) return;
    const button = $("[type=submit]", form)!;
    setBusy(button, true);
    const result = await send("/api/admin/invites/bulk", values(form));
    setBusy(button, false);
    if (result.abandoned) return;
    if (result.ok) return show(form, result.data as unknown as Checked);
    const message = messageFor(result);
    if (!(result.data.field && showFieldError(form, result.data.field, message)))
      showFormError(form, message);
  });

  on("click", "[data-sweep]", (_event, el) => void sweep(el));

  on("ls:done" as "click", "[data-invite-link]", (event) => {
    event.preventDefault();
    const { url, qr } = (event as unknown as CustomEvent<{ url: string; qr: string }>).detail;
    const box = $<HTMLDialogElement>("#invite-link-dialog")!;
    $("[data-link-url]", box)!.textContent = url;
    $("[data-copy]", box)!.dataset.copy = url;
    $<HTMLImageElement>("[data-link-qr]", box)!.src =
      `data:image/svg+xml,${encodeURIComponent(qr)}`;
    box.addEventListener("close", () => void refresh(), { once: true });
    box.showModal();
  });
}
