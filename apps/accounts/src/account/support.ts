import { m } from "../i18n";
export const SUPPORT_TOPICS = [
  { value: "problem", label: m("Something is not working") },
  { value: "sign-in", label: m("Trouble signing in") },
  { value: "two-step", label: m("Two-step sign-in or passkeys") },
  { value: "invite", label: m("An invitation or organisation") },
  { value: "app", label: m("Access to an app") },
  { value: "privacy", label: m("My data or privacy") },
  { value: "other", label: m("Something else") },
] as const;
