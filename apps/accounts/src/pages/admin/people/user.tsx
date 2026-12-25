import {
  ActionButton,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  Facts,
  Field,
  Form,
  Menu,
  MenuItem,
  Note,
  Row,
  Select,
  Tabs,
  Time,
  type Tone,
} from "../../../ui/kit";
import { type AdminBase, AdminPage, LevelBadge, NotesCard, type Records } from "../frame";
import {
  type AdminUser,
  type AuditEntry,
  type Catalogue,
  EmailBadge,
  type Level,
  type Role,
  type SupportInfo,
  levelOptions,
  typeLabel,
} from "./shared";
import { permissionNames } from "./roles";
import { EMPLOYEE_TYPE_OPTIONS } from "../../../staff";
import { ORG_ROLE_LABELS } from "../../../ui/layout";
import type { PublicSession } from "../../../sessions";
import { actionLabel, statusLabel } from "../../../labels";
import { plural, ukDate } from "../../../ui/format";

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
  if (!s.signIn.password && !s.signIn.google && !s.signIn.microsoft && !s.signIn.passkeys) {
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
  // The API asks for the same: these two reach everything about a person.
  const fullAdmin = viewer.can("accounts.roles.manage");
  const may = {
    disable: viewer.can("accounts.users.disable") && !self && !user.alwaysOwner,
    roles: viewer.can("accounts.users.roles"),
    staff: viewer.can("accounts.users.staff"),
    reset: viewer.can("accounts.users.mfa_reset"),
    viewAs: viewer.can("accounts.users.view_as") && !self,
    invite: viewer.can("accounts.invites.send"),
    data: fullAdmin && viewer.can("accounts.users.export"),
    erase: fullAdmin && viewer.can("accounts.users.disable") && !self && user.disabled,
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
            {may.data ? (
              <MenuItem
                icon="download"
                action={`${base}/data`}
                done="Downloaded. Check the staff notes in it before you send it on."
                attrs={{ "data-download": true }}
              >
                Download their data
              </MenuItem>
            ) : null}
            {may.disable && user.disabled ? (
              <MenuItem icon="check" action={`${base}/enable`} done="Account enabled.">
                Enable account
              </MenuItem>
            ) : null}
            {may.erase ? (
              <MenuItem icon="trash" opens="erase" danger>
                Delete for good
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
      {may.erase ? (
        <Dialog
          id="erase"
          title={`Delete ${name} for good?`}
          text="Their account, organisations, activity and emails are deleted straight away. What staff did stays in the audit log until its time is up. This cannot be undone."
        >
          <Form action={`${base}/erase`} next="/admin/users" done="Account deleted.">
            <Field
              name="reason"
              id="erase-reason"
              label="Why, and who asked"
              required
              maxlength={200}
              hint="For example: they emailed us on 3 May."
            />
            <Field
              name="confirm"
              label="Type their email address to confirm"
              autocomplete="off"
              required
              maxlength={254}
            />
            <div class="form-actions">
              <Button variant="danger-solid" type="submit">
                Delete for good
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
              options={[{ value: "", label: "Not set" }, ...EMPLOYEE_TYPE_OPTIONS]}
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
  const labels = permissionNames(p.catalogue);
  const label = (key: string) => labels.get(key) ?? key;
  const extra = p.roles.filter((r) => !r.isSystem);
  const held = p.roles.filter((r) => user.roleIds.includes(r.id) || r.id === user.accessLevel);
  /** Every place it comes from: taking it away means dealing with all of them. */
  const cameFrom = (key: string) =>
    [
      ...held
        .filter((r) => r.permissions.includes(key))
        .map((r) => `${r.name} ${r.isSystem ? "level" : "role"}`),
      ...(user.overrides.some((o) => o.permission === key && o.effect === "grant")
        ? ["An exception"]
        : []),
    ].join(", ") || "Their organisation";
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
            <summary>See each one, and where it comes from</summary>
            <ul class="rows">
              {user.permissions.map((key) => (
                <Row title={label(key)} text={cameFrom(key)} />
              ))}
              {user.overrides
                .filter((o) => o.effect === "deny")
                .map((o) => (
                  <Row
                    icon="close"
                    tone="danger"
                    title={label(o.permission)}
                    text="Taken away by an exception"
                  />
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
              ["Microsoft", yes(s.signIn.microsoft)],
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
                    {[row.location, row.ipAddress].filter(Boolean).join(", ")}. Last active{" "}
                    <Time inline at={row.lastActiveAt} />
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
