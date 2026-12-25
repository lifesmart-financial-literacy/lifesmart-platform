import { m, t } from "../i18n";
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
      title={t("Single sign-on")}
      intro={t("Let your people sign in with the account they already have with you.")}
    >
      {p.tried && connection?.lastOkAt ? (
        <Note tone="ok" role="status">
          {t("It works. You are signed in through your own provider. Choose who uses it below.")}
        </Note>
      ) : null}
      {proven.length ? null : (
        <Note tone="warn">{t`First ${(<a href={`${base}/domains`}>{t("prove a domain")}</a>)}, so we know which addresses are yours.`}</Note>
      )}
      {!portal.owner ? (
        <Card title={t("Now")}>
          <Facts items={connectionFacts(connection, use, p.certificateEnds)} />
          <p class="muted">{t("Only an owner can change this.")}</p>
        </Card>
      ) : connection ? (
        <>
          <ProviderCard connection={connection} origin={p.origin} />
          <Card
            title={t("Use it")}
            aside={
              <Badge tone={connection.enabled ? "ok" : "warn"}>
                {connection.enabled ? t("On") : t("Off")}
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
                {t("Try it now")}
              </ActionButton>
            </div>
            <Form
              action={`${api}/connection/use`}
              done={t("Saved.")}
              guard
              confirm={{
                title: t("Change how people sign in?"),
                body: t("It applies the next time each person signs in."),
                button: t("Save"),
              }}
            >
              <Choices
                name="use"
                legend={t("Who signs in this way")}
                value={use}
                options={[
                  { value: "off", label: t("Nobody yet") },
                  {
                    value: "offer",
                    label: t("Anyone who wants to"),
                    disabled: !connection.lastOkAt,
                  },
                  {
                    value: "require",
                    label: t("Everyone except owners"),
                    disabled: !connection.lastOkAt,
                  },
                ]}
                hint={
                  connection.lastOkAt
                    ? t(
                        "Owners can always use another way, so you can get in if your provider breaks. Passkeys keep working.",
                      )
                    : t("Try it first to turn the others on.")
                }
              />
              <div class="form-actions">
                <Button type="submit">{t("Save")}</Button>
              </div>
            </Form>
          </Card>
          <Card title={t("Provider details")}>
            <ConnectionForm api={api} kind={connection.kind} connection={connection} />
          </Card>
          <Card
            title={t("Stop using it")}
            text={t("People go back to a password, Google or a passkey. Their accounts stay.")}
          >
            <ActionButton
              variant="danger"
              action={`${api}/connection/remove`}
              done={t("Single sign-on removed.")}
              confirm={{
                title: t("Remove single sign-on?"),
                body: t("Anyone without a password will have to reset it to get in."),
                button: t("Remove"),
                danger: true,
              }}
            >
              {t("Remove single sign-on")}
            </ActionButton>
          </Card>
        </>
      ) : (
        <Card
          title={p.kind === "saml" ? t("Connect with SAML") : t("Connect with OpenID Connect")}
          text={
            <>{t`Works with Microsoft Entra ID, Google Workspace, Okta and others. ${(
              <a href={DOCS} target="_blank" rel="noopener">
                {t("Step by step")}
              </a>
            )}.`}</>
          }
        >
          <ConnectionForm api={api} kind={p.kind} />
          <p class="muted">
            {p.kind === "saml" ? (
              <a href={`${base}/sign-on`}>{t("Use OpenID Connect instead")}</a>
            ) : (
              <a href={`${base}/sign-on?kind=saml`}>{t("Use SAML instead")}</a>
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
  if (!connection) return [[t("Single sign-on"), t("Not set up")]];
  const soon = ends && ends.getTime() - Date.now() < 30 * 86_400_000;
  return [
    [t("For"), connection.domains.join(", ") || t("No proven domain")],
    [
      t("Used by"),
      {
        off: t("Nobody yet"),
        offer: t("Anyone who wants to"),
        require: t("Everyone except owners"),
      }[use],
    ],
    [t("Last sign-in"), <Time at={connection.lastOkAt} />],
    ...(ends
      ? ([
          [
            t("Certificate ends"),
            <>
              {ukDate(ends)} {soon ? <Badge tone="warn">{t("Replace it soon")}</Badge> : null}
            </>,
          ],
        ] as [string, Child][])
      : []),
    ...(connection.lastError
      ? ([
          [
            t("Last problem"),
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
    <Card
      title={t("Give these to your provider")}
      text={t("Paste them where it asks about the app.")}
    >
      <Facts
        items={
          connection.kind === "oidc"
            ? [
                [
                  t("Redirect address"),
                  <CopyText value={at.redirect} label={t("the redirect address")} />,
                ],
              ]
            : [
                [
                  t("All in one file"),

                  <a href={at.entityId} target="_blank" rel="noopener">
                    {t("Our metadata")}
                  </a>,
                ],
                [
                  t("Reply address (ACS)"),
                  <CopyText value={at.acs} label={t("the reply address")} />,
                ],
                [
                  t("Identifier (entity ID)"),
                  <CopyText value={at.entityId} label={t("the identifier")} />,
                ],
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
        connection
          ? t("Provider details saved.")
          : t("Connected. Now give your provider our addresses.")
      }
      guard={Boolean(connection)}
    >
      {kind === "oidc" ? (
        <>
          <Field
            name="issuer"
            label={t("Issuer")}
            type="url"
            required
            value={connection?.issuer}
            placeholder="https://login.microsoftonline.com/your-tenant-id/v2.0"
            hint={t("Google Workspace is https://accounts.google.com.")}
          />
          <Field name="clientId" label={t("Client ID")} required value={config?.clientId} />
          <Field
            name="clientSecret"
            label={t("Client secret")}
            type="password"
            autocomplete="off"
            required={!connection}
            optional={Boolean(connection)}
            hint={connection ? t("Leave empty to keep the one you have.") : undefined}
          />
        </>
      ) : (
        <TextArea
          name="metadata"
          label={t("Metadata")}
          required={!connection}
          optional={Boolean(connection)}
          placeholder="<EntityDescriptor …>"
          hint={
            connection
              ? t(
                  "Paste a new file when your certificate changes. It can hold the old and new ones together. Leave empty to keep the one you have.",
                )
              : t("Paste the whole federation metadata file from your provider.")
          }
        />
      )}
      <details>
        <summary>{t("Names of the details your provider sends")}</summary>
        <div class="form">
          <Field
            name="emailClaim"
            label={t("Email")}
            optional
            value={config?.emailClaim}
            placeholder={kind === "oidc" ? "email" : t("The usual one for your provider")}
          />
          <Field
            name="nameClaim"
            label={t("Name")}
            optional
            value={config?.nameClaim}
            placeholder={kind === "oidc" ? "name" : t("The usual one for your provider")}
          />
        </div>
      </details>
      <div class="form-actions">
        <Button type="submit" variant={connection ? "default" : "primary"}>
          {connection ? t("Save details") : t("Connect")}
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
  scim: m("Entra ID, Okta and others tell us the moment someone joins or leaves."),
  microsoft: m("We read the groups you choose once a day."),
  google: m("We read the groups you choose once a day."),
  wonde: m("We read your school's staff list once a day from SIMS, Arbor, Bromcom and others."),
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
      title={t("Directory")}
      intro={t("Keep the people here in step with a list you already look after.")}
    >
      <SecretDialog
        title={t("Copy your token now")}
        text={t(
          "Paste it into your provider. We cannot show it again, but you can always make another.",
        )}
      />
      {proven ? null : (
        <Note tone="warn">{t`First ${(<a href={`/org/${portal.org.slug}/domains`}>{t("prove a domain")}</a>)}. We only add people whose address is at one of yours.`}</Note>
      )}
      {!directory ? (
        !portal.owner ? (
          <EmptyState
            icon="users"
            title={t("No list connected")}
            text={t("An owner can connect one.")}
          />
        ) : isPull(p.choice) ? (
          <Card title={SOURCES[p.choice]} text={t(ABOUT[p.choice])}>
            <SourceForm api={api} source={p.choice} />
            <p class="muted">
              <a href={base}>{t("Choose something else")}</a>
            </p>
          </Card>
        ) : (
          <Card title={t("Where is your list?")}>
            <ul class="rows">
              {PULLS.map((source) => (
                <Row
                  title={SOURCES[source]}
                  text={t(ABOUT[source])}
                  href={`${base}?from=${source}`}
                />
              ))}
              <Row title={t("Another provider (SCIM)")} text={t(ABOUT.scim)} wrap>
                <ActionButton size="sm" action={`${api}/directory`} payload={{ source: "scim" }}>
                  {t("Connect with SCIM")}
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
            text={t(ABOUT[directory.source])}
            aside={
              <Badge tone={directory.lastError ? "danger" : directory.automatic ? "ok" : "warn"}>
                {directory.lastError
                  ? t("Not working")
                  : directory.automatic
                    ? t("On")
                    : t("Not started")}
              </Badge>
            }
          >
            {directory.lastError ? <Note tone="danger">{directory.lastError}</Note> : null}
            <Facts
              items={[
                [t("People on the list"), String(directory.people)],
                [
                  directory.source === "scim" ? t("Last heard from") : t("Last read"),
                  <Time at={directory.lastSyncAt} />,
                ],
                ...(directory.source === "scim"
                  ? ([
                      [
                        t("Address"),
                        <CopyText
                          value={new URL("/api/scim/v2", p.site.origin).toString()}
                          label={t("the SCIM address")}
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
                    done={t("Read. The changes are above.")}
                  >
                    {t("Read it now")}
                  </ActionButton>
                ) : null
              ) : portal.owner ? (
                <ActionButton
                  action={`${api}/directory`}
                  payload={{ source: "scim" }}
                  confirm={{
                    title: t("Make a new token?"),
                    body: t("The one your provider has now stops working straight away."),
                    button: t("Make a new token"),
                  }}
                >
                  {t("Make a new token")}
                </ActionButton>
              ) : null}
            </div>
          </Card>
          <GroupsCard {...p} directory={directory} api={api} />
          {portal.owner && directory.source !== "scim" ? (
            <Card title={t("Connection")}>
              <SourceForm api={api} source={directory.source} directory={directory} />
            </Card>
          ) : null}
          <Card title={t("What changed")}>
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
              <p class="muted">{t("Nothing yet.")}</p>
            )}
          </Card>
          {portal.owner ? (
            <Card
              title={t("Disconnect")}
              text={t("Everyone here now stays. From then on you add and remove people yourself.")}
            >
              <ActionButton
                variant="danger"
                action={`${api}/directory/remove`}
                done={t("Disconnected.")}
                confirm={{
                  title: t("Disconnect your list?"),
                  body: t("People who leave your list will no longer be removed from here."),
                  button: t("Disconnect"),
                  danger: true,
                }}
              >
                {t("Disconnect")}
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
  ({
    done: t("Updated"),
    failed: t("Could not read the list"),
    dropped: t("Not used"),
    waiting: t("Waiting"),
  })[run.status];

function changeLine(c: Partial<Changes>): string {
  const parts = [
    c.add?.length ? t`${plural(c.add.length, "person", "people")} added` : null,
    c.remove?.length ? t`${plural(c.remove.length, "person", "people")} removed` : null,
    c.toAdmin?.length ? t`${plural(c.toAdmin.length, "person", "people")} made admin` : null,
    c.toMember?.length ? t`${plural(c.toMember.length, "person", "people")} no longer admin` : null,
    c.skipped?.length ? t`${plural(c.skipped.length, "person", "people")} left alone` : null,
  ].filter(Boolean);
  return parts.length ? `${parts.join(", ")}.` : t("No changes.");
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
    <Card title={t("Look before it happens")} text={changeLine(run.changes)}>
      {names(t("Will be added"), add)}
      {names(t("Will be removed and signed out"), remove)}
      {names(t("Will become an admin"), toAdmin)}
      {names(t("Will stop being an admin"), toMember)}
      {names(
        t("Will be left alone"),
        skipped.map((s) => `${s.email} ${SKIPPED[s.reason]}`),
      )}
      {owner ? (
        <div class="form-actions">
          <ActionButton
            variant="primary"
            action={`${api}/directory/runs/${run.id}`}
            payload={{ yes: true }}
          >
            {t("Make these changes")}
          </ActionButton>
          <ActionButton action={`${api}/directory/runs/${run.id}`} payload={{ yes: false }}>
            {t("Do nothing")}
          </ActionButton>
        </div>
      ) : (
        <p class="muted">{t("An owner has to say yes.")}</p>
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
      g.role === "admin" ? t("makes them admins") : null,
      g.groupId ? t`kept in ${named(g.groupId) ?? t("a group")}` : null,
    ]
      .filter(Boolean)
      .join(", ");
  return (
    <Card title={t("Groups on your list")} text={t("Choose what being in each one means here.")}>
      <ul class="rows">
        {directory.groups.map((g) => (
          <Row title={g.name} text={does(g)}>
            {portal.owner ? (
              <Button
                size="sm"
                attrs={{ "data-open": `group-${g.id}` }}
                label={t`Change ${g.name}`}
              >
                {t("Change")}
              </Button>
            ) : null}
          </Row>
        ))}
      </ul>
      {portal.owner
        ? directory.groups.map((g) => (
            <Dialog id={`group-${g.id}`} title={g.name}>
              <Form action={`${p.api}/directory/groups/${g.id}`} done={t`${g.name} saved.`}>
                <Choices
                  name="role"
                  legend={t("People in it are")}
                  value={g.role ?? "member"}
                  options={[
                    { value: "member", label: t("Members") },
                    { value: "admin", label: t("Admins, who can look after this organisation") },
                  ]}
                  hint={t(
                    "Once one group here makes admins, anyone on your list who is not in it stops being one. Owners are never changed.",
                  )}
                />
                <Select
                  name="groupId"
                  label={t("Keep them in this LifeSmart group")}
                  optional
                  value={g.groupId ?? ""}
                  options={[
                    { value: "", label: t("None") },
                    ...groups.map((x) => ({ value: x.id, label: x.name })),
                  ]}
                />
                <div class="form-actions">
                  <Button variant="primary" type="submit">
                    {t("Save group")}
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
    microsoft: { label: t("Client secret"), hint: t("From Certificates & secrets in Entra.") },
    google: {
      label: t("Key file"),
      hint: t("Paste everything in the service account's JSON key file."),
    },
    wonde: { label: t("Wonde token"), hint: t("From your Wonde dashboard.") },
  }[source];
  const secretProps = {
    name: "secret",
    label: secret.label,
    required: !directory,
    optional: Boolean(directory),
    hint: directory ? t("Leave empty to keep the one you have.") : secret.hint,
  };
  return (
    <Form
      action={`${props.api}/directory`}
      payload={{ source }}
      done={t("Read. Look at the changes before anything happens.")}

      guard={Boolean(directory)}
    >
      {source === "microsoft" ? (
        <>
          <Field name="tenant" label={t("Directory (tenant) ID")} required value={config.tenant} />
          <Field
            name="clientId"
            label={t("Application (client) ID")}
            required
            value={config.clientId}
          />
        </>
      ) : null}
      {source === "google" ? (
        <Field
          name="admin"
          type="email"
          label={t("An administrator's email")}
          required
          value={config.admin}
          hint={t("We read the list as this person, so they need to be able to see your groups.")}
        />
      ) : null}
      {source === "wonde" ? (
        <Field name="school" label={t("Wonde school ID")} required value={config.school} />
      ) : null}
      {source === "google" ? (
        <TextArea {...secretProps} />
      ) : (
        <Field {...secretProps} type="password" autocomplete="off" />
      )}
      {source === "wonde" ? null : (
        <TextArea
          name="groups"
          label={t("Groups")}
          required
          value={config.groups}
          hint={
            source === "google"
              ? t("One group email address on each line. Everyone in them joins.")
              : t("One group Object ID on each line. Everyone in them joins.")
          }
        />
      )}
      <div class="form-actions">
        <Button type="submit" variant={directory ? "default" : "primary"}>
          {directory ? t("Save and read again") : t("Connect and read the list")}
        </Button>
      </div>
    </Form>
  );
}
