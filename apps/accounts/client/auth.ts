/** Signed-out pages: sign in, sign up, invitations, second step, reset, consent. */
import { t } from "./i18n";
import type { ApiResult } from "./api";
import { api, messageFor } from "./api";
import { $, $$, h, isBusy, on, setBusy } from "./dom";
import { bindForms, showFieldError, showFormError, validate, values } from "./forms";
import { bindMotion } from "./motion";
import { track } from "./track";
import { passkeysSupported, usePasskey, wasCancelled } from "./webauthn";

bindForms();
bindMotion();

const page = $("[data-auth]");
const redirect = page?.dataset.redirect || "/";
const failed = (message: string) => {
  const box = $<HTMLFormElement>("form:not([hidden])");
  if (box) showFormError(box, message);
};

/** The signed OpenID request, kept across sign-in and sign-up. */
const oauthQuery = (() => {
  const params = new URLSearchParams(location.search);
  const names = params.getAll("ba_param");
  if (!params.has("sig") || !names.length) return "";
  const out = new URLSearchParams();
  for (const [key, value] of params) {
    if (key === "sig" || key === "ba_param" || names.includes(key)) out.append(key, value);
  }
  return out.toString();
})();
const withOAuth = (body: Record<string, unknown>) =>
  oauthQuery ? { ...body, oauth_query: oauthQuery } : body;
const continuation = (data: Record<string, unknown>) =>
  typeof data.url === "string" && (data.redirect || oauthQuery) ? data.url : redirect;
if (oauthQuery) {
  for (const a of $$<HTMLAnchorElement>("a[data-keep-query]")) a.search = location.search;
}

/** Submits a form once, showing the problem beside the field it belongs to. */
function handle(
  selector: string,
  go: (body: Record<string, unknown>, form: HTMLFormElement) => Promise<ApiResult>,
  done: (result: ApiResult, body: Record<string, unknown>, form: HTMLFormElement) => void,
) {
  on("submit" as "input", selector, async (event, el) => {
    event.preventDefault();
    const form = el as HTMLFormElement;
    const button = $("[type=submit]", form);
    if (!button || isBusy(button) || !validate(form)) return;
    setBusy(button, true);
    const body = values(form);
    const result = await go(body, form);
    setBusy(button, false);
    if (result.ok) return done(result, body, form);
    const message = messageFor(result);
    if (result.data.field && showFieldError(form, result.data.field, message)) return;
    showFormError(form, message);
  });
}

/** Moves from one panel of the page to another and puts focus there. */
function step(to: "first" | "second" | "failed" | "code") {
  for (const el of $$("[data-step]")) el.hidden = el.dataset.step !== to;
  const next = $(`[data-step=${to}]`);
  ($<HTMLElement>("input", next ?? document) ?? next)?.focus();
}

/** The way someone signed in last time, so they do not have to remember which it was. */
const METHOD = "ls-sign-in-method";
function rememberMethod(method: string) {
  try {
    localStorage.setItem(METHOD, method);
  } catch {
    // Storage is off: nothing to remember.
  }
}
try {
  const last = localStorage.getItem(METHOD);
  for (const button of last ? $$(`[data-way=${CSS.escape(last)}]`) : []) {
    button.append(h("span", { class: "badge badge-ok" }, t("Last used")));
    const ways = button.closest("[data-other-ways]");
    ways?.prepend(button);
  }
} catch {
  // As above.
}

let waiting: AbortController | null = null;

handle(
  "form[data-form=sign-in]",
  (body) => api("/api/auth/sign-in/email", { body: withOAuth(body) }),
  ({ data }) => {
    rememberMethod("password");
    if ((data as { twoFactorRedirect?: boolean }).twoFactorRedirect) {
      waiting?.abort();
      return step("second");
    }
    track("login", { method: "password" });
    location.assign(continuation(data));
  },
);

