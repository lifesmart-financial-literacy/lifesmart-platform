const DATE = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "long",
  year: "numeric",
  timeZone: "Europe/London",
});
const DAY = new Intl.DateTimeFormat("en-GB", {
  weekday: "long",
  day: "numeric",
  month: "long",
  timeZone: "Europe/London",
});
const CLOCK = new Intl.DateTimeFormat("en-GB", {
  hour: "2-digit",
  minute: "2-digit",
  timeZone: "Europe/London",
});

/** 3 February 2027 */
export const ukDate = (value: Date | string) => DATE.format(new Date(value));
/** Tuesday 2 February */
export const ukDay = (value: Date | string) => DAY.format(new Date(value));
/** 14:05 */
export const ukTime = (value: Date | string) => CLOCK.format(new Date(value));
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
