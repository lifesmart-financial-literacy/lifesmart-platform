import { ORG_ROLE_LABELS } from "../../ui/layout";
import type { SecurityEvent } from "../../account/events";
import type { PublicSession } from "../../sessions";
import { actionLabel, statusLabel } from "../../labels";
import { EMPLOYEE_TYPE_OPTIONS } from "../../staff";
import { plural, ukDate } from "../../ui/format";
import type { Option, Tone } from "../../ui/kit";
import {
  ActionButton,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  DataTable,
  Dialog,
  EmptyState,
  Facts,
  Field,
  Form,
  Menu,
  MenuItem,
  Note,
  Pager,
  Person,
  Row,
  Select,
  Tabs,
  Time,
  withParams,
} from "../../ui/kit";
import type { Column } from "../../ui/kit";
import type { AdminBase, Records, SavedView } from "./frame";
import { AdminPage, ExportButton, LevelBadge, NotesCard, SavedViews } from "./frame";

export interface AdminUser {
  id: string;
  email: string;
  name: string;
  role: string;
  jobTitle: string | null;
  employeeType: string | null;
  organisation: string | null;
  roleIds: string[];
  roles: { id: string; name: string }[];
  accessLevel: string | null;
  owner: boolean;
  alwaysOwner: boolean;
  permissions: string[];
  permissionsClaim: string[];
  overrides: { permission: string; effect: string; reason: string | null }[];
  disabled: boolean;
  emailVerified: boolean;
  createdAt: string;
  lastActiveAt?: string | null;
}
export interface Level {
  id: string;
  name: string;
  summary: string;
  assignable: boolean;
}
export interface Role {
  id: string;
  name: string;
  description: string | null;
  isSystem: boolean;
  permissions: string[];
}
export interface Catalogue {
  id: string;
  label: string;
  permissions: { key: string; label: string; description: string }[];
}

const STATUS_OPTIONS: Option[] = [
  { value: "", label: "Anyone" },
  { value: "active", label: "Active" },
  { value: "disabled", label: "Disabled" },
];
const levelOptions = (levels: Level[], none: string): Option[] => [
  { value: "", label: none },
  ...levels.map((l) => ({ value: l.id, label: l.name, disabled: !l.assignable })),
];
const typeLabel = (value: string | null) =>
  EMPLOYEE_TYPE_OPTIONS.find((o) => o.value === value)?.label ?? value;

function StatusBadge({ user }: { user: Pick<AdminUser, "disabled" | "emailVerified"> }) {
  if (user.disabled) return <Badge tone="danger">Disabled</Badge>;
  if (!user.emailVerified) return <Badge tone="warn">Email not confirmed</Badge>;
  return <Badge tone="ok">Active</Badge>;
}

const COLUMNS: (Column<AdminUser> & { fixed?: boolean })[] = [
  {
    key: "name",
    label: "Name",
    sort: "name",
    fixed: true,
    render: (u) => <Person name={u.name} email={u.email} href={`/admin/users/${u.id}`} />,
  },
  {
    key: "level",
    label: "Access level",
    fixed: true,
    render: (u) => <LevelBadge level={u.accessLevel} />,
  },
  { key: "status", label: "Status", fixed: true, render: (u) => <StatusBadge user={u} /> },
  { key: "title", label: "Job title", render: (u) => u.jobTitle },
  { key: "type", label: "Type", render: (u) => typeLabel(u.employeeType) },
  { key: "organisation", label: "Organisation", render: (u) => u.organisation },
  {
    key: "active",
    label: "Last active",
    sort: "active",
    render: (u) => <Time at={u.lastActiveAt} />,
  },
  { key: "joined", label: "Joined", sort: "joined", render: (u) => ukDate(u.createdAt) },
];
const USUAL = ["organisation", "active"];

