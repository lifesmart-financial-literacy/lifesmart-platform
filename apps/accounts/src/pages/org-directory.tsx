import type { Child } from "hono/jsx";
import { addressesFor, type Connection } from "../orgs/connections";
import {
  type Changes,
  type DirectoryView,
  type DirectorySource,
  SKIPPED,
  SOURCES,
} from "../orgs/directory";
import { plural, ukDate } from "../ui/format";
import {
  ActionButton,
  Badge,
  Button,
  Card,
  Choices,
  CopyText,
  Dialog,
  EmptyState,
  Facts,
  Field,
  Form,
  Note,
  Row,
  Select,
  TextArea,
  Time,
} from "../ui/kit";
import { SecretDialog } from "./admin/frame";
import { type Group, type OrgBase, OrgPage } from "./org";

const DOCS =
  "https://github.com/lifesmart-financial-literacy/lifesmart-platform/blob/main/docs/ORGANISATION-SIGN-IN.md";

// ---- Single sign-on

export function signOnPage(
  p: OrgBase & {
    connection: Connection | null;
    kind: "oidc" | "saml";
    certificateEnds: Date | null;
    origin: string;
    tried: boolean;
  },
) {
  const { portal, connection } = p;
  const api = `/api/orgs/${portal.org.id}`;
  const base = `/org/${portal.org.slug}`;
  const proven = portal.org.domains.filter((d) => d.verifiedAt).map((d) => d.domain);
  const required = portal.settings.security.sso;
  const use = !connection?.enabled ? "off" : required ? "require" : "offer";
  return (
    <OrgPage
      {...p}
      narrow
      title="Single sign-on"
      intro="Let your people sign in with the account they already have with you."
    >
      {p.tried && connection?.lastOkAt ? (
        <Note tone="ok" role="status">
          It works. You are signed in through your own provider. Choose who uses it below.
        </Note>
      ) : null}
      {proven.length ? null : (
        <Note tone="warn">
          First <a href={`${base}/domains`}>prove a domain</a>, so we know which addresses are
          yours.
        </Note>
      )}
      {!portal.owner ? (
        <Card title="Now">
          <Facts items={connectionFacts(connection, use, p.certificateEnds)} />
          <p class="muted">Only an owner can change this.</p>
        </Card>
      ) : connection ? (
        <>
          <ProviderCard connection={connection} origin={p.origin} />
          <Card
            title="Use it"
            aside={
              <Badge tone={connection.enabled ? "ok" : "warn"}>
                {connection.enabled ? "On" : "Off"}
              </Badge>
            }
          >
            <Facts items={connectionFacts(connection, use, p.certificateEnds)} />
            <div class="form-actions">
              <ActionButton
                action={`${api}/connection/try`}
                variant={connection.lastOkAt ? "default" : "primary"}
                disabled={!proven.length}
              >
                Try it now
              </ActionButton>
            </div>
            <Form
              action={`${api}/connection/use`}
              done="Saved."
              guard
              confirm={{
                title: "Change how people sign in?",
                body: "It applies the next time each person signs in.",
                button: "Save",
              }}
            >
              <Choices
                name="use"
                legend="Who signs in this way"
                value={use}
                options={[
                  { value: "off", label: "Nobody yet" },
                  { value: "offer", label: "Anyone who wants to", disabled: !connection.lastOkAt },
                  {
                    value: "require",
                    label: "Everyone except owners",
                    disabled: !connection.lastOkAt,
                  },
                ]}
                hint={
                  connection.lastOkAt
                    ? "Owners can always use another way, so you can get in if your provider breaks. Passkeys keep working."
                    : "Try it first to turn the others on."
                }
              />
              <div class="form-actions">
                <Button type="submit">Save</Button>
              </div>
            </Form>
          </Card>
          <Card title="Provider details">
            <ConnectionForm api={api} kind={connection.kind} connection={connection} />
          </Card>
          <Card
            title="Stop using it"
            text="People go back to a password, Google or a passkey. Their accounts stay."
          >
            <ActionButton
              variant="danger"
              action={`${api}/connection/remove`}
              done="Single sign-on removed."
              confirm={{
                title: "Remove single sign-on?",
                body: "Anyone without a password will have to reset it to get in.",
                button: "Remove",
                danger: true,
              }}
            >
              Remove single sign-on
            </ActionButton>
          </Card>
        </>
      ) : (
        <Card
          title={p.kind === "saml" ? "Connect with SAML" : "Connect with OpenID Connect"}
          text={
            <>
              Works with Microsoft Entra ID, Google Workspace, Okta and others.{" "}
              <a href={DOCS} target="_blank" rel="noopener">
                Step by step
              </a>
              .
            </>
          }
        >
          <ConnectionForm api={api} kind={p.kind} />
          <p class="muted">
            {p.kind === "saml" ? (
              <a href={`${base}/sign-on`}>Use OpenID Connect instead</a>
            ) : (
              <a href={`${base}/sign-on?kind=saml`}>Use SAML instead</a>
            )}
          </p>
        </Card>
      )}
    </OrgPage>
  );
}

