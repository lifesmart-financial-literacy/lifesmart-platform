import { type AdminBase, AdminPage, ExportButton, type SavedView, SavedViews } from "../frame";
import {
  Button,
  Card,
  Checkbox,
  Choices,
  DataTable,
  EmptyState,
  Field,
  Form,
  Person,
  Select,
} from "../../../ui/kit";
import {
  COUNTRIES,
  KINDS,
  KIND_LABELS,
  type OrgRow,
  POLICIES,
  StatusBadge,
  TOOL_STATUS,
  type Tool,
} from "./shared";
import { ukDate } from "../../../ui/format";

export function orgsPage(p: AdminBase & { orgs: OrgRow[]; views: SavedView[] }) {
  const { url } = p;
  const q = url.searchParams;
  const names = new Map(p.orgs.map((o) => [o.id, o.name]));
  const kind = q.get("kind");
  const status = q.get("status");
  const sort = q.get("sort") || "name";
  const by = sort.replace(/^-/, "");
  const rows = p.orgs
    .filter((o) => (!kind || o.kind === kind) && (!status || o.status === status))
    .sort((a, b) => {
      const order =
        by === "members"
          ? a.memberCount - b.memberCount
          : by === "created"
            ? a.createdAt.localeCompare(b.createdAt)
            : a.name.localeCompare(b.name);
      return sort.startsWith("-") ? -order : order;
    });
  return (
    <AdminPage
      {...p}
      title="Organisations"
      intro="Schools, trusts and businesses that use LifeSmart."
      actions={
        <>
          {p.viewer.can("accounts.users.export") ? (
            <ExportButton action="/api/admin/orgs/export">Export</ExportButton>
          ) : null}
          {p.viewer.can("accounts.orgs.manage") ? (
            <Button variant="primary" icon="plus" href="/admin/orgs/new">
              New organisation
            </Button>
          ) : null}
        </>
      }
    >
      <form class="toolbar" data-filter action="/admin/orgs" method="get" role="search">
        <Field name="q" type="search" label="Search" value={q.get("q")} class="field-search" />
        <Select
          name="kind"
          label="Kind"
          value={kind}
          options={[{ value: "", label: "Any kind" }, ...KINDS]}
        />
        <Select
          name="status"
          label="Status"
          value={status}
          options={[
            { value: "", label: "Any status" },
            { value: "active", label: "Active" },
            { value: "suspended", label: "Suspended" },
          ]}
        />
        <Field name="tag" label="Tag" value={q.get("tag")} />
        <input type="hidden" name="sort" value={q.get("sort") ?? ""} />
        <SavedViews views={p.views} url={url} />
      </form>
      <Card flush>
        <DataTable
          caption="Organisations"
          url={url}
          sort={sort}
          rows={rows}
          empty={
            ["q", "kind", "status", "tag"].some((k) => q.get(k)) ? (
              <EmptyState icon="search" title="No organisations match" text="Try fewer filters.">
                <Button href="/admin/orgs">Clear filters</Button>
              </EmptyState>
            ) : (
              <EmptyState
                icon="building"
                title="No organisations yet"
                text="Add a school or business to give its people access."
              >
                <Button href="/admin/orgs/new">Add an organisation</Button>
              </EmptyState>
            )
          }
          columns={[
            {
              key: "name",
              label: "Name",
              sort: "name",
              render: (o) => (
                <Person
                  name={o.name}
                  email={o.parentId ? `Part of ${names.get(o.parentId) ?? "a trust"}` : o.slug}
                  href={`/admin/orgs/${o.id}`}
                />
              ),
            },
            { key: "kind", label: "Kind", render: (o) => KIND_LABELS[o.kind] ?? o.kind },
            {
              key: "members",
              label: "People",
              sort: "members",
              render: (o) => <span class="num">{o.memberCount}</span>,
            },
            { key: "status", label: "Status", render: (o) => <StatusBadge status={o.status} /> },
            {
              key: "created",
              label: "Added",
              sort: "created",
              render: (o) => ukDate(o.createdAt),
            },
          ]}
        />
      </Card>
    </AdminPage>
  );
}

export function orgNewPage(p: AdminBase & { tools: Tool[]; orgs: OrgRow[] }) {
  return (
    <AdminPage
      {...p}
      narrow
      title="New organisation"
      intro="Set up the basics now. Everything here can be changed later."
      crumbs={[{ href: "/admin/orgs", label: "Organisations" }]}
    >
      <Form action="/api/admin/orgs" done="Organisation created." guard>
        <Card title="About it">
          <div class="form">
            <Field name="name" label="Name" required maxlength={120} />
            <Choices name="kind" legend="Kind" value="school" options={KINDS} />
            <Select name="country" label="Country" value="GB" options={COUNTRIES} />
            <Select
              name="parentId"
              label="Part of"
              optional
              options={[
                { value: "", label: "Nothing, it stands alone" },
                ...p.orgs
                  .filter((o) => o.kind === "trust")
                  .map((o) => ({ value: o.id, label: o.name })),
              ]}
              hint="For schools that belong to a trust."
            />
          </div>
        </Card>
        <Card title="Who can join">
          <div class="form">
            <Choices
              name="signupPolicy"
              legend="Who can join"
              quietLegend
              value="invite"
              options={POLICIES}
            />
            <Field
              name="domains"
              label="Email domains"
              optional
              placeholder="oakfield.sch.uk"
              hint="Separate several with commas."
            />
          </div>
        </Card>
        <Card title="Tools" text="What its people can open.">
          <div class="grid-2">
            {p.tools.map((tool) => (
              <Checkbox name="toolList" value={tool.id} list label={tool.name} />
            ))}
          </div>
          <Select
            name="toolStatus"
            label="Start as"
            value="active"
            options={TOOL_STATUS.filter((o) => o.value !== "paused")}
          />
        </Card>
        <Card title="First person" text="Usually whoever will look after it. They get an email.">
          <div class="form">
            <Field name="firstEmail" type="email" label="Email" optional autocomplete="off" />
            <Field name="firstName" label="Name" optional maxlength={100} autocomplete="off" />
          </div>
        </Card>
        <div class="form-actions">
          <Button variant="primary" size="lg" type="submit">
            Create organisation
          </Button>
          <Button href="/admin/orgs" size="lg">
            Cancel
          </Button>
        </div>
      </Form>
    </AdminPage>
  );
}