export function usersPage(
  p: AdminBase & {
    users: AdminUser[];
    total: number;
    roles: Role[];
    orgs: { id: string; name: string }[];
    views: SavedView[];
  },
) {
  const { viewer, url } = p;
  const q = url.searchParams;
  const offset = Number(q.get("offset") ?? 0) || 0;
  const cols = q.getAll("col");
  const shown = cols.length ? cols : USUAL;
  const may = {
    disable: viewer.can("accounts.users.disable"),
    roles: viewer.can("accounts.users.roles"),
    reset: viewer.can("accounts.users.mfa_reset"),
    invite: viewer.can("accounts.invites.send"),
    orgs: viewer.can("accounts.orgs.members"),
    export: viewer.can("accounts.users.export"),
  };
  const bulk = (action: string, extra: Record<string, unknown> = {}) => ({
    action: "/api/admin/users/bulk",
    attrs: { "data-bulk-key": "ids", "data-bulk-base": JSON.stringify({ action, ...extra }) },
  });
  const filtered = ["q", "status", "role", "organisation", "employeeType", "unconfirmed", "tag"];
  const from = p.total ? offset + 1 : 0;
  return (
    <AdminPage
      {...p}
      title="People"
      intro="Everyone with a LifeSmart account."
      actions={
        <>
          {may.export ? <ExportButton action="/api/admin/users/export">Export</ExportButton> : null}
          {may.invite ? (
            <Button variant="primary" icon="plus" href="/admin/invites#invite">
              Invite someone
            </Button>
          ) : null}
        </>
      }
    >
      <form class="toolbar" data-filter action="/admin/users" method="get" role="search">
        <Field
          name="q"
          type="search"
          label="Search"
          value={q.get("q")}
          placeholder="Name or email"
          class="field-search"
        />
        <Select name="status" label="Status" value={q.get("status")} options={STATUS_OPTIONS} />
        <Select
          name="role"
          label="Role"
          value={q.get("role")}
          options={[
            { value: "", label: "Any role" },
            ...p.roles.map((r) => ({ value: r.id, label: r.name })),
          ]}
        />
        <details class="menu" data-menu>
          <summary class="btn">
            <span class="btn-label">More filters</span>
          </summary>
          <div class="menu-items menu-form">
            <Field name="organisation" label="Organisation" value={q.get("organisation")} />
            <Field name="tag" label="Tag" value={q.get("tag")} />
            <Select
              name="employeeType"
              label="Type"
              value={q.get("employeeType")}
              options={[
                { value: "", label: "Any type" },
                ...EMPLOYEE_TYPE_OPTIONS.filter((o) => o.value),
              ]}
            />
            <Checkbox
              name="unconfirmed"
              value="1"
              label="Email not confirmed"
              checked={q.get("unconfirmed") === "1"}
            />
            <fieldset class="field">
              <legend>Columns</legend>
              {COLUMNS.filter((col) => !col.fixed).map((col) => (
                <Checkbox
                  name="col"
                  value={col.key}
                  label={col.label}
                  checked={shown.includes(col.key)}
                />
              ))}
            </fieldset>
          </div>
        </details>
        <input type="hidden" name="sort" value={q.get("sort") ?? ""} />
        <SavedViews views={p.views} url={url} />
      </form>
      <Card flush>
        <DataTable
          caption="People"
          url={url}
          sort={q.get("sort") || "-joined"}
          rows={p.users}
          columns={COLUMNS.filter((col) => col.fixed || shown.includes(col.key))}
          select={(u) => ({ value: u.id, label: u.name || u.email })}
          empty={
            filtered.some((key) => q.get(key)) ? (
              <EmptyState icon="search" title="No one matches" text="Try fewer filters.">
                <Button href="/admin/users">Clear filters</Button>
              </EmptyState>
            ) : (
              <EmptyState icon="users" title="No one here yet" text="Invite someone to start." />
            )
          }
        />
      </Card>
      <Pager
        summary={`${from} to ${offset + p.users.length} of ${plural(p.total, "person", "people")}`}
        previous={
          offset > 0 ? withParams(url, { offset: String(Math.max(0, offset - 50)) || null }) : null
        }
        next={
          offset + p.users.length < p.total
            ? withParams(url, { offset: String(offset + 50) })
            : null
        }
      />
      <div class="bulk-bar" data-bulk-bar role="region" aria-label="Selected people" hidden>
        <strong data-bulk-count role="status" />
        {may.disable ? (
          <>
            <ActionButton
              size="sm"
              {...bulk("disable")}
              confirm={{
                title: "Disable these accounts?",
                body: "Everyone selected is signed out everywhere and cannot sign back in. You can undo this.",
                button: "Disable",
                danger: true,
              }}
            >
              Disable
            </ActionButton>
            <ActionButton size="sm" {...bulk("enable")}>
              Enable
            </ActionButton>
            <ActionButton
              size="sm"
              {...bulk("sign-out")}
              confirm={{
                title: "Sign these people out?",
                body: "They are signed out on every device and can sign straight back in.",
                button: "Sign out",
              }}
            >
              Sign out
            </ActionButton>
          </>
        ) : null}
        {may.invite ? (
          <ActionButton size="sm" {...bulk("resend")}>
            Resend link
          </ActionButton>
        ) : null}
        {may.roles ? (
          <Button size="sm" opens="bulk-role">
            Roles
          </Button>
        ) : null}
        {may.orgs ? (
          <Button size="sm" opens="bulk-org">
            Add to organisation
          </Button>
        ) : null}
        {may.reset ? (
          <Button size="sm" opens="bulk-mfa">
            Reset two-step
          </Button>
        ) : null}
        {may.export ? (
          <Button
            size="sm"
            attrs={{ "data-export": "/api/admin/users/export", "data-bulk-key": "ids" }}
          >
            Export
          </Button>
        ) : null}
      </div>
      {may.roles ? (
        <Dialog
          id="bulk-role"
          title="Change roles"
          text="Everyone selected gets, or loses, this one role. Their other roles stay."
        >
          <Form action="/api/admin/users/bulk" attrs={{ "data-bulk-key": "ids" }}>
            <Select
              name="role"
              id="bulk-role-id"
              label="Role"
              required
              options={p.roles.map((r) => ({ value: r.id, label: r.name }))}
            />
            <Select
              name="action"
              label="Change"
              required
              options={[
                { value: "add-role", label: "Give this role" },
                { value: "remove-role", label: "Take this role away" },
              ]}
            />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Change roles
              </Button>
            </div>
          </Form>
        </Dialog>
      ) : null}
      {may.orgs ? (
        <Dialog
          id="bulk-org"
          title="Add to an organisation"
          text="Each person gets an invitation and joins once they accept. Staff accounts are skipped."
        >
          <Form
            action="/api/admin/users/bulk"
            attrs={{
              "data-bulk-key": "ids",
              "data-bulk-base": JSON.stringify({ action: "invite-to-org" }),
            }}
          >
            <Select
              name="organisationId"
              label="Organisation"
              required
              options={p.orgs.map((o) => ({ value: o.id, label: o.name }))}
            />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Send invitations
              </Button>
            </div>
          </Form>
        </Dialog>
      ) : null}
      {may.reset ? (
        <Dialog
          id="bulk-mfa"
          title="Reset two-step sign-in"
          text="Removes authenticator apps and passkeys, signs everyone out and emails them."
        >
          <Form
            action="/api/admin/users/bulk"
            attrs={{
              "data-bulk-key": "ids",
              "data-bulk-base": JSON.stringify({ action: "mfa-reset" }),
            }}
          >
            <Field name="reason" id="bulk-reason" label="Reason" required maxlength={200} />
            <div class="form-actions">
              <Button variant="danger-solid" type="submit">
                Reset two-step sign-in
              </Button>
            </div>
          </Form>
        </Dialog>
      ) : null}
    </AdminPage>
  );
}

