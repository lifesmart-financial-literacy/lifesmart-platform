import type { DataRetention } from "../../retention";
import type { BackupState } from "../../governance/backups";
import { ukDate } from "../../ui/format";
import type { IconName } from "../../ui/icons";
import { Icon, ICON_NAMES } from "../../ui/icons";
import {
  ActionButton,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Choices,
  Dialog,
  EmptyState,
  ErrorState,
  Facts,
  Field,
  Form,
  Menu,
  MenuItem,
  Note,
  Person,
  Row,
  Select,
  Skeleton,
  Stats,
  TextArea,
  Time,
} from "../../ui/kit";
import { BarChart, BarList } from "./charts";
import type { AuditSafety } from "../../governance/audit-chain";
import { AuditSafetyCard } from "./governance";
import type { AdminBase } from "./frame";
import { AdminPage } from "./frame";

export interface Onboarding {
  welcomeEmail: boolean;
  checklist: boolean;
  appsDirectory: boolean;
  adminNotification: boolean;
  inviteReminders: boolean;
  inviteExpiry: boolean;
  inviteExpiryDays: number;
  resourceLinks: { label: string; url: string }[];
}

export function onboardingPage(p: AdminBase & { settings: Onboarding }) {
  const s = p.settings;
  return (
    <AdminPage
      {...p}
      narrow
      title="Onboarding"
      intro="What happens when someone is invited and joins."
    >
      <Form action="/api/admin/onboarding" done="Settings saved." guard>
        <Card title="Invitations">
          <div class="stack-sm">
            <Checkbox
              name="inviteReminders"
              label="Remind people who have not joined"
              hint="One email, before the invitation runs out."
              checked={s.inviteReminders}
            />
            <Checkbox
              name="adminNotification"
              label="Tell admins when someone joins"
              checked={s.adminNotification}
            />
            <Checkbox name="inviteExpiry" label="Invitations run out" checked={s.inviteExpiry} />
            <Field
              name="inviteExpiryDays"
              type="number"
              label="After how many days"
              value={s.inviteExpiryDays}
              required
              attrs={{ min: 1, max: 30 }}
            />
          </div>
        </Card>
        <Card title="First day">
          <div class="stack-sm">
            <Checkbox name="welcomeEmail" label="Send a welcome email" checked={s.welcomeEmail} />
            <Checkbox
              name="checklist"
              label="Show the getting started list"
              checked={s.checklist}
            />
            <Checkbox
              name="appsDirectory"
              label="Show their apps on the home page"
              checked={s.appsDirectory}
            />
            <TextArea
              name="resourceLinks"
              label="Useful links"
              optional
              value={s.resourceLinks.map((l) => `${l.label} ${l.url}`).join("\n")}
              placeholder="Staff handbook https://..."
              hint="One on each line: a name, a space, then the address. In the welcome email and on their home page."
            />
          </div>
        </Card>
        <div class="form-actions">
          <Button variant="primary" type="submit">
            Save settings
          </Button>
          <ActionButton
            action="/api/admin/onboarding/test-welcome"
            done={`Sent to ${p.viewer.email}.`}
          >
            Send me the welcome email
          </ActionButton>
        </div>
      </Form>
    </AdminPage>
  );
}

export interface SystemInfo {
  version: { app: string; commit: string | null };
  health: { checks: { name: string; ok: boolean; detail?: string | null; ms?: number | null }[] };
  jobs:
    | {
        name: string;
        title: string;
        everyHours: number;
        lastOkAt: string | null;
        lastFinishedAt: string | null;
        lastError: string | null;
        late: boolean;
      }[]
    | null;
  limits: { scope: string; requests: number; blocked: number; sources: number }[] | null;
  backups: BackupState | null;
  retention: DataRetention | null;
}
/** The time and a badge for the daily backup and the quarterly test. */
function BackupsCard({ state }: { state: BackupState }) {
  const row = (title: string, at: string | null, late: boolean, lateLabel: string) => (
    <Row title={title} text={at ? <Time at={at} /> : "Never"}>
      <Badge tone={late ? "warn" : "ok"}>
        {at ? (late ? lateLabel : "Up to date") : "Not set up"}
      </Badge>
    </Row>
  );
  return (
    <Card title="Backups" text="One every day, each restored and counted before it is kept.">
      <ul class="rows">
        {row("Last backup", state.lastBackup, state.late, "Late")}
        {row("Last restored by a person", state.lastRestore, state.testLate, "Due")}
      </ul>
    </Card>
  );
}

