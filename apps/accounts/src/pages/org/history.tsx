import { t } from "../../i18n";
import {
  Button,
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
  if (!rows.length) return <p class="muted">{t("Nothing recorded yet.")}</p>;
  return (
    <ul class="rows">
      {rows.map((r) => (
        <Row
          wrap
          title={actionLabel(r.action)}
          text={[r.about, r.who ? t`by ${r.who}` : t("Automatic"), schools ? r.organisation : null]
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
      title={t("History")}
      intro={t("Everything anyone changed here, including LifeSmart staff.")}
      actions={
        <ExportButton action={`${apiOf(portal)}/history/export${url.search}`}>
          {t("Export")}
        </ExportButton>
      }
    >
      <form class="toolbar" data-filter action={url.pathname} method="get" role="search">
        <Field
          name="q"
          type="search"
          label={t("Search")}
          placeholder={t("Name or email")}
          value={q.get("q")}
          class="field-search"
        />
        <Select
          name="kind"
          label={t("About")}
          value={q.get("kind")}
          options={[
            { value: "", label: t("Anything") },
            ...Object.entries(HISTORY_GROUPS).map(([value, g]) => ({ value, label: t(g.label) })),
          ]}
        />
        {p.schools.length ? (
          <Select
            name="school"
            label={t("Organisation")}
            value={q.get("school")}
            options={[
              { value: "", label: t("All of them") },
              ...p.schools.map((o) => ({ value: o.id, label: o.name })),
            ]}
          />
        ) : null}
        <Field name="from" type="date" label={t("From")} value={q.get("from")} />
        <Field name="to" type="date" label={t("To")} value={q.get("to")} />
      </form>
      <Card>
        <HistoryList rows={p.rows} schools={p.schools.length > 0} />
      </Card>
      {p.next || q.get("cursor") ? (
        <Pager
          summary={q.get("cursor") ? t("Older changes") : t("Newest first")}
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
    <OrgPage
      {...p}
      title={t("Schools")}
      intro={t("Each school decides how much its trust can see.")}
    >
      <Stats
        items={[
          { label: t("Schools"), value: p.schools.length },
          { label: t("People"), value: open.reduce((sum, s) => sum + s.people, 0) },
          {
            label: t("Seats used"),
            value: open.reduce((sum, s) => sum + s.tools.reduce((n, tool) => n + tool.used, 0), 0),
          },
        ]}
      />
      <Card flush>
        <DataTable
          caption={t("Schools in this trust")}
          url={p.url}
          rows={p.schools}
          empty={
            <EmptyState
              icon="building"
              title={t("No schools yet")}
              text={t("Ask LifeSmart to add a school to this trust.")}
            >
              <Button href="/help?topic=other#contact">{t("Ask us")}</Button>
            </EmptyState>
          }
          columns={[
            {
              key: "name",
              label: t("School"),
              render: (s) => (
                <Person name={s.name} href={open.includes(s) ? `/org/${s.slug}` : undefined} />
              ),
            },
            {
              key: "people",
              label: t("People"),
              render: (s) => (open.includes(s) ? <span class="num">{s.people}</span> : t("Hidden")),
            },
            {
              key: "seats",
              label: t("Seats used"),
              render: (s) =>
                open.includes(s)
                  ? s.tools
                      .map((tool) =>
                        tool.seats == null
                          ? `${tool.name} ${tool.used}`
                          : t`${tool.name} ${tool.used} of ${tool.seats}`,
                      )
                      .join(", ") || t("No tools")
                  : t("Hidden"),
            },
            {
              key: "access",
              label: t("You can"),
              render: (s) =>
                s.status === "active" ? (
                  { none: t("See nothing"), view: t("Look"), manage: t("Look and change") }[
                    s.access
                  ]
                ) : (
                  <Badge tone="danger">{t("Suspended")}</Badge>
                ),
            },
          ]}
        />
      </Card>
    </OrgPage>
  );
}
