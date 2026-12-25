import {
  ActionButton,
  Avatar,
  Button,
  Card,
  Checkbox,
  Dialog,
  EmptyState,
  Field,
  Form,
  Note,
  Row,
} from "../../../ui/kit";
import { type AdminBase, AdminPage } from "../frame";
import type { Catalogue, Role } from "./shared";
import { plural } from "../../../ui/format";

// ---- Access levels and roles

export function rolesPage(p: AdminBase & { roles: Role[] }) {
  const own = p.roles.filter((r) => !r.isSystem);
  const list = (roles: Role[]) => (
    <ul class="rows">
      {roles.map((r) => (
        <Row wrap title={r.name} text={r.description} href={`/admin/roles/${r.id}`}>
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
