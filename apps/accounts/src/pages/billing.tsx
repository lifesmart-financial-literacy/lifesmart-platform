import { t } from "../i18n";
import type { Plan } from "../billing/plans";
import { money, priceText } from "../billing/plans";
import type { Invoice, Subscription } from "../billing/store";
import { toolLabel } from "../orgs/core";
import { plural, ukDate } from "../ui/format";
import type { Tone } from "../ui/kit";
import { Badge, Button, Card, EmptyState, Facts, Row } from "../ui/kit";

// Shared by the organisation's Billing page and the Billing tab staff see.

export function subscriptionState(s: Subscription): { label: string; tone: Tone } {
  if (s.cancelAt && s.status !== "canceled") return { label: t("Ending"), tone: "warn" };
  const known: Record<string, [string, Tone]> = {
    active: [t("Active"), "ok"],
    trialing: [t("Trial"), "info"],
    past_due: [t("Payment late"), "danger"],
    unpaid: [t("Not paid"), "danger"],
    incomplete: [t("Waiting for payment"), "warn"],
    paused: [t("Paused"), "warn"],
    canceled: [t("Ended"), "neutral"],
  };
  const [label, tone] = known[s.status] ?? [s.status, "neutral"];
  return { label, tone };
}

const invoiceState = (i: Invoice): { label: string; tone: Tone } => {
  if (i.status === "paid") return { label: t("Paid"), tone: "ok" };
  if (i.status === "uncollectible") return { label: t("Not paid"), tone: "danger" };
  if (!i.late) return { label: t("To pay"), tone: "info" };
  return i.collection === "send_invoice"
    ? { label: t("Late"), tone: "danger" }
    : { label: t("Payment failed"), tone: "danger" };
};

export const toolNames = (p: Plan) => p.tools.map(toolLabel).join(", ");

export const planNames = (s: Subscription) =>
  s.plans.map((p) => p.plan.name).join(t(" and ")) || t("A plan we do not know");

export function SubscriptionFacts({ subscription: s }: { subscription: Subscription }) {
  const ended = s.status === "canceled";
  const seats = s.plans.map((p) => (p.seats == null ? t("No limit") : String(p.seats)));
  return (
    <Facts
      items={[
        [t("Tools"), s.plans.map((p) => toolNames(p.plan)).join(", ") || null],
        [t("Seats"), seats.join(t(" and ")) || null],
        [t("Price"), s.plans.map((p) => priceText(p.plan)).join(t(" and ")) || null],
        [
          s.cancelAt || ended ? t("Ends") : t("Renews"),
          s.cancelAt || s.renewsAt ? ukDate((s.cancelAt ?? s.renewsAt)!) : null,
        ],
        [t("Paid by"), s.collection === "send_invoice" ? t("Invoice") : t("Card, automatically")],
      ]}
    />
  );
}

export function Invoices({ invoices, staff }: { invoices: Invoice[]; staff?: boolean }) {
  return (
    <Card title={t("Invoices")} id="invoices">
      {invoices.length ? (
        <ul class="rows">
          {invoices.map((i) => {
            const state = invoiceState(i);
            const name = i.number ?? t("Invoice");
            return (
              <Row
                wrap
                title={money(i.total, i.currency)}
                text={[
                  name,
                  ukDate(i.createdAt),
                  i.status === "open" && i.dueAt ? t`pay by ${ukDate(i.dueAt)}` : null,
                ]
                  .filter(Boolean)
                  .join(", ")}
              >
                <Badge tone={state.tone}>{state.label}</Badge>
                {i.status === "open" && i.url ? (
                  <Button
                    size="sm"
                    variant={staff ? "default" : "primary"}
                    href={i.url}
                    label={`${staff ? t("Open") : t("Pay")} ${name}`}
                  >
                    {staff ? t("Open") : t("Pay")}
                  </Button>
                ) : null}
                {i.pdf ? (
                  <Button size="sm" href={i.pdf} label={t`Download ${name}`}>
                    {t("Download")}
                  </Button>
                ) : null}
              </Row>
            );
          })}
        </ul>
      ) : (
        <EmptyState
          icon="card"
          title={t("No invoices yet")}
          text={t("They appear here as they are sent.")}
        />
      )}
    </Card>
  );
}

export const seatText = (s: Subscription) =>
  s.plans.map((p) => (p.seats == null ? t("no seat limit") : plural(p.seats, "seat"))).join(", ");