const every = (hours: number) =>
  hours === 1 ? "Every hour" : hours === 24 ? "Every day" : `Every ${hours} hours`;
const tidy = (name: string) => name.replace(/[-_:]/g, " ").replace(/^./, (ch) => ch.toUpperCase());

export function systemPage(p: AdminBase & { info: SystemInfo; safety: AuditSafety | null }) {
  const { info } = p;
  const healthy = info.health.checks.every((x) => x.ok);
  return (
    <AdminPage
      {...p}
      title="System"
      intro={healthy ? "Everything is working." : "Something needs attention."}
      actions={<Button href="/admin/design">Design catalogue</Button>}
    >
      <Card title="Health">
        <ul class="rows">
          {info.health.checks.map((x) => (
            <Row
              icon={x.ok ? "check" : "alert"}
              tone={x.ok ? "ok" : "danger"}
              title={tidy(x.name)}
              text={x.detail ?? undefined}
            >
              <Badge tone={x.ok ? "ok" : "danger"}>{x.ok ? "Working" : "Failing"}</Badge>
            </Row>
          ))}
        </ul>
      </Card>
      {p.safety ? <AuditSafetyCard safety={p.safety} /> : null}
      {info.backups ? <BackupsCard state={info.backups} /> : null}
      <Card title="Background jobs">
        {info.jobs ? (
          <ul class="rows">
            {info.jobs.map((j) => (
              <Row
                wrap
                title={j.title}
                text={
                  <>
                    {every(j.everyHours)}.{" "}
                    {j.lastFinishedAt ? (
                      <>
                        Last ran <Time inline at={j.lastFinishedAt} />
                      </>
                    ) : null}
                    {j.lastError ? `. ${j.lastError}` : null}
                  </>
                }
              >
                <Badge
                  tone={j.lastError ? "danger" : j.late ? "warn" : j.lastOkAt ? "ok" : "neutral"}
                >
                  {j.lastError
                    ? "Failed"
                    : j.late
                      ? "Late"
                      : j.lastOkAt
                        ? "Working"
                        : "Not run yet"}
                </Badge>
              </Row>
            ))}
          </ul>
        ) : (
          <ErrorState title="We could not read the jobs" />
        )}
      </Card>
      <Card title="Rate limits" text="Requests counted in the last day.">
        {info.limits?.length ? (
          <ul class="rows">
            {info.limits.map((l) => (
              <Row title={tidy(l.scope)} text={`${l.requests} requests from ${l.sources} places`}>
                {l.blocked ? <Badge tone="warn">{l.blocked} blocked</Badge> : null}
              </Row>
            ))}
          </ul>
        ) : (
          <p class="muted">Nothing counted yet.</p>
        )}
      </Card>
      {info.retention && p.viewer.can("accounts.audit.export") ? (
        <Card title="How long data is kept" text="In days. Older rows are deleted every night.">
          <Form action="/api/admin/system/retention" done="Saved.">
            <div class="toolbar">
              <Field
                name="analyticsDays"
                type="number"
                label="Analytics"
                optional
                value={info.retention.analyticsDays}
                placeholder="Keep all"
              />
              <Field
                name="sessionDays"
                type="number"
                label="Ended sessions"
                required
                value={info.retention.sessionDays}
              />
              <Field
                name="tokenDays"
                type="number"
                label="Used tokens"
                required
                value={info.retention.tokenDays}
              />
              <Field
                name="closedAccountDays"
                type="number"
                label="Accounts of people who left"
                optional
                value={info.retention.closedAccountDays}
                placeholder="Keep all"
              />
              <Button type="submit">Save</Button>
            </div>
          </Form>
        </Card>
      ) : null}
      <Card title="Version">
        <Facts
          items={[
            ["Release", info.version.app],
            ["Commit", info.version.commit],
          ]}
        />
      </Card>
    </AdminPage>
  );
}

