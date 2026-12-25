import { languageTag } from "../i18n";

export { plural } from "../i18n";

const kept = new Map<string, Intl.DateTimeFormat>();
const inUk = (value: Date | string, name: string, options: Intl.DateTimeFormatOptions) => {
  const key = `${languageTag()} ${name}`;
  let format = kept.get(key);
  if (!format) {
    format = new Intl.DateTimeFormat(languageTag(), { ...options, timeZone: "Europe/London" });
    kept.set(key, format);
  }
  return format.format(new Date(value));
};

/** 3 February 2027 */
export const ukDate = (value: Date | string) =>
  inUk(value, "date", { day: "numeric", month: "long", year: "numeric" });
/** Tuesday 2 February */
export const ukDay = (value: Date | string) =>
  inUk(value, "day", { weekday: "long", day: "numeric", month: "long" });
/** 14:05 */
export const ukTime = (value: Date | string) =>
  inUk(value, "time", { hour: "2-digit", minute: "2-digit" });