// ---- One person

export interface SupportInfo {
  signIn: {
    password: boolean;
    google: boolean;
    totp: boolean;
    passkeys: number;
    trustedDevices: number;
  };
  lifecycle: {
    state: "active" | "leaving" | "suspended" | "offboarded";
    reason: string | null;
    leavesAt: string | null;
    offboardedAt: string | null;
  };
  events: SecurityEvent[];
  failures: {
    at: string;
    method: string;
    reason: string | null;
    country: string | null;
    device: string | null;
  }[];
  emails: { id: string; subject: string; status: string; error: string | null; sentAt: string }[];
  organisations: { id: string; name: string; status: string; role: string }[];
  apps: { clientId: string; name: string }[];
  requests: { id: string; topic: string; status: string; createdAt: string }[];
}
export interface AuditEntry {
  id: string;
  actorId: string | null;
  actorEmail: string | null;
  action: string;
  target: string | null;
  detail: Record<string, unknown> | null;
  ip: string | null;
  requestId?: string | null;
  createdAt: string;
}

export const USER_TABS = ["overview", "access", "sign-in", "history", "notes"] as const;
export type UserTab = (typeof USER_TABS)[number];
const TAB_LABELS: Record<UserTab, string> = {
  overview: "Overview",
  access: "Access",
  "sign-in": "Sign-in help",
  history: "History",
  notes: "Notes",
};

const STATE: Record<SupportInfo["lifecycle"]["state"], [Tone, string]> = {
  active: ["ok", "Active"],
  leaving: ["warn", "Leaving"],
  suspended: ["danger", "Disabled"],
  offboarded: ["danger", "Left"],
};
const FAILURE: Record<string, string> = {
  INVALID_EMAIL_OR_PASSWORD: "Wrong password",
  INVALID_CODE: "Wrong code",
  INVALID_BACKUP_CODE: "Wrong backup code",
  EMAIL_NOT_VERIFIED: "Email not confirmed",
  BANNED_USER: "Account disabled",
};

/** The likeliest reason someone cannot get in, in words support can pass on. */
export function diagnose(user: AdminUser, s: SupportInfo): { tone: Tone; text: string } {
  const bounced = s.emails.find((e) => /bounce|fail|complain|suppress/i.test(e.status));
  const recent = s.failures.filter((f) => Date.now() - Date.parse(f.at) < 86_400_000);
  if (user.disabled) {
    return {
      tone: "danger",
      text: `The account is disabled${s.lifecycle.reason ? `: ${s.lifecycle.reason}` : ""}. Enable it to let them in.`,
    };
  }
  if (!user.emailVerified) {
    return {
      tone: "warn",
      text: bounced
        ? "Their email is not confirmed, and an email to them did not arrive. Check the address."
        : "Their email is not confirmed yet. Resend the link.",
    };
  }
  if (bounced) {
    return {
      tone: "warn",
      text: `The email "${bounced.subject}" did not arrive (${statusLabel(bounced.status).toLowerCase()}). Links and codes may not reach them.`,
    };
  }
  if (recent.length >= 3) {
    const codes = recent.filter((f) => /code/i.test(f.method) || f.method === "authenticator");
    return {
      tone: "warn",
      text:
        codes.length > recent.length / 2
          ? "Several wrong codes today. Their phone's clock may be off, or they have a new phone. A two-step reset fixes both."
          : `${plural(recent.length, "wrong password")} today. Suggest they reset it from the sign-in page.`,
    };
  }
  if (!s.signIn.password && !s.signIn.google && !s.signIn.passkeys) {
    return { tone: "warn", text: "They have no way to sign in yet. Suggest a password reset." };
  }
  return { tone: "ok", text: "Nothing looks wrong with this account." };
}

