/** Things only the staff console does. */
import { download, refresh, send } from "./actions";
import { api, messageFor } from "./api";
import { $, $$, on, setBusy } from "./dom";
import { showFormError, values } from "./forms";
import { bindInvites } from "./invites";
import { stepUp } from "./stepup";
import { toast } from "./toast";

/** Asks for a file. The filters in the address bar go too, so the file matches the page. */
async function saveFile(button: HTMLElement) {
  const url = new URL(button.dataset.export!, location.href);
  for (const [key, value] of new URLSearchParams(location.search)) {
    if (!url.searchParams.has(key)) url.searchParams.append(key, value);
  }
  const body = JSON.stringify({
    query: location.search.slice(1),
    ...JSON.parse(button.dataset.payload ?? "{}"),
  });
  const ask = () =>
    fetch(url, {
      method: "POST",
      credentials: "include",
      headers: { "content-type": "application/json", accept: "text/csv, application/json" },
      body,
    });
  setBusy(button, true);
  try {
    let res = await ask();
    if (res.status === 403) {
      const data = await res
        .clone()
        .json()
        .catch(() => ({}));
      if (data.error === "STEP_UP_REQUIRED") {
        if (!(await stepUp())) return;
        res = await ask();
      }
    }
    if (!res.ok) {
      const data = await res.json().catch(() => ({}));
      toast(messageFor({ ok: false, status: res.status, data }), { tone: "error" });
      return;
    }
    const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1];
    download(name ?? "lifesmart.csv", await res.text(), "text/csv");
    toast("Your file is ready.");
  } catch {
    toast("The file did not download. Check your connection and try again.", { tone: "error" });
  } finally {
    setBusy(button, false);
  }
}

/** Shows a new secret once. Nothing keeps it: closing the box is the end of it. */
function showSecret(secret: string, then: () => void) {
  const box = $<HTMLDialogElement>("#secret-dialog");
  if (!box) return;
  for (const open of $$<HTMLDialogElement>("dialog[open]")) open.close();
  $("[data-secret-value]", box)!.textContent = secret;
  $("[data-copy]", box)!.dataset.copy = secret;
  box.addEventListener(
    "close",
    () => {
      $("[data-secret-value]", box)!.textContent = "";
      $("[data-copy]", box)!.dataset.copy = "";
      then();
    },
    { once: true },
  );
  box.showModal();
}

function preview(form: HTMLFormElement) {
  const frame = $<HTMLIFrameElement>("[data-preview-frame]");
  if (!frame) return;
  const words = values(form) as Record<string, string | null>;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(words)) params.set(key, value ?? "");
  frame.src = `${location.pathname}/frame?${params}`;
  void api<{ subject: string; text: string }>(form.dataset.preview!, { body: words }).then(
    ({ ok, data }) => {
      if (!ok) return;
      $("[data-preview-subject]")!.textContent = data.subject;
      $("[data-preview-text]")!.textContent = data.text;
    },
  );
}

/** The permissions of one role: finding them, a group at a time, and saying what saving will do. */
function bindRole() {
  const boxes = (root: ParentNode) => $$<HTMLInputElement>("input[name=permissions]", root);
  on("input", "[data-find-permission]", (_event, el) => {
    const words = (el as HTMLInputElement).value.toLowerCase().split(/\s+/).filter(Boolean);
    let found = 0;
    for (const box of boxes(document)) {
      const text = box.dataset.words!.toLowerCase();
      const match = words.every((word) => text.includes(word));
      box.closest<HTMLElement>(".check")!.hidden = !match;
      if (match) found += 1;
    }
    for (const card of $$(".card:has(input[name=permissions])"))
      card.hidden = !boxes(card).some((box) => !box.closest<HTMLElement>(".check")!.hidden);
    $("[data-none-found]")!.hidden = found > 0;
  });
  on("click", "[data-all]", (_event, el) => {
    const card = el.closest<HTMLElement>(".card")!;
    // Only those showing: a search and then All means the ones it found.
    for (const box of boxes(card))
      if (!box.closest<HTMLElement>(".check")!.hidden) box.checked = el.dataset.all === "on";
    card.dispatchEvent(new Event("input", { bubbles: true }));
  });
  on("input", "form[data-role]", (_event, el) => {
    for (const card of $$(".card:has(input[name=permissions])", el)) {
      const all = boxes(card);
      $("[data-count]", card)!.textContent =
        `${all.filter((box) => box.checked).length} of ${all.length} on`;
    }
    const people = Number(el.dataset.people);
    const changed = boxes(el).filter((box) => box.checked !== (box.dataset.was === "true"));
    const say = (verb: string, on: boolean) => {
      const names = changed.filter((box) => box.checked === on).map((box) => box.dataset.name!);
      const more = names.length - 5;
      const list = names.slice(0, 5).join("; ") + (more > 0 ? `; and ${more} more` : "");
      return names.length ? `${verb} ${list}.` : "";
    };
    // Nobody is affected by a role nobody has.
    if (!people || !changed.length) delete el.dataset.confirm;
    else {
      el.dataset.confirm = `Change what ${people === 1 ? "1 person" : `${people} people`} can do?`;
      el.dataset.confirmBody = [say("They gain", true), say("They lose", false)].join(" ").trim();
      el.dataset.confirmButton = "Save role";
    }
  });
}