function connectionFacts(
  connection: Connection | null,
  use: "off" | "offer" | "require",
  ends: Date | null,
): [string, Child][] {
  if (!connection) return [["Single sign-on", "Not set up"]];
  const soon = ends && ends.getTime() - Date.now() < 30 * 86_400_000;
  return [
    ["For", connection.domains.join(", ") || "No proven domain"],
    [
      "Used by",
      { off: "Nobody yet", offer: "Anyone who wants to", require: "Everyone except owners" }[use],
    ],
    ["Last sign-in", <Time at={connection.lastOkAt} />],
    ...(ends
      ? ([
          [
            "Certificate ends",
            <>
              {ukDate(ends)} {soon ? <Badge tone="warn">Replace it soon</Badge> : null}
            </>,
          ],
        ] as [string, Child][])
      : []),
    ...(connection.lastError
      ? ([
          [
            "Last problem",
            <>
              {connection.lastError} (<Time at={connection.lastErrorAt} />)
            </>,
          ],
        ] as [string, Child][])
      : []),
  ];
}

/** What to type into the provider's own settings. */
function ProviderCard({ connection, origin }: { connection: Connection; origin: string }) {
  const at = addressesFor({ ACCOUNTS_URL: origin }, connection.id);
  return (
    <Card title="Give these to your provider" text="Paste them where it asks about the app.">
      <Facts
        items={
          connection.kind === "oidc"
            ? [["Redirect address", <CopyText value={at.redirect} label="the redirect address" />]]
            : [
                [
                  "All in one file",
                  <a href={at.entityId} target="_blank" rel="noopener">
                    Our metadata
                  </a>,
                ],
                ["Reply address (ACS)", <CopyText value={at.acs} label="the reply address" />],
                ["Identifier (entity ID)", <CopyText value={at.entityId} label="the identifier" />],
              ]
        }
      />
    </Card>
  );
}

function ConnectionForm(props: { api: string; kind: "oidc" | "saml"; connection?: Connection }) {
  const { kind, connection } = props;
  const config = connection?.config;
  return (
    <Form
      action={`${props.api}/connection`}
      payload={{ kind }}
      done={
        connection ? "Provider details saved." : "Connected. Now give your provider our addresses."
      }
      guard={Boolean(connection)}
    >
      {kind === "oidc" ? (
        <>
          <Field
            name="issuer"
            label="Issuer"
            type="url"
            required
            value={connection?.issuer}
            placeholder="https://login.microsoftonline.com/your-tenant-id/v2.0"
            hint="Google Workspace is https://accounts.google.com."
          />
          <Field name="clientId" label="Client ID" required value={config?.clientId} />
          <Field
            name="clientSecret"
            label="Client secret"
            type="password"
            autocomplete="off"
            required={!connection}
            optional={Boolean(connection)}
            hint={connection ? "Leave empty to keep the one you have." : undefined}
          />
        </>
      ) : (
        <TextArea
          name="metadata"
          label="Metadata"
          required={!connection}
          optional={Boolean(connection)}
          placeholder="<EntityDescriptor …>"
          hint={
            connection
              ? "Paste a new file when your certificate changes. It can hold the old and new ones together. Leave empty to keep the one you have."
              : "Paste the whole federation metadata file from your provider."
          }
        />
      )}
      <details>
        <summary>Names of the details your provider sends</summary>
        <div class="form">
          <Field
            name="emailClaim"
            label="Email"
            optional
            value={config?.emailClaim}
            placeholder={kind === "oidc" ? "email" : "The usual one for your provider"}
          />
          <Field
            name="nameClaim"
            label="Name"
            optional
            value={config?.nameClaim}
            placeholder={kind === "oidc" ? "name" : "The usual one for your provider"}
          />
        </div>
      </details>
      <div class="form-actions">
        <Button type="submit" variant={connection ? "default" : "primary"}>
          {connection ? "Save details" : "Connect"}
        </Button>
      </div>
    </Form>
  );
}

