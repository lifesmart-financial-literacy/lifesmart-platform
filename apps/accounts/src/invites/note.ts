/** The two things any invitation can carry: a personal message, and how long its link works. */
export const MAX_NOTE = 500;
export const MAX_DAYS = 90;

type Fields = Record<string, unknown>;

export const noteOf = (b: Fields) =>
  String(b.message ?? "")
    .replace(/\r\n/g, "\n")
    .trim() || null;
export const daysOf = (b: Fields) =>
  b.days === undefined || b.days === null || b.days === "" ? null : Number(b.days);

export function invalidNote(b: Fields): { field: string; message: string } | null {
  if ((noteOf(b) ?? "").length > MAX_NOTE)
    return { field: "message", message: `Use ${MAX_NOTE} characters or fewer.` };
  const days = daysOf(b);
  if (days !== null && (!Number.isInteger(days) || days < 1 || days > MAX_DAYS))
    return { field: "days", message: `Choose between 1 and ${MAX_DAYS} days.` };
  return null;
}
