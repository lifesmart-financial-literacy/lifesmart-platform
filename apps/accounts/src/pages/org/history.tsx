import {
  Badge,
  Card,
  DataTable,
  EmptyState,
  Field,
  Pager,
  Person,
  Row,
  Select,
  Stats,
  Time,
  withParams,
} from "../../ui/kit";
import { ExportButton } from "../admin/frame";
import { HISTORY_GROUPS, type HistoryRow } from "../../orgs/history";
import { type OrgBase, OrgPage, apiOf } from "./shared";
import { actionLabel } from "../../labels";

// ---- History

export function HistoryList({ rows, schools }: { rows: HistoryRow[]; schools?: boolean }) {
  if (!rows.length) return <p class="muted">Nothing recorded yet.</p>;
  return (
    <ul class="rows">
      {rows.map((r) => (
        <Row
          wrap
          title={actionLabel(r.action)}
          text={[r.about, r.who ? `by ${r.who}` : "Automatic", schools ? r.organisation : null]
            .filter(Boolean)
            .join(", ")}
        >
          {r.staff ? <Badge tone="info">LifeSmart</Badge> : null}
          <Time at={r.createdAt} />
        </Row>
      ))}
    </ul>
  );
}

export function historyPage(
  p: OrgBase & {
    rows: HistoryRow[];
    next: string | null;
    schools: { id: string; name: string }[];
  },
) {
  const { portal, url } = p;
  const q = url.searchParams;
  return (
    <OrgPage
      {...p}
      title="History"
      intro="Everything anyone changed here, including LifeSmart staff."
      actions={
        <ExportButton action={`${apiOf(portal)}/history/export${url.search}`}>Export</ExportButton>
      }
    >
      <form class="toolbar" data-filter action={url.pathname} method="get" role="search">
        <Field
          name="q"
          type="search"
          label="Search"
          placeholder="Name or email"
          value={q.get("q")}
          class="field-search"
        />
        <Select
          name="kind"
          label="About"
          value={q.get("kind")}
          options={[
            { value: "", label: "Anything" },
            ...Object.entries(HISTORY_GROUPS).map(([value, g]) => ({ value, label: g.label })),
          ]}
        />
        {p.schools.length ? (
          <Select
            name="school"
            label="Organisation"
            value={q.get("school")}
            options={[
              { value: "", label: "All of them" },
              ...p.schools.map((o) => ({ value: o.id, label: o.name })),
            ]}
          />
        ) : null}
        <Field name="from" type="date" label="From" value={q.get("from")} />
        <Field name="to" type="date" label="To" value={q.get("to")} />
      </form>
      <Card>
        <HistoryList rows={p.rows} schools={p.schools.length > 0} />
      </Card>
      {p.next || q.get("cursor") ? (
        <Pager
          summary={q.get("cursor") ? "Older changes" : "Newest first"}
          previous={q.get("cursor") ? withParams(url, { cursor: null }) : null}
          next={p.next ? withParams(url, { cursor: p.next }) : null}
        />
      ) : null}
    </OrgPage>
  );
}

// ---- A trust's schools

export interface School {
  id: string;
  slug: string;
  name: string;
  status: string;
  access: string;
  people: number;
  tools: { name: string; used: number; seats: number | null }[];
}

export function schoolsPage(p: OrgBase & { schools: School[] }) {
  const open = p.schools.filter((s) => s.access !== "none" && s.status === "active");
  return (
    <OrgPage {...p} title="Schools" intro="Each school decides how much its trust can see.">
      <Stats
        items={[
          { label: "Schools", value: p.schools.length },
          { label: "People", value: open.reduce((sum, s) => sum + s.people, 0) },
          {
            label: "Seats used",
            value: open.reduce((sum, s) => sum + s.tools.reduce((n, t) => n + t.used, 0), 0),
          },
        ]}
      />
      <Card flush>
        <DataTable
          caption="Schools in this trust"
          url={p.url}
          rows={p.schools}
          empty={
            <EmptyState
              icon="building"
              title="No schools yet"
              text="Ask LifeSmart to add a school to this trust."
            />
          }
          columns={[
            {
              key: "name",
              label: "School",
              render: (s) => (
                <Person name={s.name} href={open.includes(s) ? `/org/${s.slug}` : undefined} />
              ),
            },
            {
              key: "people",
              label: "People",
              render: (s) => (open.includes(s) ? <span class="num">{s.people}</span> : "Hidden"),
            },
            {
              key: "seats",
              label: "Seats used",
              render: (s) =>
                open.includes(s)
                  ? s.tools
                      .map((t) => `${t.name} ${t.used}${t.seats == null ? "" : ` of ${t.seats}`}`)
                      .join(", ") || "No tools"
                  : "Hidden",
            },
            {
              key: "access",
              label: "You can",
              render: (s) =>
                s.status === "active" ? (
                  { none: "See nothing", view: "Look", manage: "Look and change" }[s.access]
                ) : (
                  <Badge tone="danger">Suspended</Badge>
                ),
            },
          ]}
        />
      </Card>
    </OrgPage>
  );
}