handle(
  "form[data-form=sign-up]",
  ({ email, password, name }, form) => {
    const token = form.dataset.token;
    const body = { email, password, name, callbackURL: "/?verified=1" };
    return api("/api/auth/sign-up/email", {
      body: token ? body : withOAuth(body),
      headers: {
        // The form only gets here with the box ticked.
        "x-lifesmart-agreed": "1",
        ...(token ? { "x-lifesmart-invite": token } : {}),
      },
    });
  },
  ({ data }, body, form) => {
    track("sign_up", { method: "password" });
    const next = continuation(data);
    if (form.dataset.token) return location.assign(redirect === "/" ? "/?welcome=1" : redirect);
    const user = data.user as { emailVerified?: boolean } | undefined;
    if (user && !user.emailVerified) {
      const params = new URLSearchParams({ email: String(body.email), continue: next });
      return location.assign(`/check-email?${params}`);
    }
    location.assign(next);
  },
);

handle(
  "form[data-form=second-step]",
  ({ code, trustDevice }, form) =>
    api(
      form.dataset.backup === "true"
        ? "/api/auth/two-factor/verify-backup-code"
        : "/api/auth/two-factor/verify-totp",
      {
        body: withOAuth({
          code: String(code).replace(/\s+/g, ""),
          trustDevice: Boolean(trustDevice),
        }),
      },
    ),
  ({ data }) => {
    track("login", { method: "password" });
    location.assign(continuation(data));
  },
);
on("click", "[data-backup-toggle]", (_event, button) => {
  const form = button.closest("form")!;
  const backup = form.dataset.backup !== "true";
  form.dataset.backup = String(backup);
  const input = $<HTMLInputElement>("[name=code]", form)!;
  input.value = "";
  input.inputMode = backup ? "text" : "numeric";
  input.autocomplete = backup ? "off" : "one-time-code";
  input.labels![0]!.textContent = backup ? t("Backup code") : t("Code from your authenticator app");
  button.textContent = backup ? t("Use my authenticator app") : t("Use a backup code");
  input.focus();
});

// A code by email instead of a password.
const codePanel = $("[data-step=code]");
let codeEmail = "";
async function sendCode() {
  const res = await api(`/api/auth/email-otp/send-verification-otp`, {
    body: { email: codeEmail, type: "sign-in" },
  });
  return res;
}
function showCodeStep(email: string) {
  waiting?.abort();
  $("[data-code-to]", codePanel!)!.textContent = email;
  $("[data-code-status]", codePanel!)!.textContent = "";
  step("code");
}
handle(
  "form[data-form=send-code]",
  ({ codeEmail: email }) => {
    codeEmail = String(email).trim();
    return sendCode();
  },
  () => showCodeStep(codeEmail),
);
on("click", "[data-code]", async (_event, button) => {
  const form = $<HTMLFormElement>("form[data-form=sign-in]")!;
  const email = $<HTMLInputElement>("[name=email]", form)!;
  if (isBusy(button)) return;
  if (!email.value.trim() || !email.checkValidity()) {
    showFieldError(form, "email", t("Enter your email address first."));
    return email.focus();
  }
  setBusy(button, true);
  codeEmail = email.value.trim();
  const res = await sendCode();
  setBusy(button, false);
  if (res.ok) return showCodeStep(codeEmail);
  showFormError(form, messageFor(res));
});
on("click", "[data-code-again]", async (_event, button) => {
  if (isBusy(button)) return;
  setBusy(button, true);
  const res = await sendCode();
  setBusy(button, false);
  $("[data-code-status]", codePanel!)!.textContent = res.ok
    ? t("We sent a new code. Only the newest one works.")
    : messageFor(res);
});
on("click", "[data-code-back]", () => step("first"));
handle(
  "form[data-form=email-code]",
  ({ otp }) =>
    api("/api/auth/sign-in/email-otp", {
      body: withOAuth({ email: codeEmail, otp: String(otp).replace(/\D+/g, "") }),
    }),
  ({ data }) => {
    rememberMethod("code");
    if ((data as { twoFactorRedirect?: boolean }).twoFactorRedirect) return step("second");
    track("login", { method: "code" });
    location.assign(continuation(data));
  },
);

