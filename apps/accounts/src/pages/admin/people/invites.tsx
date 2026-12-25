import {
  ActionButton,
  Badge,
  Button,
  Card,
  DataTable,
  EmptyState,
  Field,
  Form,
  Pager,
  Person,
  Select,
  Time,
  withParams,
} from "../../../ui/kit";
import { type AdminBase, AdminPage } from "../frame";
import { EMPLOYEE_TYPE_OPTIONS } from "../../../staff";
import { type Level, type Role, levelOptions } from "./shared";
import { plural } from "../../../ui/format";
import { statusLabel } from "../../../labels";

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
              <Select
                name="employeeType"
                label="Type"
                options={[{ value: "", label: "Not set" }, ...EMPLOYEE_TYPE_OPTIONS]}
              />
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
