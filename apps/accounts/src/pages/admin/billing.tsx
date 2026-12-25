import { TENANT_TOOLS } from "../../../../../packages/permissions/src/index";
import type { Plan } from "../../billing/plans";
import { priceText } from "../../billing/plans";
import type { Invoice, Subscription } from "../../billing/store";
import { LIVE } from "../../billing/store";
import { ukDate } from "../../ui/format";
import {
  ActionButton,
  Badge,
  Button,
  Card,
  Checkbox,
  Choices,
  DataTable,
  Dialog,
  EmptyState,
  Field,
  Form,
  Menu,
  MenuItem,
  Note,
  Select,
} from "../../ui/kit";
import {
  Invoices,
  planNames,
  seatText,
  SubscriptionFacts,
  subscriptionState,
  toolNames,
} from "../billing";
import type { AdminBase } from "./frame";
import { AdminPage } from "./frame";

export interface OrgBilling {
  on: boolean;
  subscriptions: Subscription[];
  invoices: Invoice[];
  plans: Plan[];
}

const OFF = (
  <Note>
    Payments are switched off here, so nothing can be started or changed. Tools are still turned on
    by hand.
  </Note>
);

/** The Billing tab of one organisation. */
export function BillingTab(props: {
  billing: OrgBilling;
  base: string;
  name: string;
  change: boolean;
}) {
  const { billing: b, base, name } = props;
  const change = props.change && b.on;
  const plans = b.plans.filter((p) => !p.archived);
  return (
    <div class="stack-lg">
      {b.on ? null : OFF}
      {b.subscriptions.map((s) => {
        const state = subscriptionState(s);
        const live = LIVE.includes(s.status);
        return (
          <Card title={planNames(s)} aside={<Badge tone={state.tone}>{state.label}</Badge>}>
            <SubscriptionFacts subscription={s} />
            {change && live ? (
              <>
                {s.plans
                  .filter((line) => line.seats != null)
                  .map((line) => (
                    <Form
                      action={`${base}/billing/seats`}
                      payload={{ subscription: s.id, item: line.item }}
                      done="Seats changed."
                    >
                      <Field
                        name="seats"
                        id={`${line.item}-seats`}
                        type="number"
                        label="Seats"
                        value={line.seats}
                        hint="More are invoiced now for the rest of the term. Fewer come off the next invoice."
                        attrs={{ min: 1 }}
                      />
                      <div class="form-actions">
                        <Button type="submit" label={`Change seats for ${line.plan.name}`}>
                          Change seats
                        </Button>
                      </div>
                    </Form>
                  ))}
                <div class="form-actions">
                  {s.cancelAt ? (
                    <ActionButton
                      action={`${base}/billing/cancel`}
                      payload={{ subscription: s.id, cancel: false }}
                      done="It renews as before."
                    >
                      Keep it going
                    </ActionButton>
                  ) : (
                    <ActionButton
                      variant="danger"
                      action={`${base}/billing/cancel`}
                      payload={{ subscription: s.id, cancel: true }}
                      done="It will not renew."
                      confirm={{
                        title: `Stop ${planNames(s)} renewing?`,
                        body: `${name} keeps it until ${s.renewsAt ? ukDate(s.renewsAt) : "the end of what is paid for"}. Anything you had turned on by hand before then comes back.`,
                        button: "Stop renewing",
                        danger: true,
                      }}
                    >
                      Stop renewing
                    </ActionButton>
                  )}
                </div>
              </>
            ) : null}
          </Card>
        );
      })}
      {change && plans.length ? (
        <Card
          title="Start a subscription"
          text="The tools come on straight away. Stripe emails an invoice to the billing contact, or to the first owner."
        >
          <Form action={`${base}/billing/start`} done="Subscription started.">
            <div class="toolbar">
              <Select
                name="planId"
                label="Plan"
                options={plans.map((p) => ({
                  value: p.id,
                  label: `${p.name}, ${priceText(p)}`,
                }))}
              />
              <Field name="seats" type="number" label="Seats" value={30} attrs={{ min: 1 }} />
              <Field
                name="days"
                type="number"
                label="Days to pay"
                value={30}
                attrs={{ min: 1, max: 90 }}
              />
            </div>
            <div class="form-actions">
              <Button type="submit" variant="primary">
                Start subscription
              </Button>
            </div>
          </Form>
        </Card>
      ) : null}
      {!b.subscriptions.length && !(change && plans.length) ? (
        <Card>
          <EmptyState
            icon="card"
            title="No subscription"
            text={
              b.on && props.change
                ? "Add a plan first, then start one here."
                : `${name} does not pay through LifeSmart accounts.`
            }
          >
            {b.on ? <Button href="/admin/billing">Plans</Button> : null}
          </EmptyState>
        </Card>
      ) : null}
      {b.invoices.length || b.subscriptions.length ? (
        <Invoices invoices={b.invoices} staff />
      ) : null}
      {change && (b.subscriptions.length || b.invoices.length) ? (
        <div>
          <ActionButton action={`${base}/billing/refresh`} done="This matches Stripe." icon="pulse">
            Check with Stripe now
          </ActionButton>
        </div>
      ) : null}
    </div>
  );
}

