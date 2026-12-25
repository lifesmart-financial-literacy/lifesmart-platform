import { m, t } from "../../i18n";
import {
  ActionButton,
  Badge,
  Button,
  Card,
  Checkbox,
  DataTable,
  Dialog,
  EmptyState,
  Field,
  Form,
  Pager,
  Person,
  Row,
  Select,
  TextArea,
  withParams,
} from "../../ui/kit";
import type { Child } from "hono/jsx";
import { GROUP_KINDS, type Group, type OrgBase, OrgPage, apiOf, baseOf, groupKind } from "./shared";
import { ORG_ROLE_LABELS, orgRole } from "../../ui/layout";
import { plural, ukDate } from "../../ui/format";

// ---- People

const ROLE_HELP = m(
  "Owners do everything. Admins run people, groups and tools. Members use the tools.",
);

export function peoplePage(p: OrgBase & { groupsOf: Map<string, string[]> }) {
  const { portal, url } = p;
  const { org, manage, owner } = portal;
  const api = apiOf(portal);
  const q = (url.searchParams.get("q") ?? "").trim().toLowerCase();
  const role = url.searchParams.get("role");
  const roles = Object.keys(ORG_ROLE_LABELS)
    .filter((value) => owner || value !== "owner")
    .map((value) => ({ value, label: orgRole(value) }));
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
      title={t("People")}
      intro={t(ROLE_HELP)}
      actions={
        manage ? (
          <Button variant="primary" icon="plus" opens="invite">
            {t("Invite people")}
          </Button>
        ) : null
      }
    >
      {org.invites.length ? (
        <Card title={t("Waiting to join")} id="invites">
          <ul class="rows">
            {org.invites.map((i) => (
              <Row
                wrap
                icon="mail"
                title={i.name || i.email}
                text={`${i.name ? `${i.email}, ` : ""}${orgRole(i.role)}. ${
                  i.expiresAt.getTime() < Date.now() ? t("Ran out") : t("Runs out")
                } ${ukDate(i.expiresAt)}`}
              >
                {manage && (owner || i.role !== "owner") ? (
                  <>
                    <ActionButton
                      size="sm"
                      action={`${api}/invites/${i.id}/resend`}
                      done={t("Invitation sent again.")}
                      label={t`Send again to ${i.email}`}
                    >
                      {t("Send again")}
                    </ActionButton>
                    <ActionButton
                      size="sm"
                      variant="danger"
                      action={`${api}/invites/${i.id}/cancel`}
                      done={t("Invitation cancelled.")}
                      label={t`Cancel the invitation to ${i.email}`}
                    >
                      {t("Cancel")}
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
          label={t("Search")}
          value={url.searchParams.get("q")}
          class="field-search"
        />
        <Select
          name="role"
          label={t("Role")}
          value={role}
          options={[
            { value: "", label: t("Any role") },
            ...Object.keys(ORG_ROLE_LABELS).map((value) => ({ value, label: orgRole(value) })),
          ]}
        />
      </form>
      <Card flush>
        <DataTable
          caption={t`People in ${org.name}`}
          url={url}
          rows={shown}
          empty={
            <EmptyState icon="search" title={t("Nobody matches")} text={t("Try fewer filters.")}>
              <Button href={url.pathname}>{t("Clear filters")}</Button>
            </EmptyState>
          }
          columns={[
            {
              key: "who",
              label: t("Name"),
              render: (m) => <Person name={m.name} email={m.email} />,
            },
            {
              key: "groups",
              label: t("Groups"),
              render: (m) =>
                p.groupsOf.get(m.userId)?.join(", ") ?? <span class="muted">{t("None")}</span>,
            },
            {
              key: "role",
              label: t("Role"),
              render: (m) =>
                manage && (owner || m.role !== "owner") ? (
                  <form
                    data-action={`${api}/members/${m.userId}`}
                    data-autosave="true"
                    data-done={t("Role changed.")}
                  >
                    <select
                      class="input input-sm"
                      name="role"
                      required
                      aria-label={t`Role for ${m.name || m.email}`}
                    >
                      {roles.map((r) => (
                        <option value={r.value} selected={r.value === m.role}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </form>
                ) : (
                  orgRole(m.role)
                ),
            },
            { key: "joined", label: t("Joined"), render: (m) => ukDate(m.createdAt) },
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
                    done={self ? t`You have left ${org.name}.` : t`Removed ${who}.`}
                    label={self ? t`Leave ${org.name}` : t`Remove ${who}`}
                    confirm={{
                      title: self ? t`Leave ${org.name}?` : t`Remove ${who}?`,
                      body: self
                        ? t(
                            "You lose access to its tools and leave its groups. Your LifeSmart account stays.",
                          )
                        : t(
                            "They lose access to its tools and leave its groups. Their LifeSmart account stays.",
                          ),
                      button: self ? t("Leave") : t("Remove"),
                      danger: true,
                    }}
                  >
                    {self ? t("Leave") : t("Remove")}
                  </ActionButton>
                );
              },
            },
          ]}
        />
      </Card>
      {rows.length > size ? (
        <Pager
          summary={t`${from + 1} to ${from + shown.length} of ${rows.length}`}
          previous={from ? withParams(url, { offset: String(Math.max(0, from - size)) }) : null}
          next={from + size < rows.length ? withParams(url, { offset: String(from + size) }) : null}
        />
      ) : null}
      {manage ? (
        <Dialog
          id="invite"
          title={t("Invite people")}
          text={t("Each person gets an email and joins once they accept.")}
        >
          <Form action={`${api}/invites`} done={t("Invitations sent.")}>
            <TextArea
              name="emails"
              label={t("Email addresses")}
              required
              maxlength={10_000}
              hint={t(
                "Up to 50, with commas, spaces or new lines between them. You can paste from a spreadsheet.",
              )}
            />
            <Select name="role" id="invite-role" label={t("Role")} value="member" options={roles} />
            <p class="hint">{t(ROLE_HELP)}</p>
            <div class="form-actions">
              <Button variant="primary" type="submit">
                {t("Send invitations")}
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
    <Field
      name="name"
      id="group-name"
      label={t("Name")}
      required
      maxlength={80}
      value={group?.name}
    />
    <Select
      name="kind"
      id="group-kind"
      label={t("Kind")}
      required
      value={group?.kind ?? "class"}
      options={GROUP_KINDS.map((k) => ({ ...k, label: t(k.label) }))}
    />
    <Select
      name="parentId"
      id="group-parent"
      label={t("Inside")}
      optional
      value={group?.parentId}
      options={[
        { value: "", label: t("Nothing, it stands alone") },
        ...groups
          .filter((g) => !g.parentId && g.id !== group?.id)
          .map((g) => ({ value: g.id, label: g.name })),
      ]}
      hint={t("A tool shared with a group is shared with the groups inside it too.")}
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
      icon="users"
      title={inside ? `${inside.name}: ${g.name}` : g.name}
      text={`${groupKind(g.kind)}, ${plural(g.people, "person", "people")}`}
      href={`${baseOf(portal)}/groups/${g.id}`}
    />
  );
  return (
    <OrgPage
      {...p}
      title={t("Groups")}
      intro={
        mine
          ? t("The groups you look after.")
          : t(
              "Departments, teams and classes. Share tools with a whole group at once, and let someone else look after who is in it.",
            )
      }
      actions={
        portal.manage ? (
          <Button variant="primary" icon="plus" opens="new-group">
            {t("New group")}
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
            title={t("No groups yet")}
            text={t("Add one for each department or class that needs its own tools.")}
          >
            {portal.manage ? <Button opens="new-group">{t("New group")}</Button> : null}
          </EmptyState>
        )}
      </Card>
      {portal.manage ? (
        <Dialog id="new-group" title={t("New group")}>
          <Form action={`${apiOf(portal)}/groups`} done={t("Group created.")}>
            <GroupFields groups={p.groups} />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                {t("Create group")}
              </Button>
            </div>
          </Form>
        </Dialog>
      ) : null}
    </OrgPage>
  );
}

/** A long list of tick boxes with a filter above it. */
export function Picker(props: {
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
          placeholder={t("Filter")}
          aria-label={t`Filter ${props.label.toLowerCase()}`}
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
      crumbs={[{ href: `${baseOf(portal)}/groups`, label: t("Groups") }]}
      intro={`${groupKind(group.kind)}. ${
        p.tools.length
          ? t`Shares ${p.tools.join(", ")}.`
          : t("No tools are shared with it on its own.")
      }`}
      actions={
        mayChange ? (
          <Button variant="primary" icon="plus" opens="add-people" disabled={!others.length}>
            {t("Add people")}
          </Button>
        ) : null
      }
    >
      <Card flush>
        <DataTable
          caption={t`People in ${group.name}`}
          url={p.url}
          rows={p.people}
          empty={
            <EmptyState icon="users" title={t("Nobody here yet")} text={t("Add the first people.")}>
              {mayChange && others.length ? (
                <Button opens="add-people">{t("Add people")}</Button>
              ) : null}
            </EmptyState>
          }
          columns={[
            {
              key: "who",
              label: t("Name"),
              render: (m) => <Person name={m.name} email={m.email} />,
            },
            {
              key: "manager",
              label: t("Role in the group"),
              render: (m) => (m.manager ? <Badge tone="info">{t("Manager")}</Badge> : t("Member")),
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
                      done={
                        m.manager ? t("No longer a manager.") : t("They can now manage this group.")
                      }
                      label={`${m.manager ? t("Stop managing") : t("Make manager")}: ${m.name || m.email}`}
                    >
                      {m.manager ? t("Stop managing") : t("Make manager")}
                    </ActionButton>
                  ) : null}
                  {mayChange ? (
                    <ActionButton
                      size="sm"
                      variant="danger"
                      action={`${api}/people/${m.userId}`}
                      payload={{ remove: true }}
                      done={t`Removed ${m.name || m.email}.`}
                      label={t`Remove ${m.name || m.email} from ${group.name}`}
                    >
                      {t("Remove")}
                    </ActionButton>
                  ) : null}
                </span>
              ),
            },
          ]}
        />
      </Card>
      {portal.manage ? (
        <Card title={t("Group settings")}>
          <Form action={api} done={t("Group saved.")} guard>
            <GroupFields group={group} groups={p.groups} />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                {t("Save group")}
              </Button>
              <ActionButton
                variant="danger"
                action={`${api}/remove`}
                done={t("Group deleted.")}
                confirm={{
                  title: t`Delete ${group.name}?`,
                  body: t(
                    "Its people stay in the organisation, but lose any tool only this group gave them.",
                  ),
                  button: t("Delete group"),
                  danger: true,
                }}
              >
                {t("Delete group")}
              </ActionButton>
            </div>
          </Form>
        </Card>
      ) : null}
      {mayChange ? (
        <Dialog id="add-people" title={t`Add people to ${group.name}`}>
          <Form action={`${api}/people`} done={t("Added.")}>
            <Picker
              id="pick-people"
              name="userIds"
              label={t("People")}
              options={others.map((m) => ({
                value: m.userId,
                label: m.name || m.email || t("Unknown"),
                hint: m.name ? (m.email ?? undefined) : undefined,
              }))}
            />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                {t("Add to group")}
              </Button>
            </div>
          </Form>
        </Dialog>
      ) : null}
    </OrgPage>
  );
}