export function userPage(
  p: AdminBase & {
    user: AdminUser;
    tab: UserTab;
    support: SupportInfo;
    activity: AuditEntry[];
    sessions: PublicSession[];
    levels: Level[];
    roles: Role[];
    catalogue: Catalogue[];
    records: Records;
  },
) {
  const { user, viewer, support: s } = p;
  const base = `/api/admin/users/${user.id}`;
  const self = user.id === viewer.id;
  const may = {
    disable: viewer.can("accounts.users.disable") && !self && !user.alwaysOwner,
    roles: viewer.can("accounts.users.roles"),
    staff: viewer.can("accounts.users.staff"),
    reset: viewer.can("accounts.users.mfa_reset"),
    viewAs: viewer.can("accounts.users.view_as") && !self,
    invite: viewer.can("accounts.invites.send"),
  };
  const [stateTone, stateLabel] = STATE[s.lifecycle.state];
  const name = user.name || user.email;
  const path = (tab: UserTab) =>
    `/admin/users/${user.id}${tab === "overview" ? "" : `?tab=${tab}`}`;
  return (
    <AdminPage
      {...p}
      title={name}
      crumbs={[{ href: "/admin/users", label: "People" }]}
      intro={
        <span class="cluster">
          {user.email}
          <Badge tone={stateTone}>{stateLabel}</Badge>
          {user.emailVerified ? null : <Badge tone="warn">Email not confirmed</Badge>}
        </span>
      }
      actions={
        <>
          {may.viewAs ? (
            <Button icon="privacy" opens="view-as">
              View as
            </Button>
          ) : null}
          <Menu label={`Actions for ${name}`}>
            {may.staff ? (
              <MenuItem icon="edit" href={`/profile?user=${user.id}`}>
                Edit profile
              </MenuItem>
            ) : null}
            {may.invite && !user.emailVerified ? (
              <MenuItem icon="mail" action={`${base}/resend-invite`} done="Link sent.">
                Resend link
              </MenuItem>
            ) : null}
            {may.reset ? (
              <MenuItem icon="shield" opens="mfa-reset">
                Reset two-step sign-in
              </MenuItem>
            ) : null}
            {may.disable && user.disabled ? (
              <MenuItem icon="check" action={`${base}/enable`} done="Account enabled.">
                Enable account
              </MenuItem>
            ) : null}
            {may.disable && !user.disabled ? (
              <>
                <MenuItem
                  icon="signout"
                  action={`${base}/sessions/revoke-all`}
                  done="Signed out everywhere."
                  confirm={{
                    title: `Sign ${name} out everywhere?`,
                    body: "They can sign straight back in.",
                    button: "Sign out",
                  }}
                >
                  Sign out everywhere
                </MenuItem>
                <MenuItem icon="clock" opens="leaving">
                  Set a leaving date
                </MenuItem>
                <MenuItem icon="close" opens="disable" danger>
                  Disable account
                </MenuItem>
                <MenuItem icon="trash" opens="offboard" danger>
                  Offboard now
                </MenuItem>
              </>
            ) : null}
          </Menu>
        </>
      }
    >
      <Tabs
        label="About this person"
        items={USER_TABS.map((tab) => ({
          href: path(tab),
          label: TAB_LABELS[tab],
          current: tab === p.tab,
        }))}
      />
      {s.lifecycle.state === "leaving" ? (
        <Note tone="warn">
          Leaves on {ukDate(s.lifecycle.leavesAt!)}
          {s.lifecycle.reason ? ` (${s.lifecycle.reason})` : ""}. The account closes by itself that
          evening.{" "}
          {may.disable ? (
            <ActionButton
              size="sm"
              action={`${base}/leaving`}
              payload={{ date: null }}
              done="Leaving date removed."
            >
              Cancel this
            </ActionButton>
          ) : null}
        </Note>
      ) : null}
      {p.tab === "overview" ? <Overview {...p} mayStaff={may.staff} base={base} /> : null}
      {p.tab === "access" ? <Access {...p} mayEdit={may.roles} base={base} /> : null}
      {p.tab === "sign-in" ? <SignInHelp {...p} may={may} base={base} /> : null}
      {p.tab === "history" ? (
        <History entries={p.activity} email={user.email} viewer={viewer} />
      ) : null}
      {p.tab === "notes" ? (
        <NotesCard
          kind="users"
          id={user.id}
          {...p.records}
          mayRemoveAny={viewer.permissions.includes("*")}
        />
      ) : null}
      {may.viewAs ? (
        <Dialog
          id="view-as"
          title={`View as ${name}`}
          text="You will see their account pages for up to 30 minutes. You cannot change anything, and every page you open is in the audit log."
        >
          <Form action={`${base}/view-as`}>
            <Field
              name="reason"
              id="view-as-reason"
              label="Why do you need to look?"
              required
              maxlength={200}
            />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Start viewing
              </Button>
            </div>
          </Form>
        </Dialog>
      ) : null}
      {may.reset ? (
        <Dialog
          id="mfa-reset"
          title="Reset two-step sign-in"
          text="Removes their authenticator app and passkeys, signs them out everywhere and emails them. Check it really is them first."
        >
          <Form action={`${base}/mfa-reset`} done="Two-step sign-in reset.">
            <Field name="reason" id="mfa-reason" label="Reason" required maxlength={200} />
            <div class="form-actions">
              <Button variant="danger-solid" type="submit">
                Reset two-step sign-in
              </Button>
            </div>
          </Form>
        </Dialog>
      ) : null}
      {may.disable ? (
        <>
          <Dialog
            id="disable"
            title={`Disable ${name}?`}
            text="They are signed out everywhere and cannot sign in. Their roles and organisations stay, ready for when you enable the account again."
          >
            <Form action={`${base}/disable`} done="Account disabled.">
              <Field
                name="reason"
                id="disable-reason"
                label="Reason"
                optional
                maxlength={200}
                hint="Staff see this. The person does not."
              />
              <div class="form-actions">
                <Button variant="danger-solid" type="submit">
                  Disable account
                </Button>
              </div>
            </Form>
          </Dialog>
          <Dialog
            id="leaving"
            title="Set a leaving date"
            text="At the end of that day the account is offboarded: closed, signed out everywhere, and taken out of every role and organisation."
          >
            <Form action={`${base}/leaving`} done="Leaving date set.">
              <Field
                name="date"
                type="date"
                label="Last day"
                required
                value={s.lifecycle.leavesAt?.slice(0, 10)}
              />
              <Field name="reason" id="leaving-reason" label="Reason" optional maxlength={200} />
              <div class="form-actions">
                <Button variant="primary" type="submit">
                  Set date
                </Button>
              </div>
            </Form>
          </Dialog>
          <Dialog id="offboard" title={`Offboard ${name} now?`}>
            <p>This happens straight away:</p>
            <ul class="bullets">
              <li>The account is closed and signed out on every device</li>
              <li>Every connected app loses access</li>
              <li>API keys they made stop working</li>
              <li>
                They leave {plural(s.organisations.length, "organisation")} and lose all roles
              </li>
            </ul>
            <Form action={`${base}/offboard`} done="Offboarded.">
              <Field name="reason" id="offboard-reason" label="Reason" optional maxlength={200} />
              <div class="form-actions">
                <Button variant="danger-solid" type="submit">
                  Offboard now
                </Button>
              </div>
            </Form>
          </Dialog>
        </>
      ) : null}
    </AdminPage>
  );
}

