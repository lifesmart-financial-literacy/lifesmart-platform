/** The parts of the account pages that need the browser: passkeys, codes, photos, pins. */
import { t } from "./i18n";
import { download, refresh, send } from "./actions";
import type { ApiResult } from "./api";
import { api, call, messageFor } from "./api";
import { modal, openDialog } from "./dialogs";
import { $, $$, h, isBusy, on, setBusy } from "./dom";
import { cropPhoto, shrinkLogo } from "./photo";
import { stepUp } from "./stepup";
import { toast } from "./toast";
import { createPasskey, passkeysSupported, wasCancelled } from "./webauthn";

const fail = (res: ApiResult) => toast(messageFor(res), { tone: "error" });

function showSupport() {
  const yes = passkeysSupported();
  for (const el of $$("[data-needs-passkeys]")) el.hidden = !yes;
  for (const el of $$("[data-without-passkeys]")) el.hidden = yes;
}

/** "Safari on iPhone", as a starting name that can be changed. */
function thisDevice(): string {
  const ua = navigator.userAgent;
  const found = [
    [/iPhone/, "iPhone"],
    [/iPad/, "iPad"],
    [/Android/, t("Android phone")],
    [/Macintosh/, t("Mac")],
    [/Windows/, t("Windows PC")],
    [/CrOS/, t("Chromebook")],
  ].find(([test]) => (test as RegExp).test(ua));
  return found ? String(found[1]) : t("This device");
}

async function addPasskey(button: HTMLElement) {
  if (isBusy(button)) return;
  setBusy(button, true);
  try {
    let res = await createPasskey(thisDevice());
    if (res.data.error === "STEP_UP_REQUIRED" && (await stepUp())) {
      res = await createPasskey(thisDevice());
    } else if (res.data.error === "STEP_UP_REQUIRED") return;
    if (!res.ok) return fail(res);
    await refresh();
    toast(t("Passkey added. Use it next time you sign in."));
  } catch (error) {
    if (error instanceof DOMException && error.name === "InvalidStateError") {
      toast(t("This device already has a passkey for your account."), { tone: "error" });
    } else if (!wasCancelled(error)) {
      toast(t("That passkey could not be made. Try again, or use another device."), {
        tone: "error",
      });
    }
  } finally {
    setBusy(button, false);
  }
}

/** Backup codes are shown once, so make them easy to keep. */
function codesPanel(codes: string[], done: () => void): (Node | string)[] {
  const text = t`LifeSmart backup codes
Made ${new Date().toLocaleDateString(document.documentElement.lang)}
Each one works once.

${codes.join("\n")}
`;
  return [
    h("p", {}, t("Keep these somewhere safe, away from your phone. They will not be shown again.")),
    h("ol", { class: "codes" }, ...codes.map((code) => h("li", {}, h("code", {}, code)))),
    h(
      "div",
      { class: "cluster" },
      h(
        "button",
        {
          class: "btn",
          type: "button",
          click: () => download("lifesmart-backup-codes.txt", text),
        },
        t("Download"),
      ),
      h("button", { class: "btn", type: "button", click: () => window.print() }, t("Print")),
      h(
        "button",
        {
          class: "btn",
          type: "button",
          click: (event) => {
            const button = event.currentTarget as HTMLElement;
            void navigator.clipboard
              .writeText(codes.join("\n"))
              .then(() => (button.textContent = t("Copied")))
              .catch(() => (button.textContent = t("Select and copy")));
          },
        },
        t("Copy"),
      ),
    ),
    h(
      "div",
      { class: "form-actions" },
      h(
        "button",
        { class: "btn btn-primary", type: "button", click: done },
        t("I have saved them"),
      ),
    ),
  ];
}

