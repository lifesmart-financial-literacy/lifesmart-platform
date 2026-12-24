import type { Insights } from "../../admin/insights";
import type { Wording } from "../../email-wording";
import type { Flag, Maintenance, Notice } from "../../platform";
import { ACCESS_LEVELS } from "../../rbac";
import { plural, ukDate, ukTime } from "../../ui/format";
import {
  ActionButton,
  Badge,
  Button,
  Card,
  Checkbox,
  Choices,
  CopyText,
  DataTable,
  Dialog,
  EmptyState,
  Field,
  Form,
  Note,
  Row,
  Select,
  Stats,
  Tabs,
  TextArea,
  Time,
} from "../../ui/kit";
import { BarChart, BarList } from "./charts";
import { KeyLimitFields } from "./developer";
import type { AdminBase } from "./frame";
import { AdminPage, ExportButton, SecretDialog } from "./frame";
import type { Tool } from "./orgs";

type OrgOption = { id: string; name: string };
const moment = (iso: string) => `${ukDate(iso)}, ${ukTime(iso)}`;

// ---- Insights

const METHOD_NAMES: Record<string, string> = {
  password: "Password",
  google: "Google",
  passkey: "Passkey",
  authenticator: "Password and authenticator",
  "backup code": "Password and backup code",
};
const REASON_NAMES: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Wrong email or password",
  INVALID_CODE: "Wrong code",
  INVALID_BACKUP_CODE: "Wrong backup code",
  BANNED_USER: "Account disabled",
  EMAIL_NOT_VERIFIED: "Email not confirmed",
  MAINTENANCE: "Maintenance",
};
const percent = (part: number, whole: number) =>
  whole ? `${Math.round((part / whole) * 100)}%` : "0%";

export function insightsPage(p: AdminBase & { data: Insights }) {
  const d = p.data;
  const signIns = d.daily.reduce((n, x) => n + x.signIns, 0);
  const failed = d.daily.reduce((n, x) => n + x.failed, 0);
  const busiest = Math.max(0, ...d.daily.map((x) => x.people));
  const a = d.adoption;
  return (
    <AdminPage
      {...p}
      title="Insights"
      intro="How people use their LifeSmart accounts."
      actions={
        <ExportButton action={`/api/admin/insights/export?days=${d.days}`}>Export</ExportButton>
      }
    >
      <Tabs
        label="Period"
        items={[7, 30, 90].map((days) => ({
          href: `/admin/insights?days=${days}`,
          label: `${days} days`,
          current: days === d.days,
        }))}
      />
      <Stats
        items={[
          { label: "Sign-ins", value: signIns },
          { label: "Most people in a day", value: busiest },
          { label: "Failed sign-ins", value: failed },
          { label: "With a second step", value: percent(a.either, a.people) },
        ]}
      />
      <Card title="People signing in" text="Different people each day.">
        <BarChart
          label="People signing in each day"
          unit={["person", "people"]}
          bars={d.daily.map((x) => ({ at: x.day, value: x.people }))}
        />
      </Card>
      <Card title="Failed sign-ins" text="A sudden rise can mean someone is guessing passwords.">
        <BarChart
          label="Failed sign-ins each day"
          unit={["failed sign-in", "failed sign-ins"]}
          tone="danger"
          bars={d.daily.map((x) => ({ at: x.day, value: x.failed }))}
        />
      </Card>
      <div class="grid-2">
        <Card title="How people sign in">
          <BarList
            label="Sign-ins by method"
            rows={d.methods.map((m) => ({ name: METHOD_NAMES[m.name] ?? m.name, value: m.n }))}
          />
        </Card>
        <Card title="Why sign-ins fail">
          <BarList
            label="Failed sign-ins by reason"
            rows={d.reasons.map((r) => ({
              name: REASON_NAMES[r.name] ?? "Something else",
              value: r.n,
            }))}
          />
        </Card>
        <Card title="Second step" text={`Out of ${plural(a.people, "person", "people")}.`}>
          <BarList
            label="People with a second step"
            rows={[
              { name: "Authenticator app", value: a.authenticator, of: a.people },
              { name: "Passkey", value: a.passkey, of: a.people },
              { name: "Either", value: a.either, of: a.people },
            ].map((r) => ({ ...r, note: `${r.value} (${percent(r.value, a.people)})` }))}
          />
        </Card>
        <Card title="Invitations" text={`${d.invites.sent} sent in this period.`}>
          <BarList
            label="What happened to invitations"
            empty="None sent in this period."
            rows={
              d.invites.sent
                ? [
                    { name: "Accepted", value: d.invites.accepted, of: d.invites.sent },
                    { name: "Still waiting", value: d.invites.waiting, of: d.invites.sent },
                    { name: "Ran out", value: d.invites.expired, of: d.invites.sent },
                    { name: "Withdrawn", value: d.invites.revoked, of: d.invites.sent },
                  ]
                : []
            }
          />
        </Card>
        <Card title="Organisations" text="Members who signed in.">
          <BarList
            label="Active members by organisation"
            empty="No organisations yet."
            rows={d.organisations.map((o) => ({
              name: o.name,
              href: `/admin/orgs/${o.id}`,
              value: o.active,
              of: o.members,
              note: `${o.active} of ${o.members}`,
            }))}
          />
        </Card>
        <Card title="Apps opened">
          <BarList
            label="Sign-ins to each app"
            rows={d.apps.map((x) => ({ name: x.name, value: x.n }))}
          />
        </Card>
      </div>
    </AdminPage>
  );
}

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
            />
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
                , last used <Time at={client.lastUsedAt} />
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
            <EmptyState icon="key" title="No keys yet" text="Make one when a service needs it." />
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

