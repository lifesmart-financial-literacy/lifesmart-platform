import {
  ActionButton,
  Badge,
  Button,
  Card,
  DataTable,
  Dialog,
  EmptyState,
  Field,
  Form,
  Select,
  Time,
} from "../../../ui/kit";
import { type AdminBase, AdminPage, SecretDialog } from "../frame";
import { KeyLimitFields } from "../developer";
import { ukDate } from "../../../ui/format";

// ---- API keys

export interface ApiKey {
  id: string;
  app: string;
  label: string;
  scopes: string[];
  keyPrefix: string;
  createdBy: string | null;
  createdAt: string;
  lastUsedAt: string | null;
  expiresAt: string | null;
  revokedAt: string | null;
  status: string;
  allowedNetworks: string[];
  maxPerMinute: number | null;
}

export function keysPage(p: AdminBase & { keys: ApiKey[]; apps: string[] }) {
  const app = p.url.searchParams.get("app");
  return (
    <AdminPage
      {...p}
      title="API keys"
      intro="Keys that let LifeSmart's own services read data from each app."
      actions={
        <Button variant="primary" icon="plus" opens="new-key">
          New key
        </Button>
      }
    >
      <form class="toolbar" data-filter action="/admin/keys" method="get">
        <Select
          name="app"
          label="App"
          value={app}
          options={[
            { value: "", label: "Every app" },
            ...p.apps.map((a) => ({ value: a, label: a })),
          ]}
        />
      </form>
      <Card flush>
        <DataTable
          caption="API keys"
          url={p.url}
          rows={p.keys}
          empty={
            <EmptyState icon="key" title="No keys yet" text="Make one when a service needs it.">
              <Button opens="new-key">New key</Button>
            </EmptyState>
          }
          columns={[
            {
              key: "label",
              label: "Key",
              render: (k) => (
                <span class="cell-2">
                  <a href={`/admin/keys/${k.id}`}>{k.label}</a>
                  <small>
                    {k.app}, starts {k.keyPrefix}
                  </small>
                </span>
              ),
            },
            {
              key: "status",
              label: "Status",
              render: (k) =>
                k.revokedAt ? (
                  <Badge>Revoked</Badge>
                ) : k.expiresAt ? (
                  <Badge tone="warn">Ends {ukDate(k.expiresAt)}</Badge>
                ) : (
                  <Badge tone="ok">Active</Badge>
                ),
            },
            { key: "used", label: "Last used", render: (k) => <Time at={k.lastUsedAt} /> },
            {
              key: "made",
              label: "Made",
              render: (k) => (
                <span class="cell-2">
                  {ukDate(k.createdAt)}
                  {k.createdBy ? <small>{k.createdBy}</small> : null}
                </span>
              ),
            },
            {
              key: "do",
              label: "",
              end: true,
              render: (k) =>
                k.revokedAt ? null : (
                  <span class="cluster">
                    <ActionButton
                      size="sm"
                      action={`/api/admin/keys/${k.id}/rotate`}
                      label={`Replace ${k.label}`}
                    >
                      Replace
                    </ActionButton>
                    <ActionButton
                      size="sm"
                      variant="danger"
                      action={`/api/admin/keys/${k.id}/revoke`}
                      done="Key revoked."
                      label={`Revoke ${k.label}`}
                      confirm={{
                        title: `Revoke ${k.label}?`,
                        body: "Anything using it stops working straight away. This cannot be undone.",
                        button: "Revoke",
                        danger: true,
                      }}
                    >
                      Revoke
                    </ActionButton>
                  </span>
                ),
            },
          ]}
        />
      </Card>
      <Dialog id="new-key" title="New API key">
        <Form action="/api/admin/keys">
          <Select
            name="app"
            id="key-app"
            label="App"
            value={app || p.apps[0]}
            options={p.apps.map((a) => ({ value: a, label: a }))}
          />
          <Field
            name="label"
            label="What is it for?"
            required
            maxlength={80}
            placeholder="Weekly report"
          />
          <KeyLimitFields />
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Make key
            </Button>
          </div>
        </Form>
      </Dialog>
      <SecretDialog
        title="Copy your new key"
        text="This is the only time it is shown. A key you replaced keeps working for 24 hours."
      />
    </AdminPage>
  );
}