// ---- Directory

const PULLS: Exclude<DirectorySource, "scim">[] = ["microsoft", "google", "wonde"];
const isPull = (text: string | null): text is (typeof PULLS)[number] =>
  PULLS.some((source) => source === text);

const ABOUT: Record<DirectorySource, string> = {
  scim: "Entra ID, Okta and others tell us the moment someone joins or leaves.",
  microsoft: "We read the groups you choose once a day.",
  google: "We read the groups you choose once a day.",
  wonde: "We read your school's staff list once a day from SIMS, Arbor, Bromcom and others.",
};

export function directoryPage(
  p: OrgBase & { directory: DirectoryView | null; groups: Group[]; choice: string | null },
) {
  const { portal, directory } = p;
  const api = `/api/orgs/${portal.org.id}`;
  const base = `/org/${portal.org.slug}/directory`;
  const waiting = directory?.runs.find((r) => r.status === "waiting");
  const proven = portal.org.domains.some((d) => d.verifiedAt);
  return (
    <OrgPage
      {...p}
      narrow
      title="Directory"
      intro="Keep the people here in step with a list you already look after."
    >
      <SecretDialog
        title="Copy your token now"
        text="Paste it into your provider. We cannot show it again, but you can always make another."
      />
      {proven ? null : (
        <Note tone="warn">
          First <a href={`/org/${portal.org.slug}/domains`}>prove a domain</a>. We only add people
          whose address is at one of yours.
        </Note>
      )}
      {!directory ? (
        !portal.owner ? (
          <EmptyState icon="users" title="No list connected" text="An owner can connect one." />
        ) : isPull(p.choice) ? (
          <Card title={SOURCES[p.choice]} text={ABOUT[p.choice]}>
            <SourceForm api={api} source={p.choice} />
            <p class="muted">
              <a href={base}>Choose something else</a>
            </p>
          </Card>
        ) : (
          <Card title="Where is your list?">
            <ul class="rows">
              {PULLS.map((source) => (
                <Row title={SOURCES[source]} text={ABOUT[source]} href={`${base}?from=${source}`} />
              ))}
              <Row title="Another provider (SCIM)" text={ABOUT.scim} wrap>
                <ActionButton size="sm" action={`${api}/directory`} payload={{ source: "scim" }}>
                  Connect with SCIM
                </ActionButton>
              </Row>
            </ul>
          </Card>
        )
      ) : (
        <>
          {waiting ? <Waiting api={api} run={waiting} owner={portal.owner} /> : null}
          <Card
            title={SOURCES[directory.source]}
            text={ABOUT[directory.source]}
            aside={
              <Badge tone={directory.lastError ? "danger" : directory.automatic ? "ok" : "warn"}>
                {directory.lastError ? "Not working" : directory.automatic ? "On" : "Not started"}
              </Badge>
            }
          >
            {directory.lastError ? <Note tone="danger">{directory.lastError}</Note> : null}
            <Facts
              items={[
                ["People on the list", String(directory.people)],
                [
                  directory.source === "scim" ? "Last heard from" : "Last read",
                  <Time at={directory.lastSyncAt} />,
                ],
                ...(directory.source === "scim"
                  ? ([
                      [
                        "Address",
                        <CopyText
                          value={new URL("/api/scim/v2", p.site.origin).toString()}
                          label="the SCIM address"
                        />,
                      ],
                    ] as [string, Child][])
                  : []),
              ]}
            />
            <div class="form-actions">
              {directory.source !== "scim" ? (
                portal.manage ? (
                  <ActionButton
                    action={`${api}/directory/read`}
                    done="Read. The changes are above."
                  >
                    Read it now
                  </ActionButton>
                ) : null
              ) : portal.owner ? (
                <ActionButton
                  action={`${api}/directory`}
                  payload={{ source: "scim" }}
                  confirm={{
                    title: "Make a new token?",
                    body: "The one your provider has now stops working straight away.",
                    button: "Make a new token",
                  }}
                >
                  Make a new token
                </ActionButton>
              ) : null}
            </div>
          </Card>
          <GroupsCard {...p} directory={directory} api={api} />
          {portal.owner && directory.source !== "scim" ? (
            <Card title="Connection">
              <SourceForm api={api} source={directory.source} directory={directory} />
            </Card>
          ) : null}
          <Card title="What changed">
            {directory.runs.some((r) => r.status !== "waiting") ? (
              <ul class="rows">
                {directory.runs
                  .filter((r) => r.status !== "waiting")
                  .map((run) => (
                    <Row title={runTitle(run)} text={run.message ?? changeLine(run.changes)}>
                      <Time at={run.at} />
                    </Row>
                  ))}
              </ul>
            ) : (
              <p class="muted">Nothing yet.</p>
            )}
          </Card>
          {portal.owner ? (
            <Card
              title="Disconnect"
              text="Everyone here now stays. From then on you add and remove people yourself."
            >
              <ActionButton
                variant="danger"
                action={`${api}/directory/remove`}
                done="Disconnected."
                confirm={{
                  title: "Disconnect your list?",
                  body: "People who leave your list will no longer be removed from here.",
                  button: "Disconnect",
                  danger: true,
                }}
              >
                Disconnect
              </ActionButton>
            </Card>
          ) : null}
        </>
      )}
    </OrgPage>
  );
}