// ---- Feature flags

const who = (f: Flag, orgs: OrgOption[]) => {
  if (!f.organisations.length && !f.levels.length && f.percentage === null) return "Everyone";
  return [
    ...f.organisations.map((id) => orgs.find((o) => o.id === id)?.name ?? "An organisation"),
    ...f.levels.map((l) => ACCESS_LEVELS[l as keyof typeof ACCESS_LEVELS]?.name ?? l),
    ...(f.percentage === null ? [] : [`${f.percentage}% of people`]),
  ].join(", ");
};

function FlagForm({ flag, orgs }: { flag?: Flag; orgs: OrgOption[] }) {
  const id = flag?.key ?? "new";
  return (
    <Form
      action="/api/admin/flags"
      payload={flag ? { key: flag.key } : { create: true, enabled: false }}
      done={flag ? "Flag saved." : "Flag made. It is off until you turn it on."}
    >
      {flag ? null : (
        <Field
          name="key"
          label="Name"
          required
          maxlength={60}
          placeholder="new-dashboard"
          hint="What the code asks for. Lowercase, with hyphens."
        />
      )}
      <Field
        name="description"
        id={`${id}-description`}
        label="What it does"
        value={flag?.description}
        required
        maxlength={300}
      />
      <Field
        name="percentage"
        id={`${id}-percentage`}
        type="number"
        label="Share of people, %"
        value={flag?.percentage}
        optional
        attrs={{ min: 0, max: 100 }}
        hint="The same people stay in as the number grows. Leave everything empty for everyone."
      />
      <fieldset class="field">
        <legend class="label">Access levels</legend>
        <div class="grid-2">
          {Object.entries(ACCESS_LEVELS).map(([value, level]) => (
            <Checkbox
              name="levels"
              value={value}
              list
              label={level.name}
              checked={flag?.levels.includes(value)}
            />
          ))}
        </div>
      </fieldset>
      {orgs.length ? (
        <fieldset class="field scroll-list">
          <legend class="label">Organisations</legend>
          {orgs.map((o) => (
            <Checkbox
              name="organisations"
              value={o.id}
              list
              label={o.name}
              checked={flag?.organisations.includes(o.id)}
            />
          ))}
        </fieldset>
      ) : null}
      <div class="form-actions">
        <Button variant="primary" type="submit">
          {flag ? "Save flag" : "Make flag"}
        </Button>
      </div>
    </Form>
  );
}

