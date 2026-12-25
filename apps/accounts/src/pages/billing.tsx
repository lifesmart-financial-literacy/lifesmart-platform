import type { Plan } from "../billing/plans";
import { money, priceText } from "../billing/plans";
import type { Invoice, Subscription } from "../billing/store";
import { toolLabel } from "../orgs/core";
import { plural, ukDate } from "../ui/format";
import type { Tone } from "../ui/kit";
import { Badge, Button, Card, EmptyState, Facts, Row } from "../ui/kit";

// Shared by the organisation's Billing page and the Billing tab staff see.

export function subscriptionState(s: Subscription): { label: string; tone: Tone } {
  if (s.cancelAt && s.status !== "canceled") return { label: "Ending", tone: "warn" };
  const known: Record<string, [string, Tone]> = {
    active: ["Active", "ok"],
    trialing: ["Trial", "info"],
    past_due: ["Payment late", "danger"],
    unpaid: ["Not paid", "danger"],
    incomplete: ["Waiting for payment", "warn"],
    paused: ["Paused", "warn"],
    canceled: ["Ended", "neutral"],
  };
  const [label, tone] = known[s.status] ?? [s.status, "neutral"];
  return { label, tone };
}

const invoiceState = (i: Invoice): { label: string; tone: Tone } => {
  if (i.status === "paid") return { label: "Paid", tone: "ok" };
  if (i.status === "uncollectible") return { label: "Not paid", tone: "danger" };
  if (!i.late) return { label: "To pay", tone: "info" };
  return i.collection === "send_invoice"
    ? { label: "Late", tone: "danger" }
    : { label: "Payment failed", tone: "danger" };
};

export const toolNames = (p: Plan) => p.tools.map(toolLabel).join(", ");

export const planNames = (s: Subscription) =>
  s.plans.map((p) => p.plan.name).join(" and ") || "A plan we do not know";

export function SubscriptionFacts({ subscription: s }: { subscription: Subscription }) {
  const ended = s.status === "canceled";
  const seats = s.plans.map((p) => (p.seats == null ? "No limit" : String(p.seats)));
  return (
    <Facts
      items={[
        ["Tools", s.plans.map((p) => toolNames(p.plan)).join(", ") || null],
        ["Seats", seats.join(" and ") || null],
        ["Price", s.plans.map((p) => priceText(p.plan)).join(" and ") || null],
        [
          s.cancelAt || ended ? "Ends" : "Renews",
          s.cancelAt || s.renewsAt ? ukDate((s.cancelAt ?? s.renewsAt)!) : null,
        ],
        ["Paid by", s.collection === "send_invoice" ? "Invoice" : "Card, automatically"],
      ]}
    />
  );
}

export function Invoices({ invoices, staff }: { invoices: Invoice[]; staff?: boolean }) {
  return (
    <Card title="Invoices" id="invoices">
      {invoices.length ? (
        <ul class="rows">
          {invoices.map((i) => {
            const state = invoiceState(i);
            const name = i.number ?? "Invoice";
            return (
              <Row
                wrap
                title={money(i.total, i.currency)}
                text={[
                  name,
                  ukDate(i.createdAt),
                  i.status === "open" && i.dueAt ? `pay by ${ukDate(i.dueAt)}` : null,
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
                    label={`${staff ? "Open" : "Pay"} ${name}`}
                  >
                    {staff ? "Open" : "Pay"}
                  </Button>
                ) : null}
                {i.pdf ? (
                  <Button size="sm" href={i.pdf} label={`Download ${name}`}>
                    Download
                  </Button>
                ) : null}
              </Row>
            );
          })}
        </ul>
      ) : (
        <EmptyState icon="card" title="No invoices yet" text="They appear here as they are sent." />
      )}
    </Card>
  );
}

export const seatText = (s: Subscription) =>
  s.plans.map((p) => (p.seats == null ? "no seat limit" : plural(p.seats, "seat"))).join(", ");