type Run = DirectoryView["runs"][number];
const runTitle = (run: Run) =>
  ({ done: "Updated", failed: "Could not read the list", dropped: "Not used", waiting: "Waiting" })[
    run.status
  ];

function changeLine(c: Partial<Changes>): string {
  const parts = [
    c.add?.length ? `${plural(c.add.length, "person", "people")} added` : null,
    c.remove?.length ? `${plural(c.remove.length, "person", "people")} removed` : null,
    c.toAdmin?.length ? `${plural(c.toAdmin.length, "person", "people")} made admin` : null,
    c.toMember?.length ? `${plural(c.toMember.length, "person", "people")} no longer admin` : null,
    c.skipped?.length ? `${plural(c.skipped.length, "person", "people")} left alone` : null,
  ].filter(Boolean);
  return parts.length ? `${parts.join(", ")}.` : "No changes.";
}

/** The list before it is used: exactly who would come, go and change. */
function Waiting({ api, run, owner }: { api: string; run: Run; owner: boolean }) {
  const { add = [], remove = [], toAdmin = [], toMember = [], skipped = [] } = run.changes;
  const names = (title: string, list: string[]) =>
    list.length ? (
      <details open={list.length <= 10}>
        <summary>
          {title} ({list.length})
        </summary>
        <ul>
          {list.map((email) => (
            <li>{email}</li>
          ))}
        </ul>
      </details>
    ) : null;
  return (
    <Card title="Look before it happens" text={changeLine(run.changes)}>
      {names("Will be added", add)}
      {names("Will be removed and signed out", remove)}
      {names("Will become an admin", toAdmin)}
      {names("Will stop being an admin", toMember)}
      {names(
        "Will be left alone",
        skipped.map((s) => `${s.email} ${SKIPPED[s.reason]}`),
      )}
      {owner ? (
        <div class="form-actions">
          <ActionButton
            variant="primary"
            action={`${api}/directory/runs/${run.id}`}
            payload={{ yes: true }}
          >
            Make these changes
          </ActionButton>
          <ActionButton action={`${api}/directory/runs/${run.id}`} payload={{ yes: false }}>
            Do nothing
          </ActionButton>
        </div>
      ) : (
        <p class="muted">An owner has to say yes.</p>
      )}
    </Card>
  );
}