export function bindAdmin() {
  on("click", "[data-export]", (_event, el) => void saveFile(el));

  document.addEventListener("ls:done", (event) => {
    const { secret, open } = (event as CustomEvent<{ secret?: string; open?: string }>).detail;
    if (!secret) return;
    event.preventDefault();
    showSecret(secret, () => {
      if (open) location.assign(open);
      else void refresh();
    });
  });
  on("ls:done" as "click", "[data-new-role]", (event) => {
    const role = (event as unknown as CustomEvent<{ role?: { id: string } }>).detail.role;
    if (!role) return;
    event.preventDefault();
    location.assign(`/admin/roles/${role.id}`);
  });

  // MCP token permissions: the all switch selects every category and endpoint. Ticking an
  // endpoint also ticks its category; unticking a category clears the all switch.
  on("change", "[data-all-permissions]", (_event, el) => {
    const picker = el.closest("[data-permission-picker]");
    if (!picker) return;
    const on = (el as HTMLInputElement).checked;
    for (const box of $$<HTMLInputElement>("[data-scope], [data-permission]", picker)) {
      box.checked = on;
    }
  });
  on("change", "[data-permission]", (_event, el) => {
    const box = el as HTMLInputElement;
    const picker = box.closest("[data-permission-picker]");
    if (!picker) return;
    if (box.checked) {
      const scope = picker.querySelector<HTMLInputElement>(
        `[data-scope="${box.dataset.permissionKind}"]`,
      );
      if (scope) scope.checked = true;
    }
    const all = picker.querySelector<HTMLInputElement>("[data-all-permissions]");
    if (all) all.checked = false;
  });
  on("change", "[data-scope]", (_event, el) => {
    const box = el as HTMLInputElement;
    const picker = box.closest("[data-permission-picker]");
    const all = picker?.querySelector<HTMLInputElement>("[data-all-permissions]");
    if (all && !box.checked) all.checked = false;
  });

  bindRole();
  bindInvites();

  // API reference: links to a shape, and to an endpoint, open what they point at.
  const reveal = () => {
    const target = location.hash && document.getElementById(location.hash.slice(1));
    if (target instanceof HTMLDetailsElement) target.open = true;
  };
  addEventListener("hashchange", reveal);
  reveal();
  on("click", "[data-try]", async (_event, el) => {
    setBusy(el, true);
    const { status, data } = await api(el.dataset.try!);
    setBusy(el, false);
    const answer = $("[data-try-answer]", el.parentElement!)!;
    answer.textContent = `${status}\n${JSON.stringify(data, null, 2)}`;
    answer.hidden = false;
  });

  on("click", "[data-step-up]", async () => {
    if (await stepUp()) await refresh();
  });

  let timer = 0;
  const wording = () => $<HTMLFormElement>("form[data-preview]");
  on("input", "form[data-preview]", (_event, form) => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => preview(form as HTMLFormElement), 400);
  });
  on("click", "[data-preview-as]", (_event, button) => {
    const as = button.dataset.previewAs!;
    for (const other of $$("[data-preview-as]")) {
      other.setAttribute("aria-pressed", String(other === button));
    }
    $("[data-preview-frame]")!.hidden = as === "text";
    $("[data-preview-text]")!.hidden = as !== "text";
    $("[data-preview-frame]")!.dataset.as = as;
  });
  on("click", "[data-test-send]", async (_event, button) => {
    const form = wording()!;
    setBusy(button, true);
    const result = await send(button.dataset.testSend!, values(form));
    setBusy(button, false);
    if (result.ok) toast(String(result.data.said ?? "Sent."));
    else if (!result.abandoned) showFormError(form, messageFor(result));
  });
  const ready = () => {
    const form = wording();
    if (form) preview(form);
  };
  document.addEventListener("ls:refresh", ready);
  ready();
}