// Once we know the address, only show the ways that its organisation allows.
interface Ways {
  password: boolean;
  google: boolean;
  microsoft: boolean;
  code: boolean;
  organisation: { id: string; name: string; only: boolean } | null;
}
let askedFor = "";
on("change", "form[data-form=sign-in] [name=email]", async (_event, input) => {
  const email = (input as HTMLInputElement).value.trim();
  const domain = email.split("@")[1]?.toLowerCase() ?? "";
  if (!domain || domain === askedFor) return;
  askedFor = domain;
  const res = await api<Ways>("/api/sign-in/ways", { body: { email } });
  if (!res.ok || domain !== askedFor) return;
  const { organisation: own, ...ways } = res.data as unknown as Ways;
  const only = Boolean(own?.only);
  for (const way of ["google", "microsoft", "code"] as const) {
    for (const el of $$(`[data-step=first] [data-way=${way}]`)) el.hidden = only || !ways[way];
  }
  const link = $("[data-other-ways] [data-way=organisation]");
  const label = link && $(".btn-label", link);
  if (label) {
    label.textContent = own ? t`Continue with ${own.name}` : t("Sign in with your organisation");
    if (own) link.dataset.sso = own.id;
    else delete link.dataset.sso;
    if (own) link.parentElement!.prepend(link);
  }
  const form = $<HTMLFormElement>("form[data-form=sign-in]")!;
  const usePassword = ways.password && !only;
  $("[data-field=password]", form)!.hidden = !usePassword;
  const submit = $<HTMLButtonElement>("[type=submit]", form)!;
  submit.hidden = !usePassword;
  // Or Enter would still press it.
  submit.disabled = !usePassword;
  // An owner has to be able to get in when their organisation's own sign-in breaks.
  const note = $("[data-ways-note]", form)!;
  note.hidden = usePassword;
  note.textContent = own?.only
    ? t`${own.name} has its own sign-in. Owners can also use a passkey.`
    : t("Your organisation does not use passwords. Choose another way.");
});

on("click", "[data-social]", async (_event, button) => {
  if (isBusy(button)) return;
  const provider = button.dataset.social!;
  setBusy(button, true);
  const res = await api<{ url?: string }>("/api/auth/sign-in/social", {
    body: withOAuth({
      provider,
      callbackURL: button.dataset.next || redirect,
      errorCallbackURL: `${location.origin}/error`,
    }),
  });
  if (res.ok && res.data.url) {
    rememberMethod(provider);
    return location.assign(res.data.url);
  }
  setBusy(button, false);
  failed(t("That is not available right now. Use another way to sign in."));
});

// An organisation's own sign-in. An app waiting for an answer gets it once they are back here.
const afterSso = () => (oauthQuery ? `/api/auth/oauth2/authorize${location.search}` : redirect);
handle(
  "form[data-form=organisation]",
  (body) => api("/api/sso/start", { body: { ...body, redirect: afterSso() } }),
  ({ data }) => {
    rememberMethod("organisation");
    location.assign(String(data.url));
  },
);
on("click", "[data-sso]", async (event, button) => {
  event.preventDefault();
  if (isBusy(button)) return;
  setBusy(button, true);
  const res = await api<{ url?: string }>("/api/sso/start", {
    body: { organisation: button.dataset.sso, redirect: afterSso() },
  });
  if (res.ok && res.data.url) {
    rememberMethod("organisation");
    return location.assign(res.data.url);
  }
  setBusy(button, false);
  failed(t("Your organisation's sign-in is not available right now. Use another way."));
});

async function passkey(conditional: boolean) {
  waiting?.abort();
  waiting = new AbortController();
  const res = await usePasskey("/api/auth/passkey/verify-authentication", withOAuth({}), {
    conditional,
    signal: waiting.signal,
  });
  if (!res.ok) return failed(t("That passkey did not work. Try again, or use your password."));
  rememberMethod("passkey");
  track("login", { method: "passkey" });
  location.assign(continuation(res.data));
}
const passkeyButton = $("[data-passkey]");
if (passkeyButton && !passkeysSupported()) passkeyButton.hidden = true;
if (passkeyButton && passkeysSupported()) {
  passkeyButton.addEventListener("click", async () => {
    setBusy(passkeyButton, true);
    try {
      await passkey(false);
    } catch (error) {
      if (!wasCancelled(error)) {
        failed(t("Passkeys are not available right now. Use your password instead."));
      }
    }
    setBusy(passkeyButton, false);
  });
  // Offers saved passkeys in the email field's own suggestions.
  void PublicKeyCredential.isConditionalMediationAvailable?.()
    .then((ok) => (ok ? passkey(true) : undefined))
    .catch(() => undefined);
}