export function flagsPage(p: AdminBase & { flags: Flag[]; orgs: OrgOption[] }) {
  return (
    <AdminPage
      {...p}
      title="Feature flags"
      intro="Turn features on for some people first, without a deploy."
      actions={
        <Button variant="primary" icon="plus" opens="flag-new">
          New flag
        </Button>
      }
    >
      {p.flags.length ? (
        <Card flush>
          <ul class="rows">
            {p.flags.map((f) => (
              <Row
                wrap
                title={f.key}
                text={`${f.description}${/[.!?]$/.test(f.description) ? "" : "."} For: ${who(f, p.orgs)}`}
              >
                <Badge tone={f.enabled ? "ok" : "neutral"}>{f.enabled ? "On" : "Off"}</Badge>
                <ActionButton
                  size="sm"
                  action="/api/admin/flags"
                  payload={{ key: f.key, enabled: !f.enabled }}
                  done={`${f.key} is ${f.enabled ? "off" : "on"}.`}
                  label={`${f.enabled ? "Turn off" : "Turn on"} ${f.key}`}
                >
                  {f.enabled ? "Turn off" : "Turn on"}
                </ActionButton>
                <Button size="sm" opens={`flag-${f.key}`} label={`Edit ${f.key}`}>
                  Edit
                </Button>
                <ActionButton
                  size="sm"
                  variant="danger"
                  action="/api/admin/flags/remove"
                  payload={{ key: f.key }}
                  done={`${f.key} removed.`}
                  label={`Remove ${f.key}`}
                >
                  Remove
                </ActionButton>
              </Row>
            ))}
          </ul>
        </Card>
      ) : (
        <EmptyState
          icon="flag"
          title="No flags yet"
          text="Make one before you ship something risky."
        />
      )}
      <Dialog id="flag-new" title="New flag" wide>
        <FlagForm orgs={p.orgs} />
      </Dialog>
      {p.flags.map((f) => (
        <Dialog id={`flag-${f.key}`} title={f.key} wide>
          <FlagForm flag={f} orgs={p.orgs} />
        </Dialog>
      ))}
    </AdminPage>
  );
}

// ---- Notices and maintenance

export type NoticeRow = Notice & { organisation: string | null; createdBy: string | null };
const KINDS = { info: "Information", warning: "Warning", incident: "Incident" } as const;
const AUDIENCES = {
  everyone: "Everyone",
  "sign-in": "People signing in",
  "signed-in": "People who are signed in",
  staff: "Staff",
} as const;

