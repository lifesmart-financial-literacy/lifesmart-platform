import { languageTag, t } from "../i18n";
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
  const format = new Intl.NumberFormat(languageTag(), {
    style: "currency",
    currency: currency.toUpperCase(),
  });
  return format.format(amount / 10 ** (format.resolvedOptions().maximumFractionDigits ?? 2));
}

export const priceText = (p: Plan) => {
  const year = p.every === "year";
  if (p.amount == null) {
    return year
      ? t("Price depends on how many seats, every year")
      : t("Price depends on how many seats, every month");
  }
  const price = money(p.amount, p.currency);
  if (p.perSeat) return year ? t`${price} a seat every year` : t`${price} a seat every month`;
  return year ? t`${price} every year` : t`${price} every month`;
};