handle(
  "form[data-form=forgot]",
  ({ email }) => {
    const back = redirect === "/" ? "" : `?redirect=${encodeURIComponent(redirect)}`;
    return api("/api/auth/request-password-reset", {
      body: { email, redirectTo: `${location.origin}/reset-password${back}` },
    });
  },
  () => step("second"),
);
handle(
  "form[data-form=link]",
  (body, form) => api(form.dataset.path!, { body: { ...body, token: form.dataset.token } }),
  (_result, _body, form) => {
    if (form.dataset.next) return location.assign(form.dataset.next);
    $("[data-before]")!.hidden = true;
    const after = $("[data-after]")!;
    after.hidden = false;
    $<HTMLElement>("h1", after)?.setAttribute("tabindex", "-1");
    $<HTMLElement>("h1", after)?.focus();
  },
);
handle(
  "form[data-form=reset]",
  ({ password }, form) =>
    api("/api/auth/reset-password", { body: { newPassword: password, token: form.dataset.token } }),
  () => location.assign(`/sign-in?reset=1&redirect=${encodeURIComponent(redirect)}`),
);
handle(
  "form[data-form=invite-request]",
  (body, form) =>
    api("/api/invite-request", { body: { ...body, token: form.dataset.token ?? "" } }),
  () => step("second"),
);

handle(
  "form[data-form=join]",
  (body, form) => api("/api/invite-link", { body: { ...body, token: form.dataset.token ?? "" } }),
  () => step("second"),
);

/** The check-email page when it was opened without an address, such as from an error. */
handle(
  "form[data-form=confirm-email]",
  ({ email }) =>
    api("/api/auth/send-verification-email", { body: { email, callbackURL: "/?verified=1" } }),
  () => step("second"),
);

const resend = $<HTMLButtonElement>("[data-resend]");
if (resend) {
  const label = resend.textContent ?? t("Send the email again");
  const countdown = (left: number) => {
    resend.disabled = left > 0;
    resend.textContent = left > 0 ? t`Send again in ${left}s` : label;
    if (left > 0) window.setTimeout(() => countdown(left - 1), 1000);
  };
  countdown(30);
  resend.addEventListener("click", async () => {
    const res = await api("/api/auth/send-verification-email", {
      body: { email: resend.dataset.resend, callbackURL: "/?verified=1" },
    });
    const status = $("[data-resend-status]");
    if (status) status.textContent = res.ok ? t("Sent. Check your inbox.") : messageFor(res);
    if (res.ok) countdown(30);
  });
}

on("click", "[data-consent]", async (_event, button) => {
  if (isBusy(button)) return;
  const accept = button.dataset.consent === "allow";
  setBusy(button, true);
  track("sso_authorize", { outcome: accept ? "allow" : "deny" });
  const res = await api<{ url?: string; redirect_uri?: string }>("/api/auth/oauth2/consent", {
    body: { accept, oauth_query: oauthQuery },
  });
  const url = res.data.url ?? res.data.redirect_uri;
  if (res.ok && url) return location.assign(url);
  setBusy(button, false);
  const status = $("[data-consent-error]");
  if (status) {
    status.textContent = messageFor(res);
    status.hidden = false;
  }
});

const signingOut = $("[data-sign-out]");
if (signingOut) {
  void api("/api/auth/sign-out", { method: "POST", body: {} }).then((res) => {
    if (!res.ok) return step("failed");
    if (signingOut.dataset.signOut === "return") return location.replace(redirect);
    step("second");
  });
}
