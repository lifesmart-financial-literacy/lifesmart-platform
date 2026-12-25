import type { KeyUse } from "../../keys";
import type { Delivery, Webhook } from "../../developer/webhooks";
import { MAX_ATTEMPTS, WEBHOOK_EVENTS } from "../../developer/webhooks";
import { plural, ukDate, ukTime } from "../../ui/format";
import {
  ActionButton,
  Badge,
  Button,
  Card,
  Checkbox,
  DataTable,
  Dialog,
  EmptyState,
  Field,
  Form,
  Note,
  Row,
  TextArea,
  Time,
} from "../../ui/kit";
import type { AdminBase } from "./frame";
import { AdminPage, SecretDialog } from "./frame";
import type { ApiKey } from "./platform";

const moment = (iso: string) => `${ukDate(iso)}, ${ukTime(iso)}`;

// ---- Webhooks

function WebhookFields({ webhook }: { webhook?: Webhook }) {
  return (
    <>
      <Field name="name" label="Name" required maxlength={80} value={webhook?.name} />
      <Field
        name="url"
        type="url"
        label="Address to send to"
        required
        value={webhook?.url}
        placeholder="https://app.lifesmartfinance.com/webhooks/accounts"
      />
      <fieldset class="field scroll-list" data-field="events">
        <legend class="label">Events</legend>
        {Object.entries(WEBHOOK_EVENTS).map(([type, label]) => (
          <Checkbox
            name="events"
            value={type}
            list
            label={label}
            hint={type}
            checked={webhook?.events.includes(type)}
          />
        ))}
        <p class="field-error" hidden />
      </fieldset>
    </>
  );
}

const WebhookBadge = ({ webhook: w }: { webhook: Webhook }) =>
  !w.enabled ? (
    <Badge>Off</Badge>
  ) : w.failed || w.waiting ? (
    <Badge tone="warn">{plural(w.failed + w.waiting, "problem", "problems")}</Badge>
  ) : (
    <Badge tone="ok">On</Badge>
  );

export function webhooksPage(p: AdminBase & { webhooks: Webhook[] }) {
  return (
    <AdminPage
      {...p}
      title="Webhooks"
      intro="Tell your apps straight away when an account or organisation changes."
      actions={
        <Button variant="primary" icon="plus" opens="new-webhook">
          New webhook
        </Button>
      }
    >
      {p.webhooks.length ? (
        <Card>
          <ul class="rows">
            {p.webhooks.map((w) => (
              <Row
                icon="link"
                href={`/admin/webhooks/${w.id}`}
                title={w.name}
                text={
                  <>
                    {new URL(w.url).host}, {plural(w.events.length, "event", "events")}
                    {w.lastAt ? (
                      <>
                        . Last sent <Time inline at={w.lastAt} />
                      </>
                    ) : null}
                  </>
                }
              >
                <WebhookBadge webhook={w} />
              </Row>
            ))}
          </ul>
        </Card>
      ) : (
        <Card>
          <EmptyState
            icon="link"
            title="No webhooks yet"
            text="Without one, apps only notice a change the next time someone signs in."
          >
            <Button opens="new-webhook">New webhook</Button>
          </EmptyState>
        </Card>
      )}
      <Dialog id="new-webhook" title="New webhook">
        <Form action="/api/admin/webhooks">
          <WebhookFields />
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Make webhook
            </Button>
          </div>
        </Form>
      </Dialog>
      <SecretDialog
        title="Copy the signing secret"
        text="This is the only time it is shown. The app uses it to check that a message came from us."
      />
    </AdminPage>
  );
}

const STATUS = {
  delivered: ["ok", "Delivered"],
  waiting: ["warn", "Waiting"],
  failed: ["danger", "Gave up"],
} as const;

