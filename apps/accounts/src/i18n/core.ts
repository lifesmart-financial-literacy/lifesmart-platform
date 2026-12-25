/** Shared by the Worker and the browser code. */

/** Welsh counts in six ways. Only the forms that differ need giving; "other" covers the rest. */
export type Forms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };
export type Messages = Record<string, string | Forms>;

/** t`Hello ${name}` is kept under "Hello {0}", so a translation can move the name. */
export const keyOf = (parts: readonly string[]) =>
  parts.reduce((key, part, i) => (i ? `${key}{${i - 1}}${part}` : part), "");

export const pluralKey = (one: string, many: string) => `${one}|${many}`;

/** A message cut at its holes: "Hello {0}." is ["Hello ", 0, "."]. */
export const pieces = (message: string): (string | number)[] =>
  message
    .split(/\{(\d+)\}/)
    .map((part, i) => (i % 2 ? Number(part) : part))
    .filter((part) => part !== "");
