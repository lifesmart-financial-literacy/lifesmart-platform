import {
  ActionButton,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  EmptyState,
  Field,
  Form,
  Note,
  Row,
  Select,
} from "../../../ui/kit";
import { type AdminBase, AdminPage } from "../frame";
import type { Catalogue, Role } from "./shared";
import { plural } from "../../../ui/format";

// ---- Access levels and roles

/** Every permission, with the name of its app in front, as the tables and lists show it. */
export const permissionNames = (catalogue: Catalogue[]) =>
  new Map(
    catalogue.flatMap((g) => g.permissions.map((x) => [x.key, `${g.label}: ${x.label}`] as const)),
  );

/** What one role can do that the other cannot. */
function Compare(p: { roles: Role[]; catalogue: Catalogue[]; a?: string; b?: string }) {
  const names = permissionNames(p.catalogue);
  const a = p.roles.find((r) => r.id === p.a);
  const b = p.roles.find((r) => r.id === p.b);
  const only = (x: Role, y: Role) => x.permissions.filter((key) => !y.permissions.includes(key));
  const options = [
    { value: "", label: "Choose one" },
    ...p.roles.map((r) => ({ value: r.id, label: r.name })),
  ];
  const side = (x: Role, y: Role) => (
    <div class="stack-sm">
      <h3>Only {x.name}</h3>
      {only(x, y).length ? (
        <ul class="bullets">
          {only(x, y).map((key) => (
            <li>{names.get(key) ?? key}</li>
          ))}
        </ul>
      ) : (
        <p class="muted">Nothing that {y.name} does not have.</p>
      )}
    </div>
  );
  return (
    <Card title="Compare two" text="Shows only what is different.">
      <form class="toolbar" data-filter action="/admin/roles" method="get">
        <Select name="a" label="First" value={p.a} options={options} />
        <Select name="b" label="Second" value={p.b} options={options} />
      </form>
      {a && b ? (
        <div class="grid-2" role="status">
          {side(a, b)}
          {side(b, a)}
        </div>
      ) : null}
    </Card>
  );
}

export function rolesPage(p: AdminBase & { roles: Role[]; catalogue: Catalogue[] }) {
  const own = p.roles.filter((r) => !r.isSystem);
  const list = (roles: Role[]) => (
    <ul class="rows">
      {roles.map((r) => (
        <Row
          wrap
          icon={r.isSystem ? "lock" : undefined}
          title={r.name}
          text={r.description}
          href={`/admin/roles/${r.id}`}
        >
          <span class="muted">
            {plural(r.memberCount ?? 0, "person", "people")},{" "}
            {plural(r.permissions.length, "permission")}
          </span>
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
        <Card
          flush
          title="Levels"
          text="Built in, so they cannot be changed. Everyone on staff has one, and each includes those below it."
        >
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
            >
              <Button opens="new-role">New role</Button>
            </EmptyState>
          )}
        </Card>
        <Compare
          roles={p.roles}
          catalogue={p.catalogue}
          a={p.url.searchParams.get("a") ?? undefined}
          b={p.url.searchParams.get("b") ?? undefined}
        />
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
  // The list below stops at 200. This does not.
  const people = role.memberCount ?? p.members.length;
  return (
    <AdminPage
      {...p}
      title={role.name}
      intro={role.description}
      crumbs={[{ href: "/admin/roles", label: "Access levels" }]}
      actions={
        <>
          <Button opens="copy-role">Duplicate</Button>
          {role.isSystem ? null : (
            <ActionButton
              variant="danger"
              action={`/api/admin/roles/${role.id}/delete`}
              next="/admin/roles"
              done="Role deleted."
              confirm={{
                title: `Delete ${role.name}?`,
                body: `${plural(people, "person loses", "people lose")} the permissions it gives.`,
                button: "Delete role",
                danger: true,
              }}
            >
              Delete role
            </ActionButton>
          )}
        </>
      }
    >
      <div class="stack-lg">
        {role.isSystem ? (
          <Note icon="lock">
            This level is built in, so it cannot be changed. Duplicate it to start a role of your
            own from it.
          </Note>
        ) : null}
        <div class="toolbar">
          <div class="field field-search">
            <label for="find-permission">Find a permission</label>
            <input
              class="input"
              id="find-permission"
              type="search"
              autocomplete="off"
              data-find-permission
            />
          </div>
        </div>
        <Form
          action={`/api/admin/roles/${role.id}`}
          done="Role saved."
          guard
          attrs={role.isSystem ? undefined : { "data-role": role.name, "data-people": people }}
        >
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
              text={
                <span
                  data-count
                >{`${group.permissions.filter((x) => on.has(x.key)).length} of ${group.permissions.length} on`}</span>
              }
              aside={
                role.isSystem ? null : (
                  <div class="cluster">
                    <Button
                      size="sm"
                      label={`Turn on all of ${group.label}`}
                      attrs={{ "data-all": "on" }}
                    >
                      All
                    </Button>
                    <Button
                      size="sm"
                      label={`Turn off all of ${group.label}`}
                      attrs={{ "data-all": "off" }}
                    >
                      None
                    </Button>
                  </div>
                )
              }
            >
              <div class="grid-2">
                {group.permissions.map((perm) => (
                  <Checkbox
                    name="permissions"
                    list
                    value={perm.key}
                    label={
                      perm.sensitive ? (
                        <>
                          {perm.label} <Badge tone="warn">Sensitive</Badge>
                        </>
                      ) : (
                        perm.label
                      )
                    }
                    hint={perm.description}
                    attrs={{
                      "data-name": `${group.label}: ${perm.label}`,
                      "data-words": `${group.label} ${perm.label} ${perm.key} ${perm.description}`,
                      "data-was": on.has(perm.key),
                    }}
                    checked={on.has(perm.key)}
                    disabled={role.isSystem}
                  />
                ))}
              </div>
            </Card>
          ))}
          <p class="muted" role="status" data-none-found hidden>
            No permission matches that.
          </p>
          {role.isSystem ? null : (
            <div class="save-bar">
              <span class="muted">
                {people ? plural(people, "person has", "people have") : "Nobody has"} this role
                {people ? "" : " yet"}
              </span>
              <Button variant="primary" type="submit">
                Save role
              </Button>
            </div>
          )}
        </Form>
        <Card flush title="Who has it" text={plural(people, "person", "people")}>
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
      <Dialog
        id="copy-role"
        title={`Duplicate ${role.name}`}
        text="Makes a new role with the same permissions, for you to change. Nobody has it until you give it to them."
      >
        <Form
          action="/api/admin/roles"
          payload={{ permissions: role.permissions }}
          attrs={{ "data-new-role": "true" }}
        >
          <Field
            name="name"
            id="copy-name"
            label="Name"
            value={`Copy of ${role.name}`.slice(0, 60)}
            required
            maxlength={60}
          />
          <Field name="description" id="copy-text" label="Description" optional maxlength={200} />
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