export function noticesPage(
  p: AdminBase & { notices: NoticeRow[]; maintenance: Maintenance | null; orgs: OrgOption[] },
) {
  const now = Date.now();
  const state = (n: NoticeRow) =>
    n.endsAt && Date.parse(n.endsAt) <= now
      ? "past"
      : Date.parse(n.startsAt) > now
        ? "planned"
        : "live";
  const m = p.maintenance;
  const on = m && (!m.endsAt || Date.parse(m.endsAt) > now) ? m : null;
  return (
    <AdminPage
      {...p}
      title="Notices"
      intro="Tell people about problems and planned work, on every page."
      actions={
        <Button variant="primary" icon="plus" opens="new-notice">
          New notice
        </Button>
      }
    >
      <Card
        title="Maintenance mode"
        text="Only staff can sign in, and everyone sees why. People already signed in are not affected."
        aside={
          on ? (
            <Badge tone="danger">{Date.parse(on.startsAt) > now ? "Planned" : "On"}</Badge>
          ) : (
            <Badge>Off</Badge>
          )
        }
      >
        {on ? (
          <>
            <p>{on.message}</p>
            <p class="muted">
              From {moment(on.startsAt)}{" "}
              {on.endsAt ? `until ${moment(on.endsAt)}` : "until you end it"}
            </p>
            <ActionButton
              variant="primary"
              action="/api/admin/maintenance"
              payload={{ on: false }}
              done="Everyone can sign in again."
            >
              End maintenance
            </ActionButton>
          </>
        ) : (
          <Button opens="maintenance">Start or plan maintenance</Button>
        )}
      </Card>
      <Card title="Notices">
        {p.notices.length ? (
          <ul class="rows">
            {p.notices.map((n) => {
              const s = state(n);
              return (
                <Row
                  wrap
                  icon={n.kind === "info" ? "info" : "alert"}
                  title={n.message}
                  text={[
                    KINDS[n.kind],
                    n.organisation ?? AUDIENCES[n.audience],
                    `from ${moment(n.startsAt)}`,
                    n.endsAt ? `to ${moment(n.endsAt)}` : "no end",
                  ].join(", ")}
                >
                  <Badge tone={s === "live" ? "ok" : s === "planned" ? "info" : "neutral"}>
                    {s === "live" ? "Showing" : s === "planned" ? "Planned" : "Ended"}
                  </Badge>
                  {s === "past" ? null : (
                    <ActionButton
                      size="sm"
                      action={`/api/admin/notices/${n.id}/end`}
                      done="Notice taken down."
                      label={`Take down: ${n.message}`}
                    >
                      Take down
                    </ActionButton>
                  )}
                </Row>
              );
            })}
          </ul>
        ) : (
          <EmptyState icon="bell" title="No notices" text="Pages show nothing extra." />
        )}
      </Card>
      <Dialog id="new-notice" title="New notice">
        <Form action="/api/admin/notices" done="Notice published.">
          <TextArea name="message" label="Message" required maxlength={300} />
          <Choices
            name="kind"
            legend="Kind"
            value="info"
            options={Object.entries(KINDS).map(([value, label]) => ({ value, label }))}
          />
          <Select
            name="audience"
            label="Who sees it"
            value="everyone"
            options={Object.entries(AUDIENCES).map(([value, label]) => ({ value, label }))}
          />
          <Select
            name="organisationId"
            label="Only one organisation"
            optional
            options={[
              { value: "", label: "All of them" },
              ...p.orgs.map((o) => ({ value: o.id, label: o.name })),
            ]}
          />
          <Field name="link" type="url" label="Link" optional placeholder="https://" />
          <When prefix="notice" />
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Publish notice
            </Button>
          </div>
        </Form>
      </Dialog>
      <Dialog
        id="maintenance"
        title="Maintenance mode"
        text="From this moment only staff can sign in."
      >
        <Form
          action="/api/admin/maintenance"
          done="Maintenance mode saved."
          confirm={{
            title: "Stop people signing in?",
            body: "Schools and businesses cannot sign in until this ends.",
            button: "Start maintenance",
            danger: true,
          }}
        >
          <TextArea
            name="message"
            id="maintenance-message"
            label="What people will read"
            required
            maxlength={300}
            value="LifeSmart is being updated. You can sign in again soon."
          />
          <When prefix="maintenance" />
          <div class="form-actions">
            <Button variant="danger-solid" type="submit">
              Start maintenance
            </Button>
          </div>
        </Form>
      </Dialog>
    </AdminPage>
  );
}

const When = ({ prefix }: { prefix: string }) => (
  <div class="grid-2">
    <Field
      name="startsAt"
      id={`${prefix}-starts`}
      type="datetime-local"
      label="Starts"
      optional
      hint="Empty means now."
    />
    <Field
      name="endsAt"
      id={`${prefix}-ends`}
      type="datetime-local"
      label="Ends"
      optional
      hint="Empty means until you end it."
    />
  </div>
);

// ---- Email wording

export interface TemplateRow {
  id: string;
  title: string;
  when: string;
  subject: string;
  edited: boolean;
}
export interface TemplateFull {
  id: string;
  title: string;
  when: string;
  variables: string[];
  sample: Record<string, string>;
  words: Wording;
  edited: boolean;
  original: Wording;
  history: { id: string; content: Wording | null; by: string | null; at: string }[];
}