function GroupsCard(p: OrgBase & { directory: DirectoryView; groups: Group[]; api: string }) {
  const { directory, groups, portal } = p;
  if (!directory.groups.length) return null;
  const named = (id: string | null) => groups.find((g) => g.id === id)?.name;
  const does = (g: DirectoryView["groups"][number]) =>
    [
      plural(g.people, "person", "people"),
      g.role === "admin" ? "makes them admins" : null,
      g.groupId ? `kept in ${named(g.groupId) ?? "a group"}` : null,
    ]
      .filter(Boolean)
      .join(", ");
  return (
    <Card title="Groups on your list" text="Choose what being in each one means here.">
      <ul class="rows">
        {directory.groups.map((g) => (
          <Row title={g.name} text={does(g)}>
            {portal.owner ? (
              <Button size="sm" attrs={{ "data-open": `group-${g.id}` }} label={`Change ${g.name}`}>
                Change
              </Button>
            ) : null}
          </Row>
        ))}
      </ul>
      {portal.owner
        ? directory.groups.map((g) => (
            <Dialog id={`group-${g.id}`} title={g.name}>
              <Form action={`${p.api}/directory/groups/${g.id}`} done={`${g.name} saved.`}>
                <Choices
                  name="role"
                  legend="People in it are"
                  value={g.role ?? "member"}
                  options={[
                    { value: "member", label: "Members" },
                    { value: "admin", label: "Admins, who can look after this organisation" },
                  ]}
                  hint="Once one group here makes admins, anyone on your list who is not in it stops being one. Owners are never changed."
                />
                <Select
                  name="groupId"
                  label="Keep them in this LifeSmart group"
                  optional
                  value={g.groupId ?? ""}
                  options={[
                    { value: "", label: "None" },
                    ...groups.map((x) => ({ value: x.id, label: x.name })),
                  ]}
                />
                <div class="form-actions">
                  <Button variant="primary" type="submit">
                    Save group
                  </Button>
                </div>
              </Form>
            </Dialog>
          ))
        : null}
    </Card>
  );
}

function SourceForm(props: {
  api: string;
  source: Exclude<DirectorySource, "scim">;
  directory?: DirectoryView;
}) {
  const { source, directory } = props;
  const config = (directory?.config ?? {}) as Record<string, string>;
  const secret = {
    microsoft: { label: "Client secret", hint: "From Certificates & secrets in Entra." },
    google: { label: "Key file", hint: "Paste everything in the service account's JSON key file." },
    wonde: { label: "Wonde token", hint: "From your Wonde dashboard." },
  }[source];
  const secretProps = {
    name: "secret",
    label: secret.label,
    required: !directory,
    optional: Boolean(directory),
    hint: directory ? "Leave empty to keep the one you have." : secret.hint,
  };
  return (
    <Form
      action={`${props.api}/directory`}
      payload={{ source }}
      done="Read. Look at the changes before anything happens."

      guard={Boolean(directory)}
    >
      {source === "microsoft" ? (
        <>
          <Field name="tenant" label="Directory (tenant) ID" required value={config.tenant} />
          <Field name="clientId" label="Application (client) ID" required value={config.clientId} />
        </>
      ) : null}
      {source === "google" ? (
        <Field
          name="admin"
          type="email"
          label="An administrator's email"
          required
          value={config.admin}
          hint="We read the list as this person, so they need to be able to see your groups."
        />
      ) : null}
      {source === "wonde" ? (
        <Field name="school" label="Wonde school ID" required value={config.school} />
      ) : null}
      {source === "google" ? (
        <TextArea {...secretProps} />
      ) : (
        <Field {...secretProps} type="password" autocomplete="off" />
      )}
      {source === "wonde" ? null : (
        <TextArea
          name="groups"
          label="Groups"
          required
          value={config.groups}
          hint={
            source === "google"
              ? "One group email address on each line. Everyone in them joins."
              : "One group Object ID on each line. Everyone in them joins."
          }
        />
      )}
      <div class="form-actions">
        <Button type="submit" variant={directory ? "default" : "primary"}>
          {directory ? "Save and read again" : "Connect and read the list"}
        </Button>
      </div>
    </Form>
  );
}