function Overview(p: { user: AdminUser; support: SupportInfo; mayStaff: boolean; base: string }) {
  const { user, support: s } = p;
  return (
    <div class="grid-2">
      <Card title="Details">
        <Facts
          items={[
            ["Access level", <LevelBadge level={user.accessLevel} />],
            ["Job title", user.jobTitle],
            ["Type", typeLabel(user.employeeType)],
            ["Joined", ukDate(user.createdAt)],
            ["Account id", <code class="mono">{user.id}</code>],
          ]}
        />
      </Card>
      <Card title="Organisations">
        {s.organisations.length ? (
          <ul class="rows">
            {s.organisations.map((o) => (
              <Row
                lead={<Avatar name={o.name} size="sm" square />}
                title={o.name}
                text={ORG_ROLE_LABELS[o.role] ?? o.role}
                href={`/admin/orgs/${o.id}`}
              />
            ))}
          </ul>
        ) : (
          <p class="muted">Not in any organisation.</p>
        )}
      </Card>
      {p.mayStaff ? (
        <Card title="Work details">
          <Form action={`${p.base}/staff`} done="Details saved.">
            <Field
              name="jobTitle"
              label="Job title"
              value={user.jobTitle}
              optional
              maxlength={100}
            />
            <Select
              name="employeeType"
              label="Type"
              value={user.employeeType}
              options={EMPLOYEE_TYPE_OPTIONS}
            />
            <div class="form-actions">
              <Button type="submit">Save</Button>
            </div>
          </Form>
        </Card>
      ) : null}
      <Card title="Connected apps">
        {s.apps.length ? (
          <ul class="rows">
            {s.apps.map((app) => (
              <Row icon="link" title={app.name} />
            ))}
          </ul>
        ) : (
          <p class="muted">No apps connected.</p>
        )}
      </Card>
    </div>
  );
}

