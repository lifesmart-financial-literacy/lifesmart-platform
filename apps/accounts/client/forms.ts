import { t } from "./i18n";
import { $, $$, h, on } from "./dom";

export function clearErrors(form: HTMLElement) {
  for (const el of $$(".field-error", form)) {
    el.hidden = true;
    el.textContent = "";
  }
  for (const el of $$("[aria-invalid]", form)) el.removeAttribute("aria-invalid");
  const box = $("[data-form-error]", form);
  if (box) box.hidden = true;
}

export function showFormError(form: HTMLElement, message: string) {
  const box = $("[data-form-error]", form);
  if (!box) return;
  box.lastElementChild!.textContent = message;
  box.hidden = false;
  box.scrollIntoView({ block: "nearest" });
}

/** Marks one field. Returns false when the form has no such field, so the caller can fall back. */
export function showFieldError(form: HTMLElement, name: string, message: string): boolean {
  const wrap = $(`[data-field="${CSS.escape(name)}"]`, form);
  if (!wrap) return false;
  const error = $(".field-error", wrap);
  if (error) {
    error.textContent = message;
    error.hidden = false;
  }
  const input = $<HTMLInputElement>("input, select, textarea", wrap);
  input?.setAttribute("aria-invalid", "true");
  input?.focus();
  return true;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function problemWith(input: HTMLInputElement): string | null {
  const label = input.labels?.[0]?.firstChild?.textContent?.trim().toLowerCase() ?? "this";
  const value = input.type === "password" ? input.value : input.value.trim();
  if (input.required && input.type === "checkbox" && !input.checked)
    return t("Tick this to continue.");
  if (input.required && !value) {
    return input.tagName === "SELECT" ? t("Choose an option.") : t`Enter ${withArticle(label)}.`;
  }
  if (!value) return null;
  if (input.type === "email" && !EMAIL.test(value)) {
    return t("Enter an email address like name@school.org.uk.");
  }
  if (input.dataset.meter !== undefined && value.length < Number(input.dataset.min || 12)) {
    return t`Use at least ${input.dataset.min || 12} characters.`;
  }
  if (input.type === "number" && input.validity && !input.validity.valid) {
    return input.validationMessage;
  }
  if (input.pattern && input.validity.patternMismatch) return input.title || t("Check this value.");
  return null;
}
const withArticle = (label: string) =>
  /^(your|a|an|the|this|new|current)\b/.test(label)
    ? label.replace(/^(new|current)\b/, "your $1")
    : /^[aeiou]/.test(label)
      ? t`an ${label}`
      : t`a ${label}`;

/** Checks every field, marks the problems, and puts the cursor in the first one. */
export function validate(form: HTMLFormElement): boolean {
  clearErrors(form);
  const bad = $$<HTMLInputElement>("input[name], select[name], textarea[name]", form)
    .filter((el) => !el.disabled && el.offsetParent !== null)
    .map((el) => [el, problemWith(el)] as const)
    .filter((pair): pair is readonly [HTMLInputElement, string] => Boolean(pair[1]));
  for (const [el, message] of bad) {
    el.setAttribute("aria-invalid", "true");
    const error = $(".field-error", el.closest("[data-field]") ?? form);
    if (error) {
      error.textContent = message;
      error.hidden = false;
    }
  }
  bad[0]?.[0].focus();
  return bad.length === 0;
}

/**
 * Form values as JSON. Lone tick boxes become booleans, repeated ones lists, numbers numbers,
 * and an empty optional field becomes null so "cleared" reaches the server.
 */
export function values(form: HTMLFormElement): Record<string, unknown> {
  const out: Record<string, unknown> = {};
  for (const el of $$<HTMLInputElement>("input[name], select[name], textarea[name]", form)) {
    if (el.disabled || el.readOnly || el.type === "file") continue;
    const { name } = el;
    if (el.type === "checkbox") {
      if (el.dataset.list) {
        const list = (out[name] as string[] | undefined) ?? [];
        if (el.checked) list.push(el.value);
        out[name] = list;
      } else out[name] = el.checked;
    } else if (el.type === "radio") {
      if (el.checked) out[name] = el.value;
    } else if (el.type === "number") {
      out[name] = el.value === "" ? null : Number(el.value);
    } else if (el.type === "datetime-local") {
      // Typed in this person's time, stored in one everyone agrees on.
      out[name] = el.value ? new Date(el.value).toISOString() : null;
    } else {
      const value = el.type === "password" ? el.value : el.value.trim();
      out[name] = value === "" && !el.required ? null : value;
    }
  }
  return out;
}

const COMMON =
  /^(password|passw0rd|qwerty|letmein|welcome|iloveyou|lifesmart|monkey|dragon|football|abc123|admin|1234|1111|0000)/i;

/** Length first, as NIST and the NCSC advise. The server has the final say. */
export function strength(password: string, personal: string[], min = 12) {
  const lower = password.toLowerCase();
  if (password.length < min) {
    const left = min - password.length;
    return {
      level: password ? 1 : 0,
      tip: left === 1 ? t("1 more character needed.") : t`${left} more characters needed.`,
    };
  }
  if (personal.some((word) => word.length >= 4 && lower.includes(word.toLowerCase()))) {
    return { level: 1, tip: t("Leave out your name and email address.") };
  }
  if (COMMON.test(password) || new Set(lower).size < 6) {
    return { level: 1, tip: t("Easy to guess. Try three or four unrelated words.") };
  }
  if (password.length >= 20) return { level: 4, tip: t("Very strong.") };
  if (password.length >= 16) return { level: 3, tip: t("Strong.") };
  return { level: 2, tip: t("Good enough. Another word would make it strong.") };
}

function meter(input: HTMLInputElement) {
  const wrap = input.closest(".field")!;
  let bar = $(".meter", wrap);
  let tip = $("[data-meter-tip]", wrap);
  if (!bar || !tip) {
    bar = h("div", { class: "meter", "aria-hidden": "true" });
    for (let i = 0; i < 4; i++) bar.append(h("i"));
    tip = h("p", { class: "hint", "data-meter-tip": true, "aria-live": "polite" });
    wrap.append(bar, tip);
  }
  const personal = $$<HTMLInputElement>("[name=email], [name=name]", input.form ?? document)
    .flatMap((el) => el.value.split(/[@.\s]+/))
    .concat((input.dataset.meter ?? "").split(/[@.\s]+/));
  const result = strength(input.value, personal, Number(input.dataset.min || 12));
  bar.dataset.level = String(result.level);
  [...bar.children].forEach((el, i) => el.classList.toggle("on", i < result.level));
  tip.textContent = input.value ? result.tip : "";
}

export function bindForms() {
  on("click", "[data-reveal]", (_event, button) => {
    const input = document.getElementById(button.dataset.reveal!) as HTMLInputElement | null;
    if (!input) return;
    const show = input.type === "password";
    input.type = show ? "text" : "password";
    button.setAttribute("aria-pressed", String(show));
    button.setAttribute(
      "aria-label",
      (button.getAttribute("aria-label") ?? "").replace(/^(Show|Hide)/, show ? "Hide" : "Show"),
    );
    button.firstElementChild!.textContent = show ? t("Hide") : t("Show");
  });
  on("input", "[data-meter]", (_event, el) => meter(el as HTMLInputElement));
  on("input", "[aria-invalid]", (_event, el) => {
    el.removeAttribute("aria-invalid");
    const error = $(".field-error", el.closest("[data-field]") ?? el);
    if (error) error.hidden = true;
  });
  on("click", "[data-copy]", async (_event, button) => {
    const label = button.firstElementChild!;
    const before = label.textContent;
    try {
      await navigator.clipboard.writeText(button.dataset.copy!);
      label.textContent = t("Copied");
    } catch {
      label.textContent = t("Press Ctrl+C");
      const code = button.previousElementSibling;
      if (code) getSelection()?.selectAllChildren(code);
    }
    setTimeout(() => (label.textContent = before), 2500);
  });
}
