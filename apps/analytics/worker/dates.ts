/** Date windows in UTC calendar days (GA4 properties here report in Etc/GMT, and London is UTC in winter). */

export interface Window {
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  days: string[];
}

export function isoDay(d: Date): string {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: Date, n: number): Date {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  x.setUTCDate(x.getUTCDate() + n);
  return x;
}

/** The last `range` days including today, and the same length immediately before it. */
export function windowFor(range: number, now = new Date()): Window {
  const to = addDays(now, 0);
  const from = addDays(now, -(range - 1));
  const prevTo = addDays(from, -1);
  const prevFrom = addDays(from, -range);
  const days: string[] = [];
  for (let i = 0; i < range; i++) days.push(isoDay(addDays(from, i)));
  return {
    from: isoDay(from),
    to: isoDay(to),
    prevFrom: isoDay(prevFrom),
    prevTo: isoDay(prevTo),
    days,
  };
}

/** GA4 returns dates as YYYYMMDD. */
export function gaDate(value: string): string {
  return /^\d{8}$/.test(value)
    ? `${value.slice(0, 4)}-${value.slice(4, 6)}-${value.slice(6, 8)}`
    : value;
}