export function webhookPage(p: AdminBase & { webhook: Webhook; deliveries: Delivery[] }) {
  const { webhook: w } = p;
  const base = `/api/admin/webhooks/${w.id}`;
  return (
    <AdminPage
      {...p}
      title={w.name}
      crumbs={[{ href: "/admin/webhooks", label: "Webhooks" }]}
      intro={
        <span class="cluster">
          {w.url}
          <WebhookBadge webhook={w} />
        </span>
      }
      actions={
        w.enabled ? (
          <ActionButton action={`${base}/test`} done="Sent." variant="primary">
            Send a test
          </ActionButton>
        ) : (
          <ActionButton action={`${base}/enable`} done="Webhook is on." variant="primary">
            Turn on
          </ActionButton>
        )
      }
    >
      <Card
        flush
        title="Deliveries"
        text={`We try ${MAX_ATTEMPTS} times over about two days, then email owners. Kept for 30 days.`}
      >
        <DataTable
          caption="Deliveries"
          url={p.url}
          rows={p.deliveries}
          empty={
            <EmptyState
              icon="mail"
              title="Nothing sent yet"
              text="Send a test to check it works."
            />
          }
          columns={[
            {
              key: "type",
              label: "Event",
              render: (d) => (
                <span class="cell-2">
                  <strong>{WEBHOOK_EVENTS[d.type as keyof typeof WEBHOOK_EVENTS] ?? "Test"}</strong>
                  <small>{d.type}</small>
                </span>
              ),
            },
            {
              key: "status",
              label: "Status",
              render: (d) => (
                <span class="cell-2">
                  <span>
                    <Badge tone={STATUS[d.status][0]}>{STATUS[d.status][1]}</Badge>
                  </span>
                  {d.error ? <small>{d.error}</small> : null}
                </span>
              ),
            },
            {
              key: "attempts",
              label: "Tries",
              render: (d) => (
                <span class="cell-2">
                  {d.attempts}
                  {d.nextAt && d.attempts ? <small>Next {moment(d.nextAt)}</small> : null}
                </span>
              ),
            },
            { key: "at", label: "Happened", render: (d) => <Time at={d.createdAt} /> },
            {
              key: "do",
              label: "",
              end: true,
              render: (d) => (
                <ActionButton
                  size="sm"
                  action={`${base}/deliveries/${d.id}/replay`}
                  label={`Send again: ${d.type}, ${moment(d.createdAt)}`}
                >
                  Send again
                </ActionButton>
              ),
            },
          ]}
        />
      </Card>
      <Card title="Settings">
        <Form action={base} done="Webhook saved." guard>
          <WebhookFields webhook={w} />
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Save changes
            </Button>
          </div>
        </Form>
      </Card>
      <Card
        title="Signing secret"
        text="The old one stops working straight away. Deliveries the app refuses in between are tried again."
      >
        <ActionButton
          action={`${base}/secret`}
          confirm={{
            title: "Replace the signing secret?",
            body: "The app will refuse our messages until it has the new one.",
            button: "Replace",
          }}
        >
          Replace secret
        </ActionButton>
      </Card>
      <Card title={w.enabled ? "Turn it off" : "Remove it"} danger>
        {w.enabled ? (
          <ActionButton
            variant="danger"
            action={`${base}/disable`}
            done="Webhook is off."
            confirm={{
              title: `Turn off ${w.name}?`,
              body: "Changes made while it is off are not sent later.",
              button: "Turn off",
              danger: true,
            }}
          >
            Turn off
          </ActionButton>
        ) : (
          <ActionButton
            variant="danger"
            action={`${base}/remove`}
            done="Webhook removed."
            confirm={{
              title: `Remove ${w.name}?`,
              body: "Its delivery history goes too. This cannot be undone.",
              button: "Remove",
              danger: true,
            }}
          >
            Remove
          </ActionButton>
        )}
      </Card>
      <SecretDialog
        title="Copy the new signing secret"
        text="This is the only time it is shown. Put it straight into the app's secret store."
      />
    </AdminPage>
  );
}

// ---- One API key

const OUTCOMES: Record<KeyUse["outcome"], string> = {
  ok: "Allowed",
  revoked: "Key revoked",
  expired: "Key expired",
  wrong_app: "Wrong app",
  network: "Wrong network",
  rate: "Too many requests",
};

/** The limits, shared by the new key form and the key's own page. */
export function KeyLimitFields({ apiKey }: { apiKey?: ApiKey }) {
  return (
    <>
      <Field
        name="expiresAt"
        type="date"
        label="Stops working after"
        optional
        value={apiKey?.expiresAt?.slice(0, 10)}
        hint="Owners get an email 14 and 3 days before."
      />
      <Field
        name="maxPerMinute"
        type="number"
        label="Most requests a minute"
        optional
        value={apiKey?.maxPerMinute}
        attrs={{ min: 1, max: 10000 }}
      />
      <TextArea
        name="networks"
        label="Only from these addresses"
        optional
        value={apiKey?.allowedNetworks.join("\n")}
        hint="One IP address or range on each line. Leave empty for anywhere."
      />
    </>
  );
}

export function keyPage(p: AdminBase & { apiKey: ApiKey; uses: KeyUse[] }) {
  const k = p.apiKey;
  return (
    <AdminPage
      {...p}
      narrow
      title={k.label}
      crumbs={[{ href: "/admin/keys", label: "API keys" }]}
      intro={`${k.app}, starts ${k.keyPrefix}. Made ${ukDate(k.createdAt)}${
        k.createdBy ? ` by ${k.createdBy}` : ""
      }.`}
    >
      {k.revokedAt ? (
        <Note>Revoked on {ukDate(k.revokedAt)}. It cannot be used again.</Note>
      ) : (
        <Card title="Limits">
          <Form action={`/api/admin/keys/${k.id}/limits`} done="Limits saved." guard>
            <KeyLimitFields apiKey={k} />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Save limits
              </Button>
            </div>
          </Form>
        </Card>
      )}
      <Card title="Latest use" text="The last 50 checks. Kept for 30 days." flush>
        <DataTable
          caption="Latest use"
          url={p.url}
          rows={p.uses}
          empty={
            <EmptyState
              icon="key"
              title="No use recorded"
              text="Apps that check keys with accounts show up here."
            />
          }
          columns={[
            { key: "at", label: "When", render: (u) => <Time at={u.at} /> },
            { key: "endpoint", label: "Request", render: (u) => u.endpoint ?? "Not given" },
            { key: "ip", label: "From", render: (u) => u.ip ?? "Not given" },
            {
              key: "outcome",
              label: "Result",
              render: (u) => (
                <Badge tone={u.outcome === "ok" ? "ok" : "danger"}>{OUTCOMES[u.outcome]}</Badge>
              ),
            },
          ]}
        />
      </Card>
    </AdminPage>
  );
}
