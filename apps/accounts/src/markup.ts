// Shared HTML helpers for accounts pages and the admin console.
import {
  EMPLOYEE_TYPES,
  EMPLOYEE_TYPE_LABELS,
} from "./staff";

export const esc = (s: string) => s.replace(/[&<>"']/g, (ch) => `&#${ch.charCodeAt(0)};`);

export const ICONS = {
  home: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 11.5 12 4l8 7.5V20a1 1 0 0 1-1 1h-5v-6H10v6H5a1 1 0 0 1-1-1z"/></svg>`,
  apps: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.5"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.5"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.5"/></svg>`,
  users: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="8" r="3.2"/><path d="M3.6 19c.4-3 2.7-5 5.4-5s5 2 5.4 5"/><circle cx="17" cy="9" r="2.4"/><path d="M20.6 19c-.3-2.4-1.9-4.1-4-4.6"/></svg>`,
  invites: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5h16v11H4z"/><path d="m4 7 8 6 8-6"/></svg>`,
  roles: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 19 6v5.2c0 4.3-2.9 7.4-7 8.8-4.1-1.4-7-4.5-7-8.8V6z"/></svg>`,
  keys: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="14" r="3.2"/><path d="M10.5 12.5 20 3m-5 1 2 2M14 7l2 2"/></svg>`,
  more: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="currentColor"><circle cx="6" cy="12" r="1.7"/><circle cx="12" cy="12" r="1.7"/><circle cx="18" cy="12" r="1.7"/></svg>`,
  search: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="10.5" cy="10.5" r="5.5"/><path d="m15 15 5 5"/></svg>`,
  plus: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>`,
  close: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>`,
  profile: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="3.2"/><path d="M5.5 20c.6-3.4 3.2-6 6.5-6s5.9 2.6 6.5 6"/></svg>`,
  mail: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16v10H4z"/><path d="m4 8 8 5 8-5"/></svg>`,
  globe: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M4 12h16M12 4c2.2 2.4 3.3 5.1 3.3 8S14.2 17.6 12 20c-2.2-2.4-3.3-5.1-3.3-8S9.8 6.4 12 4z"/></svg>`,
  list: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M9 7h11M9 12h11M9 17h11"/><path d="M5 7h.01M5 12h.01M5 17h.01"/></svg>`,
  spark: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3.5 13.6 9 19 10.5 13.6 12 12 17.5 10.4 12 5 10.5 10.4 9z"/></svg>`,
  lock: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`,
  brief: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="7" width="18" height="13" rx="2"/><path d="M8 7V5.5A1.5 1.5 0 0 1 9.5 4h5A1.5 1.5 0 0 1 16 5.5V7M3 12h18"/></svg>`,
  building: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 20V6.5L12 3l8 3.5V20"/><path d="M9 20v-4h6v4M4 20h16M9 9h.01M12 9h.01M15 9h.01M9 13h.01M12 13h.01M15 13h.01"/></svg>`,
  clock: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="8"/><path d="M12 8v4.5l3 2"/></svg>`,
  camera: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4 8h3l2-2h6l2 2h3v10H4z"/><circle cx="12" cy="13" r="3.2"/></svg>`,
  phone: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="7" y="3" width="10" height="18" rx="2"/><path d="M11 17h2"/></svg>`,
  tablet: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="3.5" width="14" height="17" rx="2"/><path d="M11 17h2"/></svg>`,
  laptop: `<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect x="4" y="5" width="16" height="11" rx="1.5"/><path d="M3 18h18"/></svg>`,
};

const FIELD_ICON: Record<string, string> = {
  email: ICONS.mail,
  newEmail: ICONS.mail,
  inviteEmail: ICONS.mail,
  name: ICONS.profile,
  inviteName: ICONS.profile,
  password: ICONS.lock,
  currentPassword: ICONS.lock,
  newPassword: ICONS.lock,
  deletePassword: ICONS.lock,
  confirm: ICONS.lock,
  jobTitle: ICONS.brief,
  inviteTitle: ICONS.brief,
  organisation: ICONS.building,
  timezone: ICONS.clock,
  image: ICONS.camera,
  domain: ICONS.globe,
  roleName: ICONS.roles,
  roleDescription: ICONS.list,
  note: ICONS.list,
  q: ICONS.search,
};

export function slot(name: string, control: string) {
  const icon = FIELD_ICON[name];
  return `<div class="slot">${icon ? `<span class="slot-icon" aria-hidden="true">${icon}</span>` : ""}${control}</div>`;
}

export const WORDMARK = `<a class="wordmark" href="/"><img class="mark" src="/brand/icon-192.png" width="22" height="22" alt="">LifeSmart<span>Accounts</span></a>`;

export function field(opts: {
  name: string;
  label: string;
  type?: string;
  autocomplete?: string;
  value?: string;
  readonly?: boolean;
  hint?: string;
  required?: boolean;
  inputmode?: string;
  autocapitalize?: string;
  enterkeyhint?: string;
  maxLength?: number;
}) {
  const id = `f-${opts.name}`;
  const type = opts.type ?? "text";
  const inputmode =
    opts.inputmode ?? (type === "email" ? "email" : type === "search" ? "search" : undefined);
  const autocapitalize =
    opts.autocapitalize ??
    (opts.autocomplete === "name" ? "words" : type === "email" ? "off" : undefined);
  const enterkeyhint = opts.enterkeyhint ?? "next";
  return `<div class="field">
      <label for="${id}">${esc(opts.label)}</label>
      ${slot(opts.name, `<input id="${id}" name="${opts.name}" type="${type}"${opts.autocomplete ? ` autocomplete="${opts.autocomplete}"` : ""}${inputmode ? ` inputmode="${inputmode}"` : ""}${autocapitalize ? ` autocapitalize="${autocapitalize}"` : ""}${enterkeyhint ? ` enterkeyhint="${enterkeyhint}"` : ""}${opts.value ? ` value="${esc(opts.value)}"` : ""}${opts.readonly ? " readonly" : ""}${opts.required === false ? "" : " required"} maxlength="${opts.maxLength ?? 254}" aria-describedby="${id}-hint ${id}-err">`)}
      <p class="hint" id="${id}-hint">${esc(opts.hint ?? "")}</p>
      <p class="field-ok" id="${id}-ok" hidden></p>
      <p class="field-error" id="${id}-err" hidden></p>
    </div>`;
}

export function choiceSet(
  name: string,
  legend: string,
  hint: string,
  options: { value: string; label: string; swatch?: string; tooltip?: string }[],
  value: string,
) {
  return `<fieldset class="choice-set span-all">
      <legend>${esc(legend)}</legend>
      <div class="choices">${options
        .map((option) => {
          const checked = option.value === value ? " checked" : "";
          const swatch = option.swatch
            ? `<span class="swatch swatch-${esc(option.swatch)}" aria-hidden="true"></span>`
            : "";
          const tip = option.tooltip ?? option.label;
          return `<label class="choice"><input type="radio" name="${esc(name)}" value="${esc(option.value)}"${checked} data-tooltip="${esc(tip)}"><span class="choice-face">${swatch}<span>${esc(option.label)}</span></span></label>`;
        })
        .join("")}</div>
      <p class="hint">${esc(hint)}</p>
    </fieldset>`;
}

export function employeeTypeField(name: string, _required = false, value?: string | null) {
  return choiceSet(
    name,
    "Employee type",
    "How you work at LifeSmart. This is separate from admin permissions.",
    [
      { value: "", label: "Not set", tooltip: "Clear employee type" },
      ...EMPLOYEE_TYPES.map((v) => ({
        value: v,
        label: EMPLOYEE_TYPE_LABELS[v],
        tooltip: `Set type to ${EMPLOYEE_TYPE_LABELS[v]}`,
      })),
    ],
    value ?? "",
  );
}
