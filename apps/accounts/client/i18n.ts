import { keyOf, type Messages, pieces } from "../src/i18n/core";

/** The page carries the few messages this code needs, when it is not in English. */
const data = document.getElementById("messages")?.textContent;
const messages: Messages = data ? JSON.parse(data) : {};

/** The same as t() on the server: t("Saved") or t`Copied ${name}`. */
export function t(message: string | TemplateStringsArray, ...holes: (string | number)[]): string {
  const key = typeof message === "string" ? message : keyOf(message);
  const found = messages[key];
  const said = typeof found === "string" ? found : key;
  return pieces(said)
    .map((part) => (typeof part === "number" ? holes[part] : part))
    .join("");
}

/** Marks words kept in a list, to be said later with t(). */
export const m = (message: string) => message;