function Access(p: {
  user: AdminUser;
  levels: Level[];
  roles: Role[];
  catalogue: Catalogue[];
  mayEdit: boolean;
  base: string;
}) {
  const { user, base } = p;
  const labels = new Map(
    p.catalogue.flatMap((g) =>
      g.permissions.map((perm) => [perm.key, `${g.label}: ${perm.label}`]),
    ),
  );
  const label = (key: string) => labels.get(key) ?? key;
  const extra = p.roles.filter((r) => !r.isSystem);
  const systemRoles = user.roleIds.filter((id) => !extra.some((r) => r.id === id));
  return (
    <div class="stack-lg">
      {p.mayEdit && !user.alwaysOwner ? (
        <Card title="Access level" text="One level per person. Each includes everything below it.">
          <Form action={`${base}/roles`} done="Access level saved.">
            <Select
              name="accessLevel"
              label="Level"
              value={user.accessLevel}
              required
              options={levelOptions(p.levels, "Choose a level")}
            />
            <ul class="hint bullets">
              {p.levels.map((l) => (
                <li>
                  <strong>{l.name}</strong>: {l.summary}
                </li>
              ))}
            </ul>
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Save level
              </Button>
            </div>
          </Form>
        </Card>
      ) : (
        <Card title="Access level">
          <p>
            <LevelBadge level={user.accessLevel} />{" "}
            {user.alwaysOwner ? "This account is always an owner." : null}
          </p>
        </Card>
      )}
      {p.mayEdit && extra.length ? (
        <Card title="Extra roles" text="Added on top of the access level.">
          <Form action={`${base}/roles`} done="Roles saved.">
            {systemRoles.map((id) => (
              <input type="checkbox" name="roleIds" value={id} data-list="true" checked hidden />
            ))}
            {extra.map((r) => (
              <Checkbox
                name="roleIds"
                value={r.id}
                list
                label={r.name}
                hint={r.description}
                checked={user.roleIds.includes(r.id)}
              />
            ))}
            <div class="form-actions">
              <Button type="submit">Save roles</Button>
            </div>
          </Form>
        </Card>
      ) : null}
      <Card
        title="Exceptions"
        text="A single permission given or taken away, for this person only."
      >
        {user.overrides.length ? (
          <ul class="rows">
            {user.overrides.map((o) => (
              <Row
                icon={o.effect === "deny" ? "close" : "check"}
                tone={o.effect === "deny" ? "danger" : "ok"}
                title={`${o.effect === "deny" ? "Never" : "Also"} ${label(o.permission)}`}
                text={o.reason}
              >
                {p.mayEdit ? (
                  <ActionButton
                    size="sm"
                    action={`${base}/overrides/delete`}
                    payload={{ permission: o.permission }}
                    done="Exception removed."
                    label={`Remove the exception for ${label(o.permission)}`}
                  >
                    Remove
                  </ActionButton>
                ) : null}
              </Row>
            ))}
          </ul>
        ) : (
          <p class="muted">None.</p>
        )}
        {p.mayEdit ? (
          <div class="form-actions">
            <Button opens="add-override">Add an exception</Button>
          </div>
        ) : null}
      </Card>
      <Card
        title="What this adds up to"
        text={
          user.owner
            ? "Everything, including anything added later."
            : plural(user.permissions.length, "permission")
        }
      >
        {user.owner ? null : (
          <details>
            <summary>See the list</summary>
            <ul class="bullets">
              {user.permissions.map((key) => (
                <li>{label(key)}</li>
              ))}
            </ul>
          </details>
        )}
      </Card>
      <Dialog id="add-override" title="Add an exception">
        <Form action={`${base}/overrides`} done="Exception added.">
          <Field
            name="permission"
            label="Permission"
            required
            attrs={{ list: "permission-list" }}
            hint="Start typing to search."
          />
          <datalist id="permission-list">
            {[...labels].map(([key, text]) => (
              <option value={key}>{text}</option>
            ))}
          </datalist>
          <Select
            name="effect"
            label="This person"
            required
            options={[
              { value: "grant", label: "Can do this" },
              { value: "deny", label: "Can never do this" },
            ]}
          />
          <Field name="reason" id="override-reason" label="Reason" optional maxlength={200} />
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Add exception
            </Button>
          </div>
        </Form>
      </Dialog>
    </div>
  );
}

function SignInHelp(p: {
  user: AdminUser;
  support: SupportInfo;
  sessions: PublicSession[];
  base: string;
  may: { disable: boolean; reset: boolean; invite: boolean };
}) {
  const { support: s, may, base } = p;
  const verdict = diagnose(p.user, s);
  const yes = (on: boolean) => (on ? "On" : <span class="muted">Off</span>);
  return (
    <div class="stack-lg">
      <Note tone={verdict.tone}>{verdict.text}</Note>
      <div class="grid-2">
        <Card title="Ways to sign in">
          <Facts
            items={[
              ["Password", yes(s.signIn.password)],
              ["Google", yes(s.signIn.google)],
              ["Passkeys", s.signIn.passkeys || yes(false)],
              ["Authenticator app", yes(s.signIn.totp)],
              [
                "Trusted browsers",
                <span class="cluster">
                  {s.signIn.trustedDevices}
                  {may.reset && s.signIn.trustedDevices ? (
                    <ActionButton
                      size="sm"
                      action={`${base}/trust/clear`}
                      done="They will be asked for a second step everywhere."
                    >
                      Forget them
                    </ActionButton>
                  ) : null}
                </span>,
              ],
            ]}
          />
        </Card>
        <Card title="Wrong tries" text="The last 30 days.">
          {s.failures.length ? (
            <ul class="rows">
              {s.failures.map((f) => (
                <Row
                  icon="alert"
                  tone="warn"
                  title={FAILURE[f.reason ?? ""] ?? `Could not sign in with ${f.method}`}
                  text={[f.device, f.country].filter(Boolean).join(", ")}
                >
                  <Time at={f.at} />
                </Row>
              ))}
            </ul>
          ) : (
            <p class="muted">None.</p>
          )}
        </Card>
      </div>
      <Card title="Signed in now">
        {p.sessions.length ? (
          <ul class="rows">
            {p.sessions.map((row) => (
              <Row
                icon={row.deviceKind}
                title={row.deviceLabel}
                text={
                  <>
                    {[row.location, row.ipAddress].filter(Boolean).join(", ")}{" "}
                    <Time at={row.lastActiveAt} />
                  </>
                }
              >
                {may.disable ? (
                  <ActionButton
                    size="sm"
                    action={`${base}/sessions/revoke`}
                    payload={{ id: row.id }}
                    done="Signed out."
                    label={`Sign out ${row.deviceLabel}`}
                  >
                    Sign out
                  </ActionButton>
                ) : null}
              </Row>
            ))}
          </ul>
        ) : (
          <p class="muted">Not signed in anywhere.</p>
        )}
      </Card>
      <div class="grid-2">
        <Card title="Emails to them">
          {s.emails.length ? (
            <ul class="rows">
              {s.emails.map((e) => (
                <Row title={e.subject} text={e.error ?? <Time at={e.sentAt} />}>
                  <EmailBadge status={e.status} />
                </Row>
              ))}
            </ul>
          ) : (
            <p class="muted">None sent.</p>
          )}
        </Card>
        <Card title="Account activity">
          {s.events.length ? (
            <ul class="rows">
              {s.events.slice(0, 10).map((e) => (
                <Row
                  icon={e.icon}
                  title={e.title}
                  text={[e.what, e.device, e.location].filter(Boolean).join(", ")}
                >
                  <Time at={e.at} />
                </Row>
              ))}
            </ul>
          ) : (
            <p class="muted">Nothing yet.</p>
          )}
        </Card>
      </div>
    </div>
  );
}