export function adminBillingPage(
  p: AdminBase & { on: boolean; mode: string; plans: Plan[]; subscriptions: Subscription[] },
) {
  const change = p.viewer.can("accounts.orgs.entitlements") && p.on;
  return (
    <AdminPage
      {...p}
      title="Billing"
      intro="Who pays for what, and the plans they can have."
      actions={
        change ? (
          <Button variant="primary" icon="plus" opens="add-plan">
            Add a plan
          </Button>
        ) : null
      }
    >
      {p.on ? null : OFF}
      {p.on && p.mode === "test" ? (
        <Note>This is Stripe's test mode. No real money moves.</Note>
      ) : null}
      <Card title="Subscriptions" flush>
        <DataTable
          caption="Subscriptions"
          url={p.url}
          rows={p.subscriptions}
          empty={
            <EmptyState
              icon="card"
              title="No subscriptions yet"
              text="Start one from the Billing tab of an organisation."
            >
              <Button href="/admin/orgs">Choose an organisation</Button>
            </EmptyState>
          }
          columns={[
            {
              key: "organisation",
              label: "Organisation",
              render: (s) => (
                <a href={`/admin/orgs/${s.organisationId}?tab=billing`}>{s.organisationName}</a>
              ),
            },
            { key: "plan", label: "Plan", render: (s) => `${planNames(s)}, ${seatText(s)}` },
            {
              key: "status",
              label: "Status",
              render: (s) => {
                const state = subscriptionState(s);
                return <Badge tone={state.tone}>{state.label}</Badge>;
              },
            },
            {
              key: "renews",
              label: "Renews or ends",
              render: (s) =>
                s.cancelAt || s.renewsAt ? ukDate((s.cancelAt ?? s.renewsAt)!) : "Not set",
            },
          ]}
        />
      </Card>
      <Card title="Plans" flush>
        <DataTable
          caption="Plans"
          url={p.url}
          rows={p.plans}
          empty={
            <EmptyState
              icon="list"
              title="No plans yet"
              text="Make a price in Stripe, then add it here."
            />
          }
          columns={[
            {
              key: "plan",
              label: "Plan",
              render: (plan) => <span class="strong">{plan.name}</span>,
            },
            { key: "tools", label: "Tools", render: toolNames },
            { key: "price", label: "Price", render: priceText },
            {
              key: "who",
              label: "Who can start it",
              render: (plan) =>
                plan.archived ? (
                  <Badge>No longer offered</Badge>
                ) : plan.selfServe ? (
                  <Badge tone="ok">Owners, by card</Badge>
                ) : (
                  <Badge tone="info">LifeSmart only</Badge>
                ),
            },
            {
              key: "menu",
              label: "",
              end: true,
              render: (plan) =>
                change ? (
                  <Menu label={`Actions for ${plan.name}`}>
                    {plan.archived ? null : (
                      <MenuItem
                        icon="users"
                        action={`/api/admin/billing/plans/${plan.id}`}
                        payload={{ selfServe: !plan.selfServe }}
                        done="Plan changed."
                      >
                        {plan.selfServe ? "LifeSmart only" : "Let owners buy it"}
                      </MenuItem>
                    )}
                    <MenuItem
                      icon={plan.archived ? "check" : "close"}
                      action={`/api/admin/billing/plans/${plan.id}`}
                      payload={{ archived: !plan.archived }}
                      done="Plan changed. Nobody who already has it is affected."
                    >
                      {plan.archived ? "Offer it again" : "Stop offering it"}
                    </MenuItem>
                  </Menu>
                ) : null,
            },
          ]}
        />
      </Card>
      {change ? (
        <Dialog
          id="add-plan"
          title="Add a plan"
          text="Make the product and its price in Stripe first."
        >
          <Form action="/api/admin/billing/plans" done="Plan added.">
            <Field name="name" label="Name" required attrs={{ maxlength: 80 }} />
            <Field
              name="priceId"
              label="Price from Stripe"
              placeholder="price_"
              hint="Copy the price's ID from its page in Stripe."
              required
            />
            <fieldset class="field">
              <legend>Tools it turns on</legend>
              {TENANT_TOOLS.map((tool) => (
                <Checkbox name={`tool-${tool.id}`} label={tool.name} />
              ))}
            </fieldset>
            <Choices
              name="perSeat"
              legend="How it is charged"
              value="seat"
              options={[
                { value: "seat", label: "For each seat" },
                { value: "all", label: "One price for everybody" },
              ]}
            />
            <Checkbox name="selfServe" label="Owners can start it themselves, by card" />
            <div class="form-actions">
              <Button type="submit" variant="primary">
                Add plan
              </Button>
            </div>
          </Form>
        </Dialog>
      ) : null}
    </AdminPage>
  );
}
