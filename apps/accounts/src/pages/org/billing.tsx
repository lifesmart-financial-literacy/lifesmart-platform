import { t } from "../../i18n";
import type { Plan } from "../../billing/plans";
import { priceText } from "../../billing/plans";
import type { Invoice, Subscription } from "../../billing/store";
import { LIVE } from "../../billing/store";
import { ActionButton, Badge, Button, Card, EmptyState, Field, Form, Note } from "../../ui/kit";
import { Invoices, planNames, SubscriptionFacts, subscriptionState, toolNames } from "../billing";
import type { OrgBase } from "./shared";
import { apiOf, OrgPage } from "./shared";

export interface Billing {
  on: boolean;
  subscriptions: Subscription[];
  invoices: Invoice[];
  /** What it can choose for itself. */
  plans: Plan[];
}

export function billingPage(p: OrgBase & Billing & { justPaid: boolean }) {
  const { portal } = p;
  const api = apiOf(portal);
  const owner = portal.owner && p.on;
  const current = p.subscriptions.filter((s) => s.status !== "canceled");
  const late = p.invoices.some((i) => i.late);
  const live = p.subscriptions.filter((s) => LIVE.includes(s.status));
  const paid = new Set(live.flatMap((s) => s.plans.flatMap((x) => x.plan.tools)));
  // Something LifeSmart gave them for good is not sold to them again.
  for (const e of portal.org.entitlements) {
    if (e.status === "active" && !e.endsAt) paid.add(e.toolId);
  }
  const more = p.plans.filter((plan) => !plan.tools.some((tool) => paid.has(tool)));
  return (
    <OrgPage
      {...p}
      title={t("Billing")}
      intro={t("What you pay for, and your invoices.")}
      actions={
        owner && (current.length || p.invoices.length) ? (
          <ActionButton action={`${api}/billing/manage`}>{t("Payment details")}</ActionButton>
        ) : null
      }
    >
      {p.justPaid ? (
        <Note tone={live.length ? "ok" : "info"} role="status">
          {live.length
            ? t("Thank you. Your payment went through and your tools are on.")
            : t(
                "Thank you. Your tools come on as soon as the payment is confirmed, normally within a minute.",
              )}
        </Note>
      ) : null}
      {late ? (
        <Note tone="danger">
          {t(
            "A payment is late. Your tools still work for now. Pay the invoice below, or check your card, to keep them on.",
          )}
        </Note>
      ) : null}
      {current.map((s) => {
        const state = subscriptionState(s);
        return (
          <Card title={planNames(s)} aside={<Badge tone={state.tone}>{state.label}</Badge>}>
            <SubscriptionFacts subscription={s} />
            {s.plans.some((x) => x.seats != null) && portal.manage ? (
              <div class="form-actions">
                <Button href={`/org/${portal.org.slug}/tools`}>{t("Seats in use")}</Button>
              </div>
            ) : null}
          </Card>
        );
      })}
      {!current.length && !(owner && more.length) ? (
        <Card>
          <EmptyState
            icon="card"
            title={t("Nothing to pay for")}
            text={t("Ask LifeSmart for a tool, and what it costs shows here.")}
          >
            <Button href={`/org/${portal.org.slug}/tools`}>{t("See the tools")}</Button>
          </EmptyState>
        </Card>
      ) : null}
      {owner
        ? more.map((plan) => (
            <Card title={plan.name} text={priceText(plan)}>
              <Form action={`${api}/billing/checkout`} payload={{ planId: plan.id }}>
                {toolNames(plan) === plan.name ? null : <p>{toolNames(plan)}</p>}
                {plan.perSeat ? (
                  <Field
                    name="seats"
                    id={`${plan.id}-seats`}
                    type="number"
                    label={t("Seats")}
                    hint={t("One for each person who opens it.")}
                    required
                    attrs={{ min: 1 }}
                  />
                ) : null}
                <div class="form-actions">
                  <Button type="submit" variant="primary" label={t`Pay by card: ${plan.name}`}>
                    {t("Pay by card")}
                  </Button>
                </div>
              </Form>
            </Card>
          ))
        : null}
      <Invoices invoices={p.invoices} />
      {portal.owner ? null : (
        <p class="muted">{t`Only an owner of ${portal.org.name} can pay or change the card.`}</p>
      )}
    </OrgPage>
  );
}