export function EmailBadge({ status }: { status: string }) {
  const tone: Tone = /bounce|fail|complain|suppress/i.test(status)
    ? "danger"
    : /delay/i.test(status)
      ? "warn"
      : /deliver|open|click/i.test(status)
        ? "ok"
        : "neutral";
  return <Badge tone={tone}>{statusLabel(status)}</Badge>;
}

function History(p: { entries: AuditEntry[]; email: string; viewer: AdminBase["viewer"] }) {
  return (
    <Card
      title="What staff did"
      aside={
        p.viewer.can("accounts.audit.view") ? (
          <Button size="sm" href={`/admin/audit?q=${encodeURIComponent(p.email)}`}>
            Open in audit log
          </Button>
        ) : null
      }
    >
      {p.entries.length ? (
        <ul class="rows">
          {p.entries.map((e) => (
            <Row title={actionLabel(e.action)} text={e.actorEmail ?? "System"}>
              <Time at={e.createdAt} />
            </Row>
          ))}
        </ul>
      ) : (
        <p class="muted">Nothing recorded yet.</p>
      )}
    </Card>
  );
}

// ---- Invites

export interface AdminInvite {
  id: string;
  email: string;
  name: string | null;
  jobTitle: string | null;
  roleIds: string[];
  status: string;
  sentAt: string;
  expiresAt: string;
}

export function invitesPage(
  p: AdminBase & { invites: AdminInvite[]; next: string | null; levels: Level[]; roles: Role[] },
) {
  const { viewer, url } = p;
  const send = viewer.can("accounts.invites.send");
  const revoke = viewer.can("accounts.invites.revoke");
  const roleName = new Map(p.roles.map((r) => [r.id, r.name]));
  const q = url.searchParams.get("q");
  return (
    <AdminPage {...p} title="Invites" intro="People asked to join LifeSmart or an organisation.">
      {send ? (
        <Card
          id="invite"
          title="Invite someone"
          text="They get an email with a link to make their account."
        >
          <Form action="/api/admin/invites" done="Invitation sent.">
            <div class="grid-2">
              <Field name="email" type="email" label="Email" required autocomplete="off" />
              <Field name="name" label="Name" optional maxlength={100} autocomplete="off" />
              <Select
                name="accessLevel"
                label="Access level"
                value="staff"
                options={levelOptions(p.levels, "Decide later")}
              />
              <Field name="jobTitle" label="Job title" optional maxlength={100} />
              <Select name="employeeType" label="Type" options={EMPLOYEE_TYPE_OPTIONS} />
            </div>
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Send invitation
              </Button>
            </div>
          </Form>
        </Card>
      ) : null}
      <form class="toolbar" data-filter action="/admin/invites" method="get" role="search">
        <Field name="q" type="search" label="Search" value={q} class="field-search" />
      </form>
      <Card flush>
        <DataTable
          caption="Invitations"
          url={url}
          rows={p.invites}
          empty={
            <EmptyState
              icon="mail"
              title={q ? "No invitations match" : "No invitations yet"}
              text={q ? "Check the spelling." : "Anyone you invite appears here."}
            />
          }
          columns={[
            {
              key: "who",
              label: "Who",
              render: (i) => <Person name={i.name} email={i.email} />,
            },
            {
              key: "roles",
              label: "Access",
              render: (i) => i.roleIds.map((id) => roleName.get(id) ?? id).join(", ") || null,
            },
            {
              key: "status",
              label: "Status",
              render: (i) => (
                <Badge
                  tone={
                    i.status === "accepted" ? "ok" : i.status === "pending" ? "info" : "neutral"
                  }
                >
                  {statusLabel(i.status)}
                </Badge>
              ),
            },
            { key: "sent", label: "Sent", render: (i) => <Time at={i.sentAt} /> },
            {
              key: "do",
              label: "",
              end: true,
              render: (i) =>
                i.status === "accepted" || i.status === "revoked" ? null : (
                  <span class="cluster">
                    {send ? (
                      <ActionButton
                        size="sm"
                        action={`/api/admin/invites/${i.id}/resend`}
                        done="Invitation sent again."
                        label={`Resend the invitation to ${i.email}`}
                      >
                        Resend
                      </ActionButton>
                    ) : null}
                    {revoke ? (
                      <ActionButton
                        size="sm"
                        variant="danger"
                        action={`/api/admin/invites/${i.id}/revoke`}
                        done="Invitation revoked."
                        label={`Revoke the invitation to ${i.email}`}
                        confirm={{
                          title: "Revoke this invitation?",
                          body: `The link sent to ${i.email} stops working.`,
                          button: "Revoke",
                          danger: true,
                        }}
                      >
                        Revoke
                      </ActionButton>
                    ) : null}
                  </span>
                ),
            },
          ]}
        />
      </Card>
      {p.next || url.searchParams.get("cursor") ? (
        <Pager
          summary={plural(p.invites.length, "invitation")}
          previous={url.searchParams.get("cursor") ? withParams(url, { cursor: null }) : null}
          next={p.next ? withParams(url, { cursor: p.next }) : null}
        />
      ) : null}
    </AdminPage>
  );
}

