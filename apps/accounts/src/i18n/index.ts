import { AsyncLocalStorage } from "node:async_hooks";
import type { Child } from "hono/jsx";
import type { Forms, Messages } from "./core";
import { keyOf, pieces, pluralKey } from "./core";
import cy from "./cy.json" with { type: "json" };

/**
 * The words people read. English is written where it is used and is also the message's name, so
 * a page still reads like a page. Every other language is a file from that English to its own.
 * See docs/i18n.md.
 */
export const LANGUAGES = {
  en: { name: "English", tag: "en-GB" },
  cy: { name: "Cymraeg", tag: "cy" },
} as const;
export type Language = keyof typeof LANGUAGES;

const CATALOGUES: Partial<Record<Language, Messages>> = { cy };

export const isLanguage = (value: unknown): value is Language =>
  typeof value === "string" && Object.hasOwn(LANGUAGES, value);

const current = new AsyncLocalStorage<{ language: Language }>();

export const inLanguage = <T>(language: Language, run: () => T): T =>
  current.run({ language }, run);

/** Changes it for the rest of this request, once we know who is asking. */
export function useLanguage(language: Language) {
  const store = current.getStore();
  if (store) store.language = language;
}
export const language = (): Language => current.getStore()?.language ?? "en";

/** For dates, numbers and the page itself. */
export const languageTag = () => LANGUAGES[language()].tag;

const find = (key: string) => CATALOGUES[language()]?.[key];

/**
 * Says something in the reader's language: t("Sign in"), or t`Signed in as ${email}`. What is
 * put in the holes can be other words or parts of a page, such as a link.
 */
export function t(message: string): string;
export function t(parts: TemplateStringsArray, ...holes: (string | number)[]): string;
export function t(parts: TemplateStringsArray, ...holes: Child[]): Child;
export function t(message: string | TemplateStringsArray, ...holes: Child[]): Child {
  const key = typeof message === "string" ? message : keyOf(message);
  const found = find(key);
  const said = typeof found === "string" ? found : key;
  if (typeof message === "string") return said;
  const out = pieces(said).map((part) => (typeof part === "number" ? holes[part] : part));
  return out.every((part) => typeof part === "string" || typeof part === "number")
    ? out.join("")
    : (out as Child);
}

/** Marks words kept in a list, to be said later with t(). It changes nothing by itself. */
export const m = (message: string) => message;

/** 1 seat, 3 seats. */
export function plural(n: number, one: string, many = `${one}s`): string {
  const found = find(pluralKey(one, many)) as Forms | undefined;
  if (!found) return `${n} ${n === 1 ? one : many}`;
  const form = found[new Intl.PluralRules(languageTag()).select(n)] ?? found.other;
  return form.replace("{n}", String(n));
}

/** Only what the browser code says, for the page to carry with it. */
export const messagesFor = (keys: readonly string[]): Messages =>
  Object.fromEntries(keys.flatMap((key) => (find(key) ? [[key, find(key)!]] : [])));
