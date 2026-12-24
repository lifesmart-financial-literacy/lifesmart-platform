import type { OrganisationAgreement } from "../governance/policies";
import type { Child, PropsWithChildren } from "hono/jsx";
import { actionLabel } from "../labels";
import type { TemplateFull } from "./admin/platform";
import { KIND_LABELS } from "./admin/orgs";
import { ExportButton } from "./admin/frame";
import { HISTORY_GROUPS, type HistoryRow } from "../orgs/history";
import { CONTACT_KINDS, type ContactKind, type Portal } from "../orgs/portal";
import { type AccessRequest, type OrgRequest, requestText } from "../orgs/requests";
import { seatState } from "../orgs/seats";
import { txtValue } from "../orgs/domains";
import { plural, ukDate } from "../ui/format";
import type { Site } from "../ui/document";
import { Icon, type IconName } from "../ui/icons";
import type { Tone } from "../ui/kit";
import {
  ActionButton,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Choices,
  CopyText,
  DataTable,
  Dialog,
  EmptyState,
  Facts,
  Field,
  Form,
  Note,
  Pager,
  Person,
  Row,
  Select,
  Stats,
  TextArea,
  Time,
  withParams,
} from "../ui/kit";
import type { NavItem, PageProps } from "../ui/layout";
import { ORG_ROLE_LABELS, Shell } from "../ui/layout";
import type { Viewer } from "../viewer";

export interface OrgBase {
  site: Site;
  viewer: Viewer;
  url: URL;
  portal: Portal;
  logo: string | null;
  /** Requests waiting for this organisation to answer. */
  waiting: number;
}
export interface Group {
  id: string;
  name: string;
  kind: string;
  parentId: string | null;
  people: number;
}
/** One tool the organisation has, and how full it is. */
export interface ToolUse {
  id: string;
  name: string;
  status: string;
  seats: number | null;
  used: number;
  endsAt: string | null;
  graceDays: number;
  restricted: boolean;
}

const GROUP_KINDS = [
  { value: "department", label: "Department" },
  { value: "team", label: "Team" },
  { value: "class", label: "Class" },
  { value: "year", label: "Year group" },
];
const groupKind = (kind: string) => GROUP_KINDS.find((k) => k.value === kind)?.label ?? kind;
const apiOf = (p: Portal) => `/api/orgs/${p.org.id}`;
const baseOf = (p: Portal) => `/org/${p.org.slug}`;
const isTrust = (p: Portal) => p.org.kind === "trust";

export function OrgPage(props: PropsWithChildren<PageProps & OrgBase>) {
  const { portal } = props;
  const base = baseOf(portal);
  const item = (path: string, label: string, icon: IconName, more?: Partial<NavItem>): NavItem => ({
    href: `${base}${path}`,
    label,
    icon,
    deep: path !== "",
    ...more,
  });
  const people = [
    item("/people", "People", "users", { dock: true }),
    item("/groups", "Groups", "list", { dock: portal.role === "manager" }),
  ];
  const groups =
    portal.role === "manager"
      ? [{ items: [people[1]!] }]
      : [
          {
            items: [
              item("", "Overview", "home", { dock: true }),
              ...people,
              item("/tools", "Tools", "apps", { dock: true }),
              item("/requests", "Requests", "mail", { count: props.waiting }),
              ...(isTrust(portal) ? [item("/schools", "Schools", "building")] : []),
            ],
          },
          {
            title: "Set up",
            items: [
              item("/domains", "Domains", "globe"),
              item("/security", "Sign-in rules", "shield"),
              item("/sign-on", "Single sign-on", "key"),
              item("/directory", "Directory", "download"),
              item("/branding", "Branding", "palette"),
              item("/settings", "Settings", "edit"),
              item("/history", "History", "clock"),
            ],
          },
        ];
  const name = portal.settings.displayName ?? portal.org.name;
  return (
    <Shell
      {...props}
      groups={groups}
      navLabel="Organisation"
      home
      theme={portal.settings.colour}
      banner={
        portal.trust ? (
          <Note>
            You are here through{" "}
            <a href={`/org/${portal.trust.slug}/schools`}>{portal.trust.name}</a>.
            {portal.manage ? "" : " You can look, but not change anything."}
          </Note>
        ) : null
      }
      railTop={
        <div class="org-button">
          <Avatar name={name} image={props.logo} size="sm" square />
          <span>
            <strong>{name}</strong>
            <small>
              {portal.trust
                ? "Through your trust"
                : portal.role === "manager"
                  ? "Group manager"
                  : ORG_ROLE_LABELS[portal.role]}
            </small>
          </span>
        </div>
      }
    />
  );
}

// ---- Overview

const DAY = 86_400_000;
const daysTo = (iso: string) => Math.ceil((Date.parse(iso) - Date.now()) / DAY);

function toolState(t: ToolUse): { label: string; tone: Tone } {
  if (t.status === "paused") return { label: "Paused", tone: "neutral" };
  if (t.endsAt && daysTo(t.endsAt) <= 0) {
    const last = Date.parse(t.endsAt) + t.graceDays * DAY;
    return last > Date.now()
      ? { label: `Ended, works until ${ukDate(new Date(last))}`, tone: "danger" }
      : { label: "Ended", tone: "danger" };
  }
  if (t.endsAt && daysTo(t.endsAt) <= 30) {
    return { label: `Ends in ${plural(daysTo(t.endsAt), "day")}`, tone: "warn" };
  }
  return t.status === "trial" ? { label: "Trial", tone: "info" } : { label: "On", tone: "ok" };
}

function Seats({ tool }: { tool: ToolUse }) {
  if (tool.seats == null) return <>{plural(tool.used, "person", "people")}, no limit</>;
  const state = seatState(tool.used, tool.seats);
  return (
    <span class="seats">
      <span>
        {tool.used} of {plural(tool.seats, "seat")}
        {state === "full" ? ", full" : state === "over" ? ", over" : ""}
      </span>
      <progress
        class={
          state === "ok" ? "progress" : `progress progress-${state === "low" ? "warn" : "danger"}`
        }
        max={Math.max(tool.seats, 1)}
        value={Math.min(tool.used, tool.seats)}
        aria-label={`${tool.name} seats used`}
      />
    </span>
  );
}