async function setUpTotp(data: { totpURI: string; backupCodes: string[] }) {
  const qr = await call("POST", "/api/security/totp-qr", { uri: data.totpURI });
  const secret = new URL(data.totpURI).searchParams.get("secret") ?? "";
  const error = h("p", { class: "field-error", role: "alert", id: "totp-error", hidden: true });
  const input = h("input", {
    class: "input",
    id: "totp-code",
    inputmode: "numeric",
    autocomplete: "one-time-code",
    maxlength: "7",
    "aria-describedby": "totp-error",
  });
  const finished = await modal(t("Set up your authenticator app"), (close) => [
    h(
      "ol",
      { class: "steps" },
      h(
        "li",
        {},
        h(
          "div",
          { class: "stack-sm" },
          h("p", {}, t("Scan this with your authenticator app.")),
          qr.data.svg
            ? h("img", {
                class: "qr",
                alt: t("QR code for your authenticator app"),
                src: `data:image/svg+xml,${encodeURIComponent(qr.data.svg)}`,
              })
            : null,
          h(
            "p",
            { class: "hint" },
            t("On this phone?"),
            " ",
            h("a", { href: data.totpURI }, t("Open it in your app")),
            ". ",
            t("Or type this key:"),
            " ",
            h("code", {}, secret.replace(/(.{4})/g, "$1 ").trim()),
          ),
        ),
      ),
      h(
        "li",
        {},
        h(
          "form",
          {
            class: "form",
            submit: async (event) => {
              event.preventDefault();
              const res = await api("/api/auth/two-factor/verify-totp", {
                body: { code: input.value.replace(/\s+/g, "") },
              });
              if (res.ok) return close("yes");
              error.textContent = t("That code did not work. Use the newest one in your app.");
              error.hidden = false;
              input.select();
            },
          },
          h(
            "div",
            { class: "field" },
            h("label", { for: "totp-code" }, t("Enter the 6 digit code it shows")),
            input,
            error,
          ),
          h(
            "div",
            { class: "form-actions" },
            h("button", { class: "btn btn-primary", type: "submit" }, t("Turn on")),
            h("button", { class: "btn", type: "button", click: () => close() }, t("Cancel")),
          ),
        ),
      ),
    ),
  ]);
  if (finished !== "yes") return;
  await modal(t("Your backup codes"), (close) => codesPanel(data.backupCodes, () => close()));
  await refresh();
  toast(t("Authenticator app added."));
}

/** One text box in a dialog: rename a passkey or a device. */
async function rename(button: HTMLElement) {
  const { rename: path, id, value, title } = button.dataset;
  const input = h("input", {
    class: "input",
    id: "rename-value",
    maxlength: "60",
    autocomplete: "off",
    value: value ?? "",
  });
  const error = h("p", { class: "field-error", role: "alert", hidden: true });
  const saved = await modal(title ?? t("Rename"), (close) => [
    h(
      "form",
      {
        class: "form",
        submit: async (event) => {
          event.preventDefault();
          const res = await send(path!, { id, name: input.value });
          if (res.ok) return close("yes");
          error.textContent = messageFor(res);
          error.hidden = false;
        },
      },
      h("div", { class: "field" }, h("label", { for: "rename-value" }, t("Name")), input, error),
      h(
        "div",
        { class: "form-actions" },
        h("button", { class: "btn btn-primary", type: "submit" }, t("Save")),
        h("button", { class: "btn", type: "button", click: () => close() }, t("Cancel")),
      ),
    ),
  ]);
  if (saved !== "yes") return;
  await refresh();
  toast(t("Name saved."));
}

/** Logos keep their shape, so they are only made smaller, never cropped. */
async function saveLogo(input: HTMLInputElement) {
  const file = input.files?.[0];
  const path = input.dataset.logo!;
  input.value = "";
  if (!file) return;
  let raw: Blob | null;
  try {
    raw = await shrinkLogo(file);
  } catch {
    raw = null;
  }
  if (!raw) return toast(t("That file could not be opened. Try a PNG or JPEG."), { tone: "error" });
  const res = await api(path, { raw });
  if (!res.ok) return fail(res);
  await refresh();
  toast(t("Logo saved."));
}

async function savePhoto(input: HTMLInputElement) {
  const file = input.files?.[0];
  input.value = "";
  if (!file) return;
  let blob: Blob | null;
  try {
    blob = await cropPhoto(file);
  } catch {
    toast(t("That file could not be opened as a photo. Try a JPEG or PNG."), { tone: "error" });
    return;
  }
  if (!blob) return;
  let res = await api("/api/profile/avatar", { raw: blob });
  if (res.data.error === "AVATAR_STORAGE_DISABLED") {
    // No photo store configured: small photos can live in the profile itself.
    const image = await new Promise<string>((resolve) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.readAsDataURL(blob);
    });
    res = await call("PATCH", "/api/profile/me", { image });
  }
  if (!res.ok) return fail(res);
  await refresh();
  toast(t("Photo saved."));
}

