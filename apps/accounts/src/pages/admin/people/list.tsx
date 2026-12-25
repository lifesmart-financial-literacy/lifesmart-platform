import {
  ActionButton,
  Button,
  Card,
  Checkbox,
  type Column,
  DataTable,
  Dialog,
  EmptyState,
  Field,
  Form,
  type Option,
  Pager,
  Person,
  Select,
  Time,
  withParams,
} from "../../../ui/kit";
import {
  type AdminBase,
  AdminPage,
  ExportButton,
  LevelBadge,
  type SavedView,
  SavedViews,
} from "../frame";
import { type AdminUser, type Role, StatusBadge, typeLabel } from "./shared";
import { EMPLOYEE_TYPE_OPTIONS } from "../../../staff";
import { plural, ukDate } from "../../../ui/format";

const STATUS_OPTIONS: Option[] = [
  { value: "", label: "Anyone" },
  { value: "active", label: "Active" },
  { value: "disabled", label: "Disabled" },
];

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
              <EmptyState icon="users" title="No one here yet" text="Invite someone to start.">
                <Button href="/admin/invites#invite">Invite someone</Button>
              </EmptyState>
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
