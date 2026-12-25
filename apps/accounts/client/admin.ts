/** Things only the staff console does. */
import { download, refresh, send } from "./actions";
import { api, messageFor } from "./api";
import { $, $$, on, setBusy } from "./dom";
import { showFormError, values } from "./forms";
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