const PINS = "ls-pinned-apps";
const pins = (): string[] => {
  try {
    const list = JSON.parse(localStorage.getItem(PINS) ?? "[]");
    return Array.isArray(list) ? list.map(String) : [];
  } catch {
    return [];
  }
};
/** Pinned apps come first. Kept on this device, because which apps matter differs by device. */
function applyPins() {
  const list = $("[data-pins]");
  if (!list) return;
  const pinned = pins();
  const rank = (el: Element) => {
    const at = pinned.indexOf((el as HTMLElement).dataset.app ?? "");
    return at < 0 ? pinned.length : at;
  };
  const tiles = [...list.children];
  for (const tile of tiles.sort((a, b) => rank(a) - rank(b))) list.append(tile);
  for (const button of $$("[data-pin]", list)) {
    const on = pinned.includes(button.dataset.pin!);
    const name = button.closest<HTMLElement>("[data-name]")?.dataset.name ?? "app";
    button.setAttribute("aria-pressed", String(on));
    button.setAttribute("aria-label", on ? t`Unpin ${name}` : t`Pin ${name} to the top`);
  }
}

export function bindAccount() {
  showSupport();
  applyPins();
  document.addEventListener("ls:refresh", () => {
    showSupport();
    applyPins();
  });

  on("click", "[data-add-passkey]", (_event, button) => void addPasskey(button));
  on("click", "[data-rename]", (_event, button) => void rename(button));
  on("change", "[data-photo]", (_event, el) => void savePhoto(el as HTMLInputElement));
  on("change", "[data-logo]", (_event, el) => void saveLogo(el as HTMLInputElement));
  on("click", "[data-pin]", (_event, button) => {
    const id = button.dataset.pin!;
    const now = pins();
    const next = now.includes(id) ? now.filter((p) => p !== id) : [...now, id];
    try {
      localStorage.setItem(PINS, JSON.stringify(next));
    } catch {
      return toast(t("This browser does not let us remember pins."), { tone: "error" });
    }
    applyPins();
    button.focus();
  });
  on("input", "[data-filter-list]", (_event, el) => {
    const id = el.dataset.filterList!;
    const q = (el as HTMLInputElement).value.trim().toLowerCase();
    let shown = 0;
    for (const item of $$(`#${id} > li`)) {
      item.hidden = !(item.dataset.name ?? "").toLowerCase().includes(q);
      if (!item.hidden) shown += 1;
    }
    const empty = $(`[data-empty-for=${id}]`);
    if (empty) empty.hidden = shown > 0;
  });
  on("change", "form[data-autosave]", (_event, form) => (form as HTMLFormElement).requestSubmit());
  on("click", "[data-consent-settings]", () => {
    const settings = document.getElementById("ls-consent-settings");
    if (settings) settings.click();
    else toast(t("Analytics are off on this site, so there is nothing to choose."));
  });
  on("click", "[data-link-social]", async (_event, button) => {
    if (isBusy(button)) return;
    setBusy(button, true);
    const res = await send("/api/auth/link-social", {
      provider: button.dataset.linkSocial,
      callbackURL: `/?linked=${button.dataset.linkSocial}`,
      errorCallbackURL: `${location.origin}/error`,
    });
    const url = (res.data as { url?: string }).url;
    if (res.ok && url) return location.assign(url);
    setBusy(button, false);
    if (!(res as { abandoned?: boolean }).abandoned) fail(res);
  });

  // Results that need more than a toast.
  document.addEventListener("ls:done", (event) => {
    const el = event.target as HTMLElement;
    const data = (event as CustomEvent).detail as Record<string, unknown>;
    if (el.dataset.totpStart) {
      event.preventDefault();
      el.closest("dialog")?.close();
      (el as HTMLFormElement).reset();
      void setUpTotp(data as { totpURI: string; backupCodes: string[] });
    } else if (el.dataset.backupCodes) {
      event.preventDefault();
      el.closest("dialog")?.close();
      (el as HTMLFormElement).reset();
      void modal(t("Your new backup codes"), (close) =>
        codesPanel(data.backupCodes as string[], () => close()),
      ).then(() => refresh());
    } else if (el.dataset.download) {
      event.preventDefault();
      const { file } = data;
      if (typeof file === "string") download(String(data.filename), file, String(data.type));
      else download(String(data.filename), JSON.stringify(file, null, 2), "application/json");
      toast(el.dataset.done ?? t("Downloaded."));
    } else if (el.dataset.thenOpen) {
      event.preventDefault();
      el.closest("dialog")?.close();
      const id = el.dataset.thenOpen;
      void refresh().then(() => {
        toast(el.dataset.done ?? t("Done."));
        openDialog(id);
      });
    }
  });
}