export function templatesPage(p: AdminBase & { templates: TemplateRow[] }) {
  return (
    <AdminPage {...p} title="Email wording" intro="The words in every email LifeSmart sends.">
      <Note>
        The welcome email has its own settings under <a href="/admin/onboarding">Onboarding</a>.
      </Note>
      <Card flush>
        <ul class="rows">
          {p.templates.map((t) => (
            <Row icon="mail" title={t.title} text={`${t.when}.`} href={`/admin/templates/${t.id}`}>
              {t.edited ? <Badge tone="info">Edited</Badge> : null}
            </Row>
          ))}
        </ul>
      </Card>
    </AdminPage>
  );
}

export function templatePage(
  p: AdminBase & { template: TemplateFull; orgs: OrgOption[]; org: OrgOption | null },
) {
  const { template: t, org } = p;
  const base = `/api/admin/templates/${t.id}`;
  return (
    <AdminPage
      {...p}
      title={t.title}
      intro={`Sent when: ${t.when.replace(/^./, (ch) => ch.toLowerCase())}.`}
      crumbs={[{ href: "/admin/templates", label: "Email wording" }]}
    >
      <form class="toolbar" data-filter action={`/admin/templates/${t.id}`} method="get">
        <Select
          name="org"
          label="Wording for"
          value={org?.id}
          options={[
            { value: "", label: "Everyone" },
            ...p.orgs.map((o) => ({ value: o.id, label: o.name })),
          ]}
        />
      </form>
      <div class="editor">
        <Card title={org ? `Wording for ${org.name}` : "Wording"}>
          <Form
            id="wording"
            action={base}
            payload={{ organisationId: org?.id ?? null }}
            done="Wording saved."
            attrs={{ "data-preview": `${base}/preview` }}
            guard
          >
            <Field
              name="subject"
              label="Subject"
              value={t.words.subject}
              required
              maxlength={150}
            />
            <Field
              name="heading"
              label="Heading"
              value={t.words.heading}
              required
              maxlength={150}
            />
            <TextArea name="body" label="Message" value={t.words.body} required maxlength={2000} />
            <Field name="button" label="Button" value={t.words.button} required maxlength={40} />
            {t.variables.length ? (
              <p class="hint">
                Filled in when it is sent:{" "}
                {t.variables.map((v, i) => (
                  <>
                    {i ? ", " : null}
                    <code>{`{{${v}}}`}</code>
                  </>
                ))}
              </p>
            ) : null}
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Save wording
              </Button>
              <Button attrs={{ "data-test-send": `${base}/test`, form: "wording" }}>
                Send me a test
              </Button>
              {t.edited ? (
                <ActionButton
                  variant="quiet"
                  action={base}
                  payload={{ reset: true, organisationId: org?.id ?? null }}
                  done="Back to the original."
                >
                  Use the original
                </ActionButton>
              ) : null}
            </div>
          </Form>
        </Card>
        <Card title="Preview" text="With made-up details.">
          <div class="cluster" role="group" aria-label="Preview as">
            {(["Computer", "Phone", "Text only"] as const).map((name, i) => (
              <Button
                size="sm"
                attrs={{
                  "data-preview-as": ["wide", "phone", "text"][i],
                  "aria-pressed": i === 0 ? "true" : "false",
                }}
              >
                {name}
              </Button>
            ))}
          </div>
          <p class="strong" data-preview-subject />
          <iframe
            class="mail-preview"
            title="Email preview"
            sandbox=""
            data-preview-frame
            data-as="wide"
          />
          <pre class="mail-text" data-preview-text hidden />
        </Card>
      </div>
      {t.history.length ? (
        <Card title="Earlier versions">
          <ul class="rows">
            {t.history.map((h, i) => (
              <Row title={h.content ? h.content.subject : "The original"} text={h.by ?? "Unknown"}>
                <Time at={h.at} />
                {i === 0 ? (
                  <Badge tone="ok">In use</Badge>
                ) : (
                  <ActionButton
                    size="sm"
                    action={base}
                    payload={{
                      ...(h.content ?? { reset: true }),
                      organisationId: org?.id ?? null,
                    }}
                    done="That version is back in use."
                    label={`Use the version from ${moment(h.at)}`}
                  >
                    Use this
                  </ActionButton>
                )}
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
    </AdminPage>
  );
}