export function overviewPage(
  p: OrgBase & {
    tools: ToolUse[];
    history: HistoryRow[];
    groups: number;
    agreement: OrganisationAgreement | null;
  },
) {
  const { portal } = p;
  const { org } = portal;
  const base = baseOf(portal);
  const todo: { text: string; href: string; button: string }[] = [];
  if (p.agreement?.due && portal.owner && !portal.trust) {
    todo.push({
      text: p.agreement.accepted
        ? "Our data processing agreement has changed. Please read it and agree again."
        : "Agree to our data processing agreement.",
      href: `${base}/settings#agreement`,
      button: "Read it",
    });
  }
  if (p.waiting) {
    todo.push({
      text: `${plural(p.waiting, "person is", "people are")} waiting for a tool.`,
      href: `${base}/requests`,
      button: "Answer",
    });
  }
  for (const t of p.tools) {
    if (t.status === "paused") continue;
    if (t.endsAt && daysTo(t.endsAt) <= 30) {
      todo.push({
        text: `${t.name} ${daysTo(t.endsAt) > 0 ? `ends on ${ukDate(t.endsAt)}` : "has ended"}.`,
        href: `${base}/tools`,
        button: "Renew",
      });
    }
    const state = seatState(t.used, t.seats);
    if (state !== "ok") {
      todo.push({
        text: `${t.name} has used ${t.used} of its ${plural(t.seats!, "seat")}.`,
        href: `${base}/tools`,
        button: "See seats",
      });
    }
  }
  const unproven = org.domains.filter((d) => !d.verifiedAt);
  if (unproven.length) {
    todo.push({
      text: `${unproven.map((d) => d.domain).join(", ")} ${unproven.length === 1 ? "is" : "are"} not proven yet.`,
      href: `${base}/domains`,
      button: "Finish",
    });
  }
  if (org.members.filter((m) => m.role === "owner").length < 2) {
    todo.push({
      text: "Only one person is an owner. Add a second, in case they leave.",
      href: `${base}/people`,
      button: "Choose",
    });
  }
  return (
    <OrgPage {...p} title="Overview" intro={`${org.name} on LifeSmart.`}>
      <Stats
        items={[
          { label: "People", value: org.members.length, href: `${base}/people` },
          { label: "Invited", value: org.invites.length, href: `${base}/people` },
          { label: "Groups", value: p.groups, href: `${base}/groups` },
          {
            label: "Tools on",
            value: p.tools.filter((t) => t.status !== "paused").length,
            href: `${base}/tools`,
          },
        ]}
      />
      {todo.length ? (
        <Card title="To do">
          <ul class="rows">
            {todo.map((t) => (
              <Row wrap icon="alert" tone="warn" title={t.text}>
                <Button size="sm" href={t.href} label={`${t.button}: ${t.text}`}>
                  {t.button}
                </Button>
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      <div class="grid-2">
        <Card title="Tools">
          {p.tools.length ? (
            <ul class="rows">
              {p.tools.map((t) => (
                <Row
                  icon="apps"
                  title={t.name}
                  text={<Seats tool={t} />}
                  href={`${base}/tools/${t.id}`}
                />
              ))}
            </ul>
          ) : (
            <EmptyState icon="apps" title="No tools yet" text="Ask LifeSmart to turn one on.">
              <Button href={`${base}/tools`}>See the tools</Button>
            </EmptyState>
          )}
        </Card>
        <Card
          title="Recent changes"
          aside={
            <Button size="sm" variant="quiet" href={`${base}/history`}>
              All history
            </Button>
          }
        >
          <HistoryList rows={p.history} />
        </Card>
      </div>
    </OrgPage>
  );
}

// ---- People

const ROLE_HELP =
  "Owners do everything. Admins run people, groups and tools. Members use the tools.";

export function peoplePage(p: OrgBase & { groupsOf: Map<string, string[]> }) {
  const { portal, url } = p;
  const { org, manage, owner } = portal;
  const api = apiOf(portal);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const role = url.searchParams.get("role");
  const roles = Object.entries(ORG_ROLE_LABELS)
    .filter(([value]) => owner || value !== "owner")
    .map(([value, label]) => ({ value, label }));
  const rows = org.members
    .filter(
      (m) =>
        (!role || m.role === role) &&
        (!q || `${m.name ?? ""} ${m.email ?? ""}`.toLowerCase().includes(q)),
    )
    .sort((a, b) => (a.name || a.email || "").localeCompare(b.name || b.email || ""));
  const size = 50;
  const from = Math.max(0, Number(url.searchParams.get("offset")) || 0);
  const shown = rows.slice(from, from + size);
  return (
    <OrgPage
      {...p}
      title="People"
      intro={ROLE_HELP}
      actions={
        manage ? (
          <Button variant="primary" icon="plus" opens="invite">
            Invite people
          </Button>
        ) : null
      }
    >
      {org.invites.length ? (
        <Card title="Waiting to join" id="invites">
          <ul class="rows">
            {org.invites.map((i) => (
              <Row
                wrap
                icon="mail"
                title={i.name || i.email}
                text={`${i.name ? `${i.email}, ` : ""}${ORG_ROLE_LABELS[i.role] ?? i.role}. ${
                  i.expiresAt.getTime() < Date.now() ? "Ran out" : "Runs out"
                } ${ukDate(i.expiresAt)}`}
              >
                {manage && (owner || i.role !== "owner") ? (
                  <>
                    <ActionButton
                      size="sm"
                      action={`${api}/invites/${i.id}/resend`}
                      done="Invitation sent again."
                      label={`Send again to ${i.email}`}
                    >
                      Send again
                    </ActionButton>
                    <ActionButton
                      size="sm"
                      variant="danger"
                      action={`${api}/invites/${i.id}/cancel`}
                      done="Invitation cancelled."
                      label={`Cancel the invitation to ${i.email}`}
                    >
                      Cancel
                    </ActionButton>
                  </>
                ) : null}
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      <form class="toolbar" data-filter action={url.pathname} method="get" role="search">
        <Field
          name="q"
          type="search"
          label="Search"
          value={url.searchParams.get("q")}
          class="field-search"
        />
        <Select
          name="role"
          label="Role"
          value={role}
          options={[
            { value: "", label: "Any role" },
            ...Object.entries(ORG_ROLE_LABELS).map(([value, label]) => ({ value, label })),
          ]}
        />
      </form>
      <Card flush>
        <DataTable
          caption={`People in ${org.name}`}
          url={url}
          rows={shown}
          empty={
            <EmptyState icon="search" title="Nobody matches" text="Try fewer filters.">
              <Button href={url.pathname}>Clear filters</Button>
            </EmptyState>
          }
          columns={[
            {
              key: "who",
              label: "Name",
              render: (m) => <Person name={m.name} email={m.email} />,
            },
            {
              key: "groups",
              label: "Groups",
              render: (m) =>
                p.groupsOf.get(m.userId)?.join(", ") ?? <span class="muted">None</span>,
            },
            {
              key: "role",
              label: "Role",
              render: (m) =>
                manage && (owner || m.role !== "owner") ? (
                  <form
                    data-action={`${api}/members/${m.userId}`}
                    data-autosave="true"
                    data-done="Role changed."
                  >
                    <select
                      class="input input-sm"
                      name="role"
                      required
                      aria-label={`Role for ${m.name || m.email}`}
                    >
                      {roles.map((r) => (
                        <option value={r.value} selected={r.value === m.role}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </form>
                ) : (
                  (ORG_ROLE_LABELS[m.role] ?? m.role)
                ),
            },
            { key: "joined", label: "Joined", render: (m) => ukDate(m.createdAt) },
            {
              key: "do",
              label: "",
              end: true,
              render: (m) => {
                if (!manage || (!owner && m.role === "owner")) return null;
                const self = m.userId === p.viewer.id;
                const who = m.name || m.email || "them";
                return (
                  <ActionButton
                    size="sm"
                    variant="danger"
                    action={`${api}/members/${m.userId}/remove`}
                    done={self ? `You have left ${org.name}.` : `Removed ${who}.`}
                    label={self ? `Leave ${org.name}` : `Remove ${who}`}
                    confirm={{
                      title: self ? `Leave ${org.name}?` : `Remove ${who}?`,
                      body: `${self ? "You lose" : "They lose"} access to its tools and leave its groups. ${self ? "Your" : "Their"} LifeSmart account stays.`,
                      button: self ? "Leave" : "Remove",
                      danger: true,
                    }}
                  >
                    {self ? "Leave" : "Remove"}
                  </ActionButton>
                );
              },
            },
          ]}
        />
      </Card>
      {rows.length > size ? (
        <Pager
          summary={`${from + 1} to ${from + shown.length} of ${rows.length}`}
          previous={from ? withParams(url, { offset: String(Math.max(0, from - size)) }) : null}
          next={from + size < rows.length ? withParams(url, { offset: String(from + size) }) : null}
        />
      ) : null}
      {manage ? (
        <Dialog
          id="invite"
          title="Invite people"
          text="Each person gets an email and joins once they accept."
        >
          <Form action={`${api}/invites`} done="Invitations sent.">
            <TextArea
              name="emails"
              label="Email addresses"
              required
              maxlength={10_000}
              hint="Up to 50, with commas, spaces or new lines between them. You can paste from a spreadsheet."
            />
            <Select name="role" id="invite-role" label="Role" value="member" options={roles} />
            <p class="hint">{ROLE_HELP}</p>
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Send invitations
              </Button>
            </div>
          </Form>
        </Dialog>
      ) : null}
    </OrgPage>
  );
}

// ---- Groups

const GroupFields = ({ group, groups }: { group?: Group; groups: Group[] }) => (
  <>
    <Field name="name" id="group-name" label="Name" required maxlength={80} value={group?.name} />
    <Select
      name="kind"
      id="group-kind"
      label="Kind"
      required
      value={group?.kind ?? "class"}
      options={GROUP_KINDS}
    />
    <Select
      name="parentId"
      id="group-parent"
      label="Inside"
      optional
      value={group?.parentId}
      options={[
        { value: "", label: "Nothing, it stands alone" },
        ...groups
          .filter((g) => !g.parentId && g.id !== group?.id)
          .map((g) => ({ value: g.id, label: g.name })),
      ]}
      hint="A tool shared with a group is shared with the groups inside it too."
    />
  </>
);

export function groupsPage(p: OrgBase & { groups: Group[] }) {
  const { portal } = p;
  const mine = portal.role === "manager";
  const shown = p.groups.filter((g) => !mine || portal.groups.includes(g.id));
  const top = shown.filter((g) => !g.parentId || !shown.some((o) => o.id === g.parentId));
  const row = (g: Group, inside?: Group): Child => (
    <Row
      icon={inside ? undefined : "users"}
      title={inside ? `${inside.name}: ${g.name}` : g.name}
      text={`${groupKind(g.kind)}, ${plural(g.people, "person", "people")}`}
      href={`${baseOf(portal)}/groups/${g.id}`}
    />
  );
  return (
    <OrgPage
      {...p}
      title="Groups"
      intro={
        mine
          ? "The groups you look after."
          : "Departments, teams and classes. Share tools with a whole group at once, and let someone else look after who is in it."
      }
      actions={
        portal.manage ? (
          <Button variant="primary" icon="plus" opens="new-group">
            New group
          </Button>
        ) : null
      }
    >
      <Card>
        {shown.length ? (
          <ul class="rows">
            {top.flatMap((g) => [
              row(g),
              ...shown.filter((o) => o.parentId === g.id).map((o) => row(o, g)),
            ])}
          </ul>
        ) : (
          <EmptyState
            icon="users"
            title="No groups yet"
            text="Add one for each department or class that needs its own tools."
          />
        )}
      </Card>
      {portal.manage ? (
        <Dialog id="new-group" title="New group">
          <Form action={`${apiOf(portal)}/groups`} done="Group created.">
            <GroupFields groups={p.groups} />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Create group
              </Button>
            </div>
          </Form>
        </Dialog>
      ) : null}
    </OrgPage>
  );
}

/** A long list of tick boxes with a filter above it. */
function Picker(props: {
  id: string;
  name: string;
  label: string;
  options: { value: string; label: string; hint?: string; checked?: boolean }[];
}) {
  return (
    <fieldset class="field" data-field={props.name}>
      <legend>{props.label}</legend>
      {props.options.length > 8 ? (
        <input
          class="input"
          type="search"
          placeholder="Filter"
          aria-label={`Filter ${props.label.toLowerCase()}`}
          data-filter-list={props.id}
        />
      ) : null}
      <ul class="picker" id={props.id}>
        {props.options.map((o) => (
          <li data-name={`${o.label} ${o.hint ?? ""}`}>
            <Checkbox
              name={props.name}
              value={o.value}
              list
              label={o.label}
              hint={o.hint}
              checked={o.checked}
            />
          </li>
        ))}
      </ul>
      <p class="field-error" hidden />
    </fieldset>
  );
}

export function groupPage(
  p: OrgBase & {
    group: Group;
    groups: Group[];
    people: { userId: string; name: string | null; email: string; manager: boolean }[];
    tools: string[];
  },
) {
  const { portal, group } = p;
  const api = `${apiOf(portal)}/groups/${group.id}`;
  const inside = new Set(p.people.map((m) => m.userId));
  const others = portal.org.members.filter((m) => !inside.has(m.userId));
  const mayChange = portal.manage || portal.role === "manager";
  return (
    <OrgPage
      {...p}
      title={group.name}
      crumbs={[{ href: `${baseOf(portal)}/groups`, label: "Groups" }]}
      intro={`${groupKind(group.kind)}. ${
        p.tools.length ? `Shares ${p.tools.join(", ")}.` : "No tools are shared with it on its own."
      }`}
      actions={
        mayChange ? (
          <Button variant="primary" icon="plus" opens="add-people" disabled={!others.length}>
            Add people
          </Button>
        ) : null
      }
    >
      <Card flush>
        <DataTable
          caption={`People in ${group.name}`}
          url={p.url}
          rows={p.people}
          empty={<EmptyState icon="users" title="Nobody here yet" text="Add the first people." />}
          columns={[
            {
              key: "who",
              label: "Name",
              render: (m) => <Person name={m.name} email={m.email} />,
            },
            {
              key: "manager",
              label: "Role in the group",
              render: (m) => (m.manager ? <Badge tone="info">Manager</Badge> : "Member"),
            },
            {
              key: "do",
              label: "",
              end: true,
              render: (m) => (
                <span class="cluster">
                  {portal.manage ? (
                    <ActionButton
                      size="sm"
                      action={`${api}/people/${m.userId}`}
                      payload={{ manager: !m.manager }}
                      done={m.manager ? "No longer a manager." : "They can now manage this group."}
                      label={`${m.manager ? "Stop managing" : "Make manager"}: ${m.name || m.email}`}
                    >
                      {m.manager ? "Stop managing" : "Make manager"}
                    </ActionButton>
                  ) : null}
                  {mayChange ? (
                    <ActionButton
                      size="sm"
                      variant="danger"
                      action={`${api}/people/${m.userId}`}
                      payload={{ remove: true }}
                      done={`Removed ${m.name || m.email}.`}
                      label={`Remove ${m.name || m.email} from ${group.name}`}
                    >
                      Remove
                    </ActionButton>
                  ) : null}
                </span>
              ),
            },
          ]}
        />
      </Card>
      {portal.manage ? (
        <Card title="Group settings">
          <Form action={api} done="Group saved." guard>
            <GroupFields group={group} groups={p.groups} />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Save group
              </Button>
              <ActionButton
                variant="danger"
                action={`${api}/remove`}
                done="Group deleted."
                confirm={{
                  title: `Delete ${group.name}?`,
                  body: "Its people stay in the organisation, but lose any tool only this group gave them.",
                  button: "Delete group",
                  danger: true,
                }}
              >
                Delete group
              </ActionButton>
            </div>
          </Form>
        </Card>
      ) : null}
      {mayChange ? (
        <Dialog id="add-people" title={`Add people to ${group.name}`}>
          <Form action={`${api}/people`} done="Added.">
            <Picker
              id="pick-people"
              name="userIds"
              label="People"
              options={others.map((m) => ({
                value: m.userId,
                label: m.name || m.email || "Unknown",
                hint: m.name ? (m.email ?? undefined) : undefined,
              }))}
            />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Add to group
              </Button>
            </div>
          </Form>
        </Dialog>
      ) : null}
    </OrgPage>
  );
}

// ---- Tools and seats

function AskDialog(props: {
  portal: Portal;
  id: string;
  kind: "seats" | "tool" | "renewal";
  tool: { id: string; name: string };
  used?: number;
}) {
  const { kind, tool, id } = props;
  const title = {
    seats: `More seats for ${tool.name}`,
    tool: `Ask for ${tool.name}`,
    renewal: `Renew ${tool.name}`,
  }[kind];
  return (
    <Dialog id={id} title={title} text="This goes to LifeSmart. The answer comes by email.">
      <Form
        action={`${apiOf(props.portal)}/requests`}
        payload={{ kind, toolId: tool.id }}
        done="Sent to LifeSmart."
      >
        <Field
          name="seats"
          id={`${id}-seats`}
          type="number"
          label={kind === "seats" ? "Seats you need in total" : "Seats you need"}
          required={kind === "seats"}
          optional={kind !== "seats"}
          attrs={{ min: 1, max: 100_000 }}
        />
        <TextArea
          name="note"
          id={`${id}-note`}
          label="Anything we should know"
          optional
          maxlength={1000}
        />
        <div class="form-actions">
          <Button variant="primary" type="submit">
            Send request
          </Button>
        </div>
      </Form>
    </Dialog>
  );
}

export function toolsPage(
  p: OrgBase & { tools: ToolUse[]; more: { id: string; name: string }[]; asks: OrgRequest[] },
) {
  const { portal } = p;
  const base = baseOf(portal);
  const asked = (kind: string, tool: string) =>
    p.asks.some((a) => a.status === "waiting" && a.kind === kind && a.toolId === tool);
  return (
    <OrgPage
      {...p}
      title="Tools and seats"
      intro="One seat is one person who can open the tool. Owners and admins can open them all."
    >
      {p.tools.map((t) => {
        const state = toolState(t);
        return (
          <Card
            title={t.name}
            id={`tool-${t.id}`}
            text={
              <>
                {t.restricted ? "Only some people can open it." : "Everyone here can open it."}
                {t.endsAt && daysTo(t.endsAt) > 0 ? ` Ends on ${ukDate(t.endsAt)}.` : ""}
              </>
            }
            aside={<Badge tone={state.tone}>{state.label}</Badge>}
          >
            <Seats tool={t} />
            <div class="form-actions">
              <Button href={`${base}/tools/${t.id}`} label={`Who can open it: ${t.name}`}>
                Who can open it
              </Button>
              {!portal.manage ? null : asked("seats", t.id) ? (
                <Badge tone="info">More seats asked for</Badge>
              ) : t.seats != null ? (
                <Button opens={`seats-${t.id}`} label={`Ask for more seats for ${t.name}`}>
                  Ask for more seats
                </Button>
              ) : null}
              {!portal.manage || !t.endsAt ? null : asked("renewal", t.id) ? (
                <Badge tone="info">Renewal asked for</Badge>
              ) : (
                <Button opens={`renew-${t.id}`} label={`Ask to renew ${t.name}`}>
                  Ask to renew
                </Button>
              )}
            </div>
            <AskDialog portal={portal} id={`seats-${t.id}`} kind="seats" tool={t} />
            <AskDialog portal={portal} id={`renew-${t.id}`} kind="renewal" tool={t} />
          </Card>
        );
      })}
      {p.more.length ? (
        <Card title="Other LifeSmart tools">
          <ul class="rows">
            {p.more.map((t) => (
              <Row icon="apps" title={t.name}>
                {asked("tool", t.id) ? (
                  <Badge tone="info">Asked for</Badge>
                ) : portal.manage ? (
                  <Button size="sm" opens={`ask-${t.id}`} label={`Ask for it: ${t.name}`}>
                    Ask for it
                  </Button>
                ) : null}
              </Row>
            ))}
          </ul>
          {p.more.map((t) => (
            <AskDialog portal={portal} id={`ask-${t.id}`} kind="tool" tool={t} />
          ))}
        </Card>
      ) : null}
    </OrgPage>
  );
}

export function toolPage(
  p: OrgBase & {
    tool: ToolUse;
    groups: Group[];
    shared: { groups: string[]; people: string[] };
    users: string[];
  },
) {
  const { portal, tool } = p;
  const { org } = portal;
  const using = new Set(p.users);
  const users = org.members.filter((m) => using.has(m.userId));
  const state = toolState(tool);
  return (
    <OrgPage
      {...p}
      title={tool.name}
      crumbs={[{ href: `${baseOf(portal)}/tools`, label: "Tools and seats" }]}
      intro={
        <span class="cluster">
          <Badge tone={state.tone}>{state.label}</Badge>
          <Seats tool={tool} />
        </span>
      }
    >
      {portal.manage ? (
        <Card title="Who can open it">
          <Form
            action={`${apiOf(portal)}/tools/${tool.id}/access`}
            done={`${tool.name} saved.`}
            guard
          >
            <Choices
              name="who"
              legend={`Who can open ${tool.name}`}
              value={tool.restricted ? "some" : "everyone"}
              options={[
                { value: "everyone", label: "Everyone here" },
                { value: "some", label: "Only the people and groups below" },
              ]}
              hint="Owners and admins can always open it, and use a seat."
            />
            <div class="grid-2">
              {p.groups.length ? (
                <Picker
                  id="pick-groups"
                  name="groupIds"
                  label="Groups"
                  options={p.groups.map((g) => ({
                    value: g.id,
                    label: g.name,
                    hint: plural(g.people, "person", "people"),
                    checked: p.shared.groups.includes(g.id),
                  }))}
                />
              ) : (
                <p class="hint">
                  No groups yet. <a href={`${baseOf(portal)}/groups`}>Add one</a> to share a tool
                  with a class or team.
                </p>
              )}
              <Picker
                id="pick-users"
                name="userIds"
                label="People"
                options={org.members
                  .filter((m) => m.role === "member")
                  .map((m) => ({
                    value: m.userId,
                    label: m.name || m.email || "Unknown",
                    hint: m.name ? (m.email ?? undefined) : undefined,
                    checked: p.shared.people.includes(m.userId),
                  }))}
              />
            </div>
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Save who can open it
              </Button>
            </div>
          </Form>
        </Card>
      ) : null}
      <Card title={`${plural(users.length, "person", "people")} can open it now`}>
        <ul class="rows">
          {users.slice(0, 200).map((m) => (
            <Row
              title={m.name || m.email}
              text={m.name ? m.email : undefined}
              lead={<Avatar name={m.name} email={m.email} size="sm" />}
            >
              {m.role === "member" ? null : <Badge>{ORG_ROLE_LABELS[m.role]}</Badge>}
            </Row>
          ))}
        </ul>
        {users.length > 200 ? <p class="muted">And {users.length - 200} more.</p> : null}
      </Card>
    </OrgPage>
  );
}

// ---- Requests

const ANSWER: Record<string, { label: string; tone: Tone }> = {
  waiting: { label: "Waiting", tone: "warn" },
  approved: { label: "Approved", tone: "ok" },
  done: { label: "Yes", tone: "ok" },
  denied: { label: "Turned down", tone: "neutral" },
  declined: { label: "Not this time", tone: "neutral" },
};

/** One question and its answer buttons. Staff see the same thing in the console. */
export function AccessRow(props: { request: AccessRequest; action: string | null; org?: boolean }) {
  const r = props.request;
  const who = r.name || r.email;
  const dialog = (approve: boolean) => (
    <Dialog
      id={`${approve ? "yes" : "no"}-${r.id}`}
      title={approve ? `Give ${who} ${r.appName}?` : `Turn down ${who}?`}
      text="We email them your answer."
    >
      <Form action={props.action!} payload={{ approve }} done="Answered.">
        <TextArea
          name="reply"
          id={`${approve ? "yes" : "no"}-${r.id}-reply`}
          label="Message to them"
          optional
          maxlength={500}
        />
        <div class="form-actions">
          <Button variant={approve ? "primary" : "danger"} type="submit">
            {approve ? "Give access" : "Turn down"}
          </Button>
        </div>
      </Form>
    </Dialog>
  );
  return (
    <Row
      wrap
      icon="user"
      title={`${who} asked for ${r.appName}`}
      text={
        <>
          {r.name ? `${r.email}. ` : ""}
          {props.org && r.organisationName ? `${r.organisationName}. ` : ""}
          {r.reason ? `"${r.reason}", ` : ""}
          <Time at={r.createdAt} />
          {r.decidedBy ? `. Answered by ${r.decidedBy}` : ""}
          {r.reply ? `: "${r.reply}"` : ""}
        </>
      }
    >
      {r.status !== "waiting" || !props.action ? (
        <Badge tone={ANSWER[r.status]!.tone}>{ANSWER[r.status]!.label}</Badge>
      ) : (
        <>
          <Button size="sm" variant="primary" opens={`yes-${r.id}`} label={`Approve ${who}`}>
            Approve
          </Button>
          <Button size="sm" opens={`no-${r.id}`} label={`Turn down ${who}`}>
            Turn down
          </Button>
          {dialog(true)}
          {dialog(false)}
        </>
      )}
    </Row>
  );
}

export function requestsPage(p: OrgBase & { access: AccessRequest[]; asks: OrgRequest[] }) {
  const { portal } = p;
  const waiting = p.access.filter((r) => r.status === "waiting");
  const answered = p.access.filter((r) => r.status !== "waiting");
  const row = (r: AccessRequest) => (
    <AccessRow
      request={r}
      action={portal.manage ? `${apiOf(portal)}/access-requests/${r.id}` : null}
    />
  );
  return (
    <OrgPage {...p} title="Requests" intro="Who is asking for a tool, and what you asked us for.">
      <Card title="Waiting for you">
        {waiting.length ? (
          <ul class="rows">{waiting.map(row)}</ul>
        ) : (
          <EmptyState
            icon="check"
            title="Nothing waiting"
            text="When someone asks for a tool they cannot open, it shows here."
          />
        )}
      </Card>
      {p.asks.length ? (
        <Card title="Asked of LifeSmart">
          <ul class="rows">
            {p.asks.map((r) => (
              <Row
                icon="mail"
                title={requestText(r).replace(/^./, (ch) => ch.toUpperCase())}
                text={
                  <>
                    {r.createdBy}, <Time at={r.createdAt} />
                    {r.reply ? `. LifeSmart said: "${r.reply}"` : ""}
                  </>
                }
              >
                <Badge tone={ANSWER[r.status]!.tone}>{ANSWER[r.status]!.label}</Badge>
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      {answered.length ? (
        <Card title="Answered">
          <ul class="rows">{answered.map(row)}</ul>
        </Card>
      ) : null}
    </OrgPage>
  );
}

// ---- Domains

export function domainsPage(p: OrgBase) {
  const { portal } = p;
  const { org, manage } = portal;
  const api = apiOf(portal);
  const proven = org.domains.some((d) => d.verifiedAt);
  return (
    <OrgPage
      {...p}
      narrow
      title="Domains"
      intro="Prove your email domain is yours, and people who use it can join without an invitation."
    >
      <Card title="Who can join">
        {manage ? (
          <Form action={`${api}/joining`} done="Saved.">
            <Choices
              name="signupPolicy"
              legend="Who can join"
              value={org.signupPolicy}
              options={[
                { value: "invite", label: "Only people you invite" },
                {
                  value: "domain",
                  label: "Anyone with a proven domain in their email",
                  disabled: !proven && org.signupPolicy !== "domain",
                },
              ]}
              hint={
                proven
                  ? "They still have to confirm the email address is theirs."
                  : "Prove a domain first to turn the second one on."
              }
            />
            <div class="form-actions">
              <Button type="submit">Save</Button>
            </div>
          </Form>
        ) : (
          <p>
            {org.signupPolicy === "domain"
              ? "Anyone with a proven domain in their email."
              : "Only people who are invited."}
          </p>
        )}
      </Card>
      {org.domains.map((d) => (
        <Card
          title={d.domain}
          aside={
            <Badge tone={d.verifiedAt ? "ok" : "warn"}>
              {d.verifiedAt ? "Proven" : "Not proven yet"}
            </Badge>
          }
        >
          {d.verifiedAt ? (
            <p class="muted">
              {d.verifiedBy === "staff"
                ? "LifeSmart checked this one for you."
                : "Keep the DNS record in place. We look for it every day."}
            </p>
          ) : (
            <>
              <p>
                Add this TXT record to the DNS for {d.domain}, or send it to whoever runs your
                website. Then check it here.
              </p>
              <Facts
                items={[
                  ["Type", "TXT"],
                  ["Name", "@ (the domain itself)"],
                  [
                    "Value",
                    <CopyText
                      value={txtValue(d.token ?? "")}
                      label={`the value for ${d.domain}`}
                    />,
                  ],
                  ["Last checked", <Time at={d.checkedAt} />],
                ]}
              />
            </>
          )}
          {manage ? (
            <div class="form-actions">
              {d.verifiedAt ? null : (
                <ActionButton
                  variant="primary"
                  action={`${api}/domains/check`}
                  payload={{ domain: d.domain }}
                  done={`${d.domain} is yours.`}
                  label={`Check now: ${d.domain}`}
                >
                  Check now
                </ActionButton>
              )}
              <ActionButton
                variant="danger"
                action={`${api}/domains/remove`}
                payload={{ domain: d.domain }}
                done={`Removed ${d.domain}.`}
                label={`Remove ${d.domain}`}
                confirm={{
                  title: `Remove ${d.domain}?`,
                  body: "People already here stay. New people with this address will need an invitation.",
                  button: "Remove",
                  danger: true,
                }}
              >
                Remove
              </ActionButton>
            </div>
          ) : null}
        </Card>
      ))}
      {manage ? (
        <Card title="Add a domain">
          <Form action={`${api}/domains`} done="Added. Now prove it is yours.">
            <div class="toolbar">
              <Field name="domain" label="Domain" required placeholder="oakfield.sch.uk" />
              <Button type="submit">Add domain</Button>
            </div>
          </Form>
        </Card>
      ) : null}
    </OrgPage>
  );
}

// ---- Security

/** The rules in words, for people who can see them but not change them. */
export function ruleFacts(s: {
  requireMfa: boolean;
  maxHours: number | null;
  idleMinutes: number | null;
  passwordMin: number | null;
  networks: unknown[];
  password: boolean;
  google: boolean;
}): [string, Child][] {
  const ways = [s.password && "password", s.google && "Google", "passkey"].filter(Boolean);
  return [
    ["Two-step sign-in", s.requireMfa ? "Required" : "Up to each person"],
    ["Ways to sign in", ways.join(", ").replace(/^./, (ch) => ch.toUpperCase())],
    ["Password length", `At least ${s.passwordMin ?? 12} characters`],
    ["Signed out after", s.maxHours ? plural(s.maxHours, "hour") : "30 days"],
    ["Signed out when not used for", s.idleMinutes ? plural(s.idleMinutes, "minute") : "14 days"],
    ["Where from", s.networks.length ? "Only chosen networks" : "Anywhere"],
  ];
}

export function securityPage(p: OrgBase & { ip: string; without: number }) {
  const { portal } = p;
  const s = portal.settings.security;
  if (!portal.owner) {
    return (
      <OrgPage {...p} narrow title="Sign-in rules" intro="Only an owner can change these.">
        <Card title="Rules in force">
          <Facts items={ruleFacts(s)} />
        </Card>
      </OrgPage>
    );
  }
  return (
    <OrgPage
      {...p}
      narrow
      title="Sign-in rules"
      intro="These apply to everyone here, wherever they use their LifeSmart account."
    >
      <Form
        action={`${apiOf(portal)}/security`}
        done="Sign-in rules saved."
        guard
        confirm={{
          title: "Change the sign-in rules?",
          body: "They apply straight away. Anyone who no longer meets them has to sign in again.",
          button: "Save rules",
        }}
      >
        <Card title="How people sign in">
          <div class="form">
            <Checkbox
              name="requireMfa"
              checked={s.requireMfa}
              label="Require two-step sign-in or a passkey"
              hint={
                p.without
                  ? `${plural(p.without, "person has", "people have")} neither yet. They get 14 days to set one up.`
                  : "Everyone here already has one."
              }
            />
            <Checkbox
              name="password"
              checked={s.password}
              label="Allow passwords"
              hint="Passkeys are always allowed."
            />
            <Checkbox name="google" checked={s.google} label="Allow Google" />
            <Field
              name="passwordMin"
              type="number"
              label="Shortest password"
              optional
              value={s.passwordMin}
              placeholder="12"
              attrs={{ min: 12, max: 64 }}
              hint="In characters. Applies when someone next sets a password."
            />
          </div>
        </Card>
        <Card title="How long they stay signed in">
          <div class="form">
            <Field
              name="maxHours"
              type="number"
              label="Sign out after, in hours"
              optional
              value={s.maxHours}
              placeholder="720 (30 days)"
              attrs={{ min: 1, max: 720 }}
            />
            <Field
              name="idleMinutes"
              type="number"
              label="Sign out when not used for, in minutes"
              optional
              value={s.idleMinutes}
              placeholder="20160 (14 days)"
              attrs={{ min: 15, max: 20160 }}
            />
          </div>
        </Card>
        <Card title="Where they can sign in from">
          <TextArea
            name="networks"
            label="Networks"
            optional
            value={s.networks.join("\n")}
            placeholder="203.0.113.0/24"
            hint={`One address or range on each line. Leave empty for anywhere. You are at ${p.ip}.`}
          />
          <p class="hint">
            Outside these, people cannot sign in at all, including from home or a phone.
          </p>
        </Card>
        {isTrust(portal) ? (
          <Card title="Schools">
            <Checkbox
              name="schools"
              checked={s.schools}
              label="Also apply these to every school in the trust"
              hint="A school can be stricter, but not looser."
            />
          </Card>
        ) : null}
        <div class="form-actions">
          <Button variant="primary" type="submit">
            Save rules
          </Button>
        </div>
      </Form>
    </OrgPage>
  );
}

// ---- Branding

export function brandingPage(p: OrgBase & { wordings: TemplateFull[]; signIn: string }) {
  const { portal } = p;
  const { settings, manage, org } = portal;
  const api = apiOf(portal);
  const here = `${baseOf(portal)}/branding`;
  const name = settings.displayName ?? org.name;
  return (
    <OrgPage
      {...p}
      title="Branding"
      intro="Your name, logo and colour on your sign-in page, in emails to your people and in their account."
    >
      <div class="grid-2">
        <Card title="Logo" text="A square picture works best. PNG, JPEG or WebP.">
          <div class="cluster">
            <Avatar name={name} image={p.logo} size="lg" square />
            {manage ? (
              <>
                <label class="btn" for="logo-file">
                  <Icon name="upload" />
                  <span class="btn-label">{p.logo ? "Change logo" : "Add a logo"}</span>
                </label>
                <input
                  class="sr-only"
                  id="logo-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  data-logo={`${api}/logo`}
                />
                {p.logo ? (
                  <ActionButton action={`${api}/logo/remove`} variant="danger" done="Logo removed.">
                    Remove logo
                  </ActionButton>
                ) : null}
              </>
            ) : null}
          </div>
        </Card>
        <Card title="Your sign-in page" text="Share this link with your people.">
          <CopyText value={p.signIn} label="the sign-in link" />
        </Card>
      </div>
      {manage ? (
        <Card title="Name and colour">
          <Form action={`${api}/brand`} done="Branding saved." next={here} guard>
            <Field
              name="displayName"
              label="Name to show"
              optional
              value={settings.displayName}
              placeholder={org.name}
              maxlength={60}
            />
            <Field
              name="colour"
              label="Colour"
              optional
              value={settings.colour}
              placeholder="#14616e"
              maxlength={7}
              hint="We darken or lighten it where needed so text stays readable."
            />
            <Field
              name="replyTo"
              type="email"
              label="Replies to emails go to"
              optional
              value={settings.replyTo}
              hint="Emails still come from LifeSmart's own address."
            />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Save branding
              </Button>
            </div>
          </Form>
        </Card>
      ) : null}
      {p.wordings.map((t) => (
        <Card
          title={`Email: ${t.title}`}
          text={`Sent when: ${t.when.replace(/^./, (ch) => ch.toLowerCase())}.`}
          aside={t.edited ? <Badge tone="info">Your wording</Badge> : <Badge>Standard</Badge>}
        >
          {manage ? (
            <details class="more">
              <summary>Change the wording</summary>
              <Form action={`${api}/emails/${t.id}`} done="Wording saved.">
                {(["subject", "heading"] as const).map((part) => (
                  <Field
                    name={part}
                    id={`${t.id}-${part}`}
                    label={part === "subject" ? "Subject" : "Heading"}
                    value={t.words[part]}
                    required
                    maxlength={150}
                  />
                ))}
                <TextArea
                  name="body"
                  id={`${t.id}-body`}
                  label="Message"
                  value={t.words.body}
                  required
                />
                <Field
                  name="button"
                  id={`${t.id}-button`}
                  label="Button"
                  value={t.words.button}
                  required
                  maxlength={40}
                />
                <p class="hint">
                  Filled in when it is sent: {t.variables.map((v) => `{{${v}}}`).join(", ")}
                </p>
                <div class="form-actions">
                  <Button type="submit" label={`Save the wording for ${t.title}`}>
                    Save the wording
                  </Button>
                  {t.edited ? (
                    <ActionButton
                      variant="quiet"
                      action={`${api}/emails/${t.id}`}
                      payload={{ reset: true }}
                      done="Back to the standard wording."
                    >
                      Use the standard wording
                    </ActionButton>
                  ) : null}
                </div>
              </Form>
            </details>
          ) : (
            <p>{t.words.subject}</p>
          )}
        </Card>
      ))}
    </OrgPage>
  );
}

// ---- Settings

/** Who to write to. Staff fill in the same fields in the console. */
export const ContactFields = ({ contacts }: { contacts: Portal["settings"]["contacts"] }) => (
  <>
    {(Object.entries(CONTACT_KINDS) as [ContactKind, string][]).map(([kind, label]) => (
      <fieldset class="field">
        <legend>{label}</legend>
        <div class="toolbar">
          <Field
            name={`${kind}.name`}
            id={`${kind}-name`}
            label="Name"
            optional
            maxlength={100}
            value={contacts[kind]?.name}
          />
          <Field
            name={`${kind}.email`}
            id={`${kind}-email`}
            type="email"
            label="Email"
            optional
            value={contacts[kind]?.email}
          />
          <Field
            name={`${kind}.phone`}
            id={`${kind}-phone`}
            type="tel"
            label="Phone"
            optional
            maxlength={30}
            value={contacts[kind]?.phone}
          />
        </div>
      </fieldset>
    ))}
  </>
);

export const TRUST_LABELS: Record<string, string> = {
  none: "See nothing",
  view: "See people, seats and history",
  manage: "See and change everything",
};

export function settingsPage(
  p: OrgBase & {
    parent: string | null;
    manager: { name: string | null; email: string } | null;
    agreement: OrganisationAgreement | null;
  },
) {
  const { portal, parent, manager, agreement } = p;
  const { org, settings } = portal;
  return (
    <OrgPage {...p} narrow title="Settings">
      <Card title="About you">
        <Facts
          items={[
            ["Name", org.name],
            ["Kind", KIND_LABELS[org.kind] ?? org.kind],
            ["Part of", parent ?? "Nothing, it stands alone"],
            [
              "Your contact at LifeSmart",
              manager ? (
                <a href={`mailto:${manager.email}`}>{manager.name || manager.email}</a>
              ) : (
                <a href="/help">Ask for help</a>
              ),
            ],
          ]}
        />
        <p class="hint">Ask LifeSmart to change any of these.</p>
      </Card>
      <Card title="Who we should contact" text="Billing also hears when a tool is about to end.">
        {portal.manage ? (
          <Form action={`${apiOf(portal)}/contacts`} done="Contacts saved." guard>
            <ContactFields contacts={settings.contacts} />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Save contacts
              </Button>
            </div>
          </Form>
        ) : (
          <Facts
            items={(Object.entries(CONTACT_KINDS) as [ContactKind, string][]).map(
              ([kind, label]) => {
                const c = settings.contacts[kind];
                return [label, c ? [c.name, c.email, c.phone].filter(Boolean).join(", ") : null];
              },
            )}
          />
        )}
      </Card>
      {agreement ? (
        <Card
          id="agreement"
          title="Data processing agreement"
          text="How LifeSmart looks after your people's information."
          aside={
            <Badge tone={agreement.due ? "warn" : "ok"}>
              {agreement.due ? "Not agreed yet" : "Agreed"}
            </Badge>
          }
        >
          {agreement.accepted ? (
            <p>
              {agreement.accepted.by} agreed to version {agreement.accepted.version} on{" "}
              {ukDate(agreement.accepted.at)}.
            </p>
          ) : null}
          {agreement.due && agreement.current.summary ? <p>{agreement.current.summary}</p> : null}
          <div class="form-actions">
            <Button href={agreement.current.url} attrs={{ target: "_blank", rel: "noopener" }}>
              Read version {agreement.current.version}
            </Button>
            {agreement.due && portal.owner && !portal.trust ? (
              <ActionButton
                variant="primary"
                action={`${apiOf(portal)}/agreement`}
                done="Thank you. Your agreement is recorded."
              >
                Agree for {org.name}
              </ActionButton>
            ) : null}
          </div>
          {agreement.due && !portal.owner ? (
            <p class="hint">An owner needs to agree to this.</p>
          ) : null}
        </Card>
      ) : null}
      {parent && portal.owner && !portal.trust ? (
        <Card title={`What ${parent} can do here`}>
          <Form action={`${apiOf(portal)}/trust-access`} done="Saved.">
            <Choices
              name="trustAccess"
              legend="Its owners and admins can"
              value={settings.trustAccess}
              options={Object.entries(TRUST_LABELS).map(([value, label]) => ({ value, label }))}
            />
            <div class="form-actions">
              <Button type="submit">Save</Button>
            </div>
          </Form>
        </Card>
      ) : null}
    </OrgPage>
  );
}

// ---- History

function HistoryList({ rows, schools }: { rows: HistoryRow[]; schools?: boolean }) {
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
