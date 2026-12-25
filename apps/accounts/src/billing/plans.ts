export interface Plan {
  id: string;
  name: string;
  priceId: string;
  tools: string[];
  /** False: one price for everybody, with no seat limit. */
  perSeat: boolean;
  selfServe: boolean;
  archived: boolean;
  /** In pence. Null when the price depends on how many there are. */
  amount: number | null;
  currency: string;
  /** "year", "month", "3 months" */
  every: string;
}

export const toPlan = (r: Record<string, unknown>): Plan => ({
  id: String(r.id),
  name: String(r.name),
  priceId: String(r.price_id),
  tools: r.tools as string[],
  perSeat: Boolean(r.per_seat),
  selfServe: Boolean(r.self_serve),
  archived: Boolean(r.archived),
  amount: r.amount == null ? null : Number(r.amount),
  currency: String(r.currency),
  every: String(r.every),
});

/** 120000, "gbp" is £1,200.00. Stripe counts in the smallest coin, which not every currency has. */
export function money(amount: number, currency: string): string {
  const format = new Intl.NumberFormat("en-GB", {
    style: "currency",
    currency: currency.toUpperCase(),
  });
  return format.format(amount / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}

export const priceText = (p: Plan) =>
  p.amount == null
    ? `Price depends on how many seats, every ${p.every}`
    : `${money(p.amount, p.currency)} ${p.perSeat ? "a seat " : ""}every ${p.every}`;