/** Every part the pages are built from, in one place, so a change to one can be seen in all. */
export function designPage(p: AdminBase) {
  const days = Array.from({ length: 14 }, (_, i) => ({
    at: `2027-02-${String(i + 1).padStart(2, "0")}`,
    value: [3, 5, 2, 8, 9, 0, 1, 6, 7, 7, 10, 4, 1, 12][i]!,
  }));
  return (
    <AdminPage
      {...p}
      title="Design catalogue"
      intro="The parts every page is built from. Nothing here does anything."
      crumbs={[{ href: "/admin/system", label: "System" }]}
    >
      <Card title="Buttons">
        <div class="cluster">
          <Button variant="primary">Primary</Button>
          <Button>Default</Button>
          <Button variant="quiet">Quiet</Button>
          <Button variant="danger">Danger</Button>
          <Button variant="danger-solid">Danger solid</Button>
          <Button disabled>Disabled</Button>
          <Button size="sm">Small</Button>
          <Button size="lg" icon="plus">
            Large
          </Button>
          <Menu label="A menu">
            <MenuItem icon="edit" href="#main">
              An item
            </MenuItem>
          </Menu>
          <Button opens="sample-dialog">Open a dialog</Button>
        </div>
      </Card>
      <Card title="Fields">
        <div class="form">
          <Field name="sample-text" label="Text" hint="A hint says what is not obvious." />
          <Field name="sample-error" label="With a problem" error="Say what to do about it." />
          <Field name="sample-optional" label="Not needed" optional />
          <TextArea name="sample-area" label="Longer text" />
          <Select
            name="sample-select"
            label="A list"
            options={[
              { value: "a", label: "First" },
              { value: "b", label: "Second" },
            ]}
          />
          <Checkbox name="sample-check" label="A tick box" hint="With a hint." />
          <Choices
            name="sample-choice"
            legend="One of a few"
            value="a"
            options={[
              { value: "a", label: "First" },
              { value: "b", label: "Second" },
            ]}
          />
        </div>
      </Card>
      <Card title="Status">
        <div class="stack-sm">
          <div class="cluster">
            <Badge>Neutral</Badge>
            <Badge tone="ok">Good</Badge>
            <Badge tone="info">Information</Badge>
            <Badge tone="warn">Warning</Badge>
            <Badge tone="danger">Problem</Badge>
          </div>
          <Note>Something worth knowing.</Note>
          <Note tone="ok">It worked.</Note>
          <Note tone="warn">Check this first.</Note>
          <Note tone="danger">This went wrong.</Note>
        </div>
      </Card>
      <Stats
        items={[
          { label: "A number", value: 128 },
          { label: "With a link", value: 4, href: "#main" },
        ]}
      />
      <Card title="Lists and people">
        <ul class="rows">
          <Row icon="mail" title="A row" text="With a second line">
            <Badge>End</Badge>
          </Row>
          <Row icon="user" title="A row that opens" href="#main" />
        </ul>
        <div class="cluster">
          <Avatar name="Ada Lovelace" size="lg" />
          <Avatar name="Oakfield School" square />
          <Person name="Ada Lovelace" email="ada@example.com" />
        </div>
      </Card>
      <Card title="Charts">
        <BarChart label="Sample days" unit={["thing", "things"]} bars={days} />
        <BarList
          label="Sample parts"
          rows={[
            { name: "First", value: 12 },
            { name: "Second", value: 5 },
          ]}
        />
      </Card>
      <Card title="Loading, empty and failed">
        <Skeleton rows={2} />
        <EmptyState icon="search" title="Nothing here" text="Say why, and what to do next." />
        <ErrorState />
      </Card>
      <Card title="Icons">
        <ul class="icon-list">
          {ICON_NAMES.map((name: IconName) => (
            <li>
              <Icon name={name} />
              <small>{name}</small>
            </li>
          ))}
        </ul>
      </Card>
      <p class="muted">Checked {ukDate(new Date())}.</p>
      <Dialog id="sample-dialog" title="A dialog" text="It keeps focus until it is closed.">
        <div class="form-actions">
          <Button variant="primary" attrs={{ "data-close": true }}>
            Close
          </Button>
        </div>
      </Dialog>
    </AdminPage>
  );
}
