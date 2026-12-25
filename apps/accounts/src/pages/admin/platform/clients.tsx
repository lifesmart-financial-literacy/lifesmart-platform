import {
  ActionButton,
  Badge,
  Button,
  Card,
  Checkbox,
  CopyText,
  DataTable,
  EmptyState,
  Field,
  Form,
  Select,
  TextArea,
  Time,
} from "../../../ui/kit";
import { type AdminBase, AdminPage, SecretDialog } from "../frame";
import type { Tool } from "../orgs";
import { moment } from "./shared";
import { plural } from "../../../ui/format";

// ---- Connected apps

export interface Client {
  clientId: string;
  name: string;
  disabled: boolean;
  redirectUris: string[];
  postLogoutUris: string[];
  backchannelLogoutUri: string | null;
  scopes: string[];
  askFirst: boolean;
  uri: string | null;
  description: string | null;
  toolId: string | null;
  launcher: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  oldSecretUntil: string | null;
  people: number;
  lastUsedAt: string | null;
}

export function clientsPage(p: AdminBase & { clients: Client[]; issuer: string }) {
  return (
    <AdminPage
      {...p}
      title="Connected apps"
      intro="Apps people sign in to with LifeSmart."
      actions={
        <Button variant="primary" icon="plus" href="/admin/clients/new">
          Connect an app
        </Button>
      }
    >
      <Card flush>
        <DataTable
          caption="Connected apps"
          url={p.url}
          rows={p.clients}
          empty={
            <EmptyState
              icon="apps"
              title="No apps connected"
              text="Connect one so people can use their LifeSmart account in it."
            >
              <Button href="/admin/clients/new">Connect an app</Button>
            </EmptyState>
          }
          columns={[
            {
              key: "name",
              label: "App",
              render: (x) => (
                <span class="cell-2">
                  <a href={`/admin/clients/${x.clientId}`}>{x.name}</a>
                  <small>{x.clientId}</small>
                </span>
              ),
            },
            {
              key: "status",
              label: "Status",
              render: (x) => (
                <Badge tone={x.disabled ? "neutral" : "ok"}>{x.disabled ? "Off" : "On"}</Badge>
              ),
            },
            { key: "people", label: "People", render: (x) => <span class="num">{x.people}</span> },
            { key: "used", label: "Last used", render: (x) => <Time at={x.lastUsedAt} /> },
          ]}
        />
      </Card>
      <Card title="For developers" text="Apps read everything else from this address.">
        <CopyText
          value={`${p.issuer}/.well-known/openid-configuration`}
          label="the discovery address"
        />
      </Card>
    </AdminPage>
  );
}

const SCOPES: [string, string, string][] = [
  ["profile", "Name and picture", "Also their job details and organisation."],
  ["email", "Email address", "Needed to match an account that already exists."],
  ["permissions", "Permissions", "What they may do, so the app can show the right tools."],
  ["offline_access", "Stay signed in", "Lets the app renew access without asking again."],
];

function ClientFields({ client, tools }: { client?: Client; tools: Tool[] }) {
  const lines = (list?: string[]) => (list ?? []).join("\n");
  return (
    <>
      <Card title="About it">
        <div class="form">
          <Field name="name" label="Name" value={client?.name} required maxlength={80} />
          {client ? null : (
            <Field
              name="clientId"
              label="App id"
              required
              maxlength={49}
              placeholder="networth"
              hint="Lowercase letters, numbers and hyphens. It cannot be changed later."
            />
          )}
          <Field
            name="description"
            label="Description"
            value={client?.description}
            optional
            maxlength={200}
          />
          <Field
            name="uri"
            type="url"
            label="Address people open"
            value={client?.uri}
            optional
            placeholder="https://app.example.com"
          />
          <Select
            name="toolId"
            label="Which tool it is"
            value={client?.toolId}
            hint="People outside LifeSmart can open it when their organisation has this tool."
            options={[
              { value: "", label: "None, everyone can open it" },
              ...tools.map((t) => ({ value: t.id, label: t.name })),
            ]}
          />
          <Checkbox
            name="launcher"
            label="Show it on the home page"
            checked={client?.launcher ?? true}
          />
        </div>
      </Card>
      <Card title="Where it may send people" text="One full address on each line.">
        <div class="form">
          <TextArea
            name="redirectUris"
            label="After signing in"
            required
            value={lines(client?.redirectUris)}
            placeholder="https://app.example.com/api/auth/callback/lifesmart"
          />
          <TextArea
            name="postLogoutUris"
            label="After signing out"
            optional
            value={lines(client?.postLogoutUris)}
          />
          <Field
            name="backchannelLogoutUri"
            type="url"
            label="Tell the app when someone signs out"
            optional
            value={client?.backchannelLogoutUri}
            hint="LifeSmart calls this address so the app can end its session too."
          />
        </div>
      </Card>
      <Card title="What it can see">
        <div class="stack-sm">
          {SCOPES.map(([value, label, hint]) => (
            <Checkbox
              name="scopes"
              value={value}
              list
              label={label}
              hint={hint}
              checked={client ? client.scopes.includes(value) : true}
            />
          ))}
          <Checkbox
            name="askFirst"
            label="Ask each person first"
            hint="Turn this on for apps LifeSmart does not run."
            checked={client?.askFirst ?? false}
          />
        </div>
      </Card>
    </>
  );
}