// ---- Access levels and roles

export function rolesPage(p: AdminBase & { roles: Role[] }) {
  const own = p.roles.filter((r) => !r.isSystem);
  const list = (roles: Role[]) => (
    <ul class="rows">
      {roles.map((r) => (
        <Row title={r.name} text={r.description} href={`/admin/roles/${r.id}`}>
          <span class="muted">{plural(r.permissions.length, "permission")}</span>
        </Row>
      ))}
    </ul>
  );
  return (
    <AdminPage
      {...p}
      title="Access levels"
      intro="Who can do what in LifeSmart apps and in this console."
      actions={
        <Button variant="primary" icon="plus" opens="new-role">
          New role
        </Button>
      }
    >
      <div class="stack-lg">
        <Card flush title="Levels" text="Everyone on staff has one. Each includes those below it.">
          {list(p.roles.filter((r) => r.isSystem))}
        </Card>
        <Card flush title="Extra roles" text="Added on top of a level, for a particular job.">
          {own.length ? (
            list(own)
          ) : (
            <EmptyState
              icon="access"
              title="No extra roles"
              text="Make one when a few people need the same extra permissions."
            />
          )}
        </Card>
      </div>
      <Dialog
        id="new-role"
        title="New role"
        text="Name it after the job. You choose the permissions next."
      >
        <Form
          action="/api/admin/roles"
          payload={{ permissions: [] }}
          attrs={{ "data-new-role": "true" }}
        >
          <Field name="name" label="Name" required maxlength={60} />
          <Field name="description" label="Description" optional maxlength={200} />
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Create role
            </Button>
          </div>
        </Form>
      </Dialog>
    </AdminPage>
  );
}

export function rolePage(
  p: AdminBase & {
    role: Role;
    catalogue: Catalogue[];
    members: { id: string; email: string; name: string }[];
  },
) {
  const { role } = p;
  const on = new Set(role.permissions);
  return (
    <AdminPage
      {...p}
      title={role.name}
      intro={role.description}
      crumbs={[{ href: "/admin/roles", label: "Access levels" }]}
      actions={
        role.isSystem ? null : (
          <ActionButton
            variant="danger"
            action={`/api/admin/roles/${role.id}/delete`}
            next="/admin/roles"
            done="Role deleted."
            confirm={{
              title: `Delete ${role.name}?`,
              body: `${plural(p.members.length, "person loses", "people lose")} the permissions it gives.`,
              button: "Delete role",
              danger: true,
            }}
          >
            Delete role
          </ActionButton>
        )
      }
    >
      <div class="stack-lg">
        {role.isSystem ? <Note>This level is built in, so it cannot be changed.</Note> : null}
        <Form action={`/api/admin/roles/${role.id}`} done="Role saved." guard>
          {role.isSystem ? null : (
            <Card title="Name">
              <div class="form">
                <Field name="name" label="Name" value={role.name} required maxlength={60} />
                <Field
                  name="description"
                  label="Description"
                  value={role.description}
                  optional
                  maxlength={200}
                />
              </div>
            </Card>
          )}
          {p.catalogue.map((group) => (
            <Card
              title={group.label}
              text={`${group.permissions.filter((x) => on.has(x.key)).length} of ${group.permissions.length} on`}
            >
              <div class="grid-2">
                {group.permissions.map((perm) => (
                  <Checkbox
                    name="permissions"
                    list
                    value={perm.key}
                    label={perm.label}
                    hint={perm.description}
                    checked={on.has(perm.key)}
                    disabled={role.isSystem}
                  />
                ))}
              </div>
            </Card>
          ))}
          {role.isSystem ? null : (
            <div class="save-bar">
              <Button variant="primary" type="submit">
                Save role
              </Button>
            </div>
          )}
        </Form>
        <Card flush title="Who has it" text={plural(p.members.length, "person", "people")}>
          <ul class="rows">
            {p.members.map((m) => (
              <Row
                lead={<Avatar name={m.name} email={m.email} size="sm" />}
                title={m.name || m.email}
                text={m.email}
                href={`/admin/users/${m.id}`}
              />
            ))}
          </ul>
        </Card>
      </div>
    </AdminPage>
  );
}