export function clientNewPage(p: AdminBase & { tools: Tool[] }) {
  return (
    <AdminPage
      {...p}
      narrow
      title="Connect an app"
      crumbs={[{ href: "/admin/clients", label: "Connected apps" }]}
    >
      <Form action="/api/admin/clients" guard>
        <ClientFields tools={p.tools} />
        <div class="form-actions">
          <Button variant="primary" size="lg" type="submit">
            Connect app
          </Button>
          <Button href="/admin/clients" size="lg">
            Cancel
          </Button>
        </div>
      </Form>
      <SecretDialog
        title="Copy the app's secret"
        text="This is the only time it is shown. Put it straight into the app's secret store."
      />
    </AdminPage>
  );
}

export function clientPage(p: AdminBase & { client: Client; tools: Tool[] }) {
  const { client } = p;
  const base = `/api/admin/clients/${client.clientId}`;
  return (
    <AdminPage
      {...p}
      narrow
      title={client.name}
      crumbs={[{ href: "/admin/clients", label: "Connected apps" }]}
      intro={
        <span class="cluster">
          {client.clientId}
          <Badge tone={client.disabled ? "neutral" : "ok"}>{client.disabled ? "Off" : "On"}</Badge>
          <span>
            {plural(client.people, "person", "people")}
            {client.lastUsedAt ? (
              <>
                , last used <Time inline at={client.lastUsedAt} />
              </>
            ) : null}
          </span>
        </span>
      }
    >
      <Form action={base} done="App saved." guard>
        <ClientFields client={client} tools={p.tools} />
        <div class="form-actions">
          <Button variant="primary" type="submit">
            Save changes
          </Button>
        </div>
      </Form>
      <Card
        title="Secret"
        text={
          client.oldSecretUntil
            ? `The old secret still works until ${moment(client.oldSecretUntil)}.`
            : "Replacing it gives you 24 hours to update the app before the old one stops."
        }
      >
        <div class="cluster">
          <ActionButton action={`${base}/secret`}>Replace secret</ActionButton>
          <ActionButton
            variant="danger"
            action={`${base}/secret`}
            payload={{ now: true }}
            confirm={{
              title: "Stop the old secret now?",
              body: "Nobody can sign in to this app until it has the new secret. Do this if the old one has leaked.",
              button: "Replace now",
              danger: true,
            }}
          >
            It has leaked
          </ActionButton>
        </div>
      </Card>
      <Card title={client.disabled ? "Turn it back on" : "Turn it off"} danger={!client.disabled}>
        <div class="cluster">
          {client.disabled ? (
            <>
              <ActionButton action={`${base}/enable`} done={`${client.name} is on.`}>
                Turn on
              </ActionButton>
              <ActionButton
                variant="danger"
                action={`${base}/remove`}
                done={`${client.name} removed.`}
                confirm={{
                  title: `Remove ${client.name}?`,
                  body: "Its settings and secret are deleted. This cannot be undone.",
                  button: "Remove for good",
                  danger: true,
                }}
              >
                Remove for good
              </ActionButton>
            </>
          ) : (
            <ActionButton
              variant="danger"
              action={`${base}/disable`}
              done={`${client.name} is off.`}
              confirm={{
                title: `Turn off ${client.name}?`,
                body: "Nobody can sign in to it until you turn it back on.",
                button: "Turn off",
                danger: true,
              }}
            >
              Turn off
            </ActionButton>
          )}
        </div>
      </Card>
      <SecretDialog
        title="Copy the new secret"
        text="This is the only time it is shown. Put it straight into the app's secret store."
      />
    </AdminPage>
  );
}
