import { hasRules } from "../../orgs/security";
import { ruleFacts } from "../org";
import type { PolicyVersion } from "../../governance/policies";
import { POLICIES } from "../../governance/policies";
import type { Child } from "hono/jsx";
import type { SecurityState } from "../../account/security";
import type { LauncherApp } from "../../apps";
import { SUPPORT_TOPICS } from "../../account/support";
import type { StaffProfile } from "../../staff";
import { EMPLOYEE_TYPE_OPTIONS, listTimeZones } from "../../staff";
import { HELP_URL } from "../../ui/document";
import type { Site } from "../../ui/document";
import { ukDate } from "../../ui/format";
import type { IconName } from "../../ui/icons";
import { Icon } from "../../ui/icons";
import {
  ActionButton,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Choices,
  Dialog,
  EmptyState,
  Facts,
  Field,
  Form,
  Note,
  Row,
  Select,
  TextArea,
} from "../../ui/kit";
import { AccountPage, ORG_ROLE_LABELS } from "../../ui/layout";
import type { Viewer } from "../../viewer";
import { AppTile, MfaBanner } from "./home";

export interface Base {
  site: Site;
  viewer: Viewer;
}

const zoneOptions = (current: string | null) => {
  const zones = [...listTimeZones()];
  if (current && !zones.includes(current)) zones.unshift(current);
  return [
    { value: "", label: "Match my device" },
    ...zones.map((zone) => ({ value: zone, label: zone.replace(/_/g, " ") })),
  ];
};

/** Name, photo and (for employees) work details. Shared by the profile page and staff editing. */
function DetailsFields(props: {
  name: string;
  profile: StaffProfile;
  work: boolean;
  /** Decided by membership, so shown but not editable. */
  organisation?: string | null;
}) {
  const { profile } = props;
  return (
    <>
      <Field
        name="name"
        label="Full name"
        autocomplete="name"
        required
        maxlength={120}
        value={props.name}
      />
      {props.work ? (
        <>
          <Field
            name="jobTitle"
            label="Job title"
            autocomplete="organization-title"
            maxlength={120}
            value={profile.jobTitle}
          />
          <Select
            name="employeeType"
            label="Employment"
            value={profile.employeeType ?? ""}
            options={[{ value: "", label: "Not set" }, ...EMPLOYEE_TYPE_OPTIONS]}
          />
          <Field
            name="organisation"
            label="Team or organisation"
            autocomplete="organization"
            maxlength={120}
            value={props.organisation ?? profile.organisation}
            readonly={Boolean(props.organisation)}
            hint={props.organisation ? "Comes from your organisation membership." : undefined}
          />
        </>
      ) : null}
      <Select
        name="timezone"
        label="Time zone"
        value={profile.timezone}
        options={zoneOptions(profile.timezone)}
      />
    </>
  );
}

export function profilePage(props: Base) {
  const { viewer } = props;
  const { profile, settings } = viewer;
  const employee = viewer.principal === "employee";
  return (
    <AccountPage
      {...props}
      narrow
      title="Profile"
      intro="How you appear in every LifeSmart tool, and how this site looks to you."
      banner={<MfaBanner viewer={viewer} />}
    >
      <Card title="Photo" id="photo">
        <div class="cluster">
          <Avatar name={viewer.name} email={viewer.email} image={viewer.image} size="lg" />
          <div class="stack-sm">
            <div class="cluster">
              <label class="btn" for="photo-file">
                <Icon name="upload" />
                <span class="btn-label">{viewer.image ? "Change photo" : "Add a photo"}</span>
              </label>
              <input
                class="sr-only"
                id="photo-file"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                data-photo
              />
              {viewer.image ? (
                <ActionButton
                  action="/api/profile/me"
                  method="PATCH"
                  payload={{ image: null }}
                  done="Photo removed."
                >
                  Remove
                </ActionButton>
              ) : null}
            </div>
            <p class="hint">You can crop it next. Without one, people see your initials.</p>
          </div>
        </div>
      </Card>
      {!employee && viewer.org ? (
        <Card
          title="Your organisation"
          text="Set by your organisation, so it cannot be changed here."
          id="organisation"
        >
          <Facts
            items={[
              ["Organisation", viewer.org.name],
              ["Your role", ORG_ROLE_LABELS[viewer.org.role] ?? viewer.org.role],
            ]}
          />
        </Card>
      ) : null}
      <Card title="Your details" id="details">
        <Form action="/api/profile/me" method="PATCH" done="Profile saved." guard>
          <DetailsFields
            name={viewer.name}
            profile={profile}
            work={employee}
            organisation={viewer.organisationName}
          />
          <div class="form-actions">
            <Button type="submit" variant="primary">
              Save details
            </Button>
          </div>
        </Form>
      </Card>
      <Card title="Display" text="Applies on every device you sign in to." id="display">
        <Form
          action="/api/profile/me"
          method="PATCH"
          done="Theme saved."
          attrs={{ "data-autosave": true }}
        >
          <Choices
            name="themePreference"
            legend="Theme"
            value={profile.themePreference}
            options={[
              { value: "system", label: "Match my device" },
              { value: "light", label: "Light" },
              { value: "dark", label: "Dark" },
            ]}
          />
        </Form>
        <Form action="/api/me/display" done="Display saved." attrs={{ "data-autosave": true }}>
          <Choices
            name="textSize"
            legend="Text size"
            value={settings.textSize}
            options={[
              { value: "normal", label: "Normal" },
              { value: "large", label: "Large" },
              { value: "larger", label: "Larger" },
            ]}
          />
          <Choices
            name="contrast"
            legend="Contrast"
            value={settings.contrast}
            options={[
              { value: "normal", label: "Normal" },
              { value: "more", label: "More" },
            ]}
          />
          <Choices
            name="motion"
            legend="Movement"
            value={settings.motion}
            options={[
              { value: "system", label: "Match my device" },
              { value: "reduce", label: "Less movement" },
            ]}
          />
        </Form>
      </Card>
      <NotificationsCard profile={profile} />
    </AccountPage>
  );
}

function NotificationsCard({ profile, next }: { profile: StaffProfile; next?: string }) {
  return (
    <Card title="Emails from us" id="notifications">
      <Form
        action="/api/profile/me"
        method="PATCH"
        done={next ? undefined : "Email choices saved."}
        next={next}
        attrs={next ? undefined : { "data-autosave": true }}
      >
        <Checkbox
          name="notifyEmailSecurity"
          label="Security alerts"
          hint="New devices, password and two-step changes. We always email you about address changes and account recovery."
          checked={profile.notifyEmailSecurity}
        />
        <Checkbox
          name="notifyEmailProduct"
          label="Product updates and tips"
          hint="Now and then, never more than monthly."
          checked={profile.notifyEmailProduct}
        />
        {next ? (
          <div class="form-actions">
            <Button type="submit" variant="primary">
              Finish
            </Button>
          </div>
        ) : null}
      </Form>
    </Card>
  );
}

/** Staff editing someone else, from the people directory. */
export function staffProfilePage(
  props: Base & {
    person: { id: string; name: string; email: string; image: string | null };
    profile: StaffProfile;
    employee: boolean;
    organisation: string | null;
  },
) {
  const { person } = props;
  return (
    <AccountPage
      {...props}
      narrow
      title={person.name || person.email}
      crumbs={[
        { href: "/admin/users", label: "People" },
        { href: `/admin/users/${person.id}`, label: person.name || person.email },
      ]}
      banner={
        <Note tone="info" role="status">
          Editing profile for <strong>{person.email}</strong>. Changes apply to their LifeSmart
          account.
        </Note>
      }
    >
      <Card
        title="Their details"
        text="Only the person themselves can change their photo."
        id="details"
        aside={<Avatar name={person.name} email={person.email} image={person.image} size="lg" />}
      >
        <Form
          action={`/api/admin/users/${person.id}/profile`}
          method="PATCH"
          done="Profile saved."
          guard
        >
          <DetailsFields
            name={person.name}
            profile={{
              ...props.profile,
              organisation: props.profile.organisation || props.organisation || "",
            }}
            work={props.employee}
          />
          <div class="form-actions">
            <Button type="submit" variant="primary">
              Save details
            </Button>
          </div>
        </Form>
      </Card>
    </AccountPage>
  );
}

export function privacyPage(props: Base & { password: boolean }) {
  const { site } = props;
  return (
    <AccountPage
      {...props}
      narrow
      title="Privacy"
      intro="What we hold about you, and how to take it or remove it."
    >
      <Card
        title="Analytics"
        text="Choose whether we may count anonymous page visits to improve LifeSmart. No ads are used."
        id="consents"
      >
        <div class="cluster">
          <Button attrs={{ "data-consent-settings": true }}>Change analytics choice</Button>
          <a href={site.privacyUrl}>Read the privacy policy</a>
        </div>
      </Card>
      <Card
        title="Your data"
        text="Your details, organisations, devices, security activity and the emails we sent you, in one file. What you do inside each app is held by that app."
        id="export"
      >
        <ActionButton
          icon="download"
          action="/api/me/export"
          done="Downloaded."
          attrs={{ "data-download": true }}
        >
          Download my data
        </ActionButton>
        <p class="hint">
          The file is JSON, which other services can read. For a copy of data held by an app,{" "}
          <a href="/help?topic=privacy#contact">ask us</a>. See also{" "}
          <a href="/privacy/data">what we hold, and for how long</a>.
        </p>
      </Card>
      <Card
        title="Delete account"
        text="This removes your LifeSmart sign-in and everything in this account, straight away. Data inside each app stays with that app until you ask for it to be removed."
        danger
        id="delete"
      >
        <Button variant="danger" opens="delete-dialog">
          Delete my account
        </Button>
      </Card>
      <Dialog
        id="delete-dialog"
        title="Delete your account?"
        text="You will be signed out of every LifeSmart tool. This cannot be undone."
      >
        <Form action="/api/auth/delete-user" next="/sign-in?deleted=1">
          {props.password ? (
            <Field
              name="password"
              label="Your password"
              type="password"
              autocomplete="current-password"
              required
              maxlength={128}
            />
          ) : null}
          <Field
            name="confirm"
            label="Type DELETE to confirm"
            autocomplete="off"
            required
            attrs={{ pattern: "DELETE", title: "Type DELETE in capitals." }}
          />
          <div class="form-actions">
            <Button type="submit" variant="danger-solid">
              Delete account
            </Button>
            <Button attrs={{ "data-close": true }}>Keep my account</Button>
          </div>
        </Form>
      </Dialog>
    </AccountPage>
  );
}

export function accessPage(props: Base & { apps: LauncherApp[] }) {
  const { viewer } = props;
  const open = props.apps.filter((a) => !a.locked);
  const org = viewer.org;
  const runs = org && org.role !== "member";
  const can: [IconName, Child, string?][] = [
    ["user", "Change your profile, sign-in methods and email choices", "/profile"],
    ...(org ? ([["building", `See what is shared with ${org.name}`]] as [IconName, Child][]) : []),
    ...(runs
      ? ([["users", `Manage people and settings for ${org.name}`, "/org"]] as [
          IconName,
          Child,
          string,
        ][])
      : []),
    ...(viewer.isStaff
      ? ([["shield", "Open the LifeSmart admin console", "/admin"]] as [IconName, Child, string][])
      : []),
  ];
  return (
    <AccountPage {...props} narrow title="Access" intro="What this account can open and do.">
      {viewer.orgs.length ? (
        <Card title="Organisations" id="organisations">
          <ul class="rows">
            {viewer.orgs.map((o) => (
              <Row
                lead={<Avatar name={o.name} image={o.logo} size="sm" square />}
                title={o.name}
                text={ORG_ROLE_LABELS[o.role] ?? o.role}
              >
                {o.id === org?.id ? (
                  <Badge tone="ok">Current</Badge>
                ) : (
                  <ActionButton
                    size="sm"
                    action="/api/me/active-org"
                    payload={{ organisationId: o.id }}
                    done={`You are now in ${o.name}.`}
                  >
                    Switch to this
                  </ActionButton>
                )}
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      {viewer.rules && hasRules(viewer.rules) ? (
        <Card
          title="Sign-in rules"
          id="rules"
          text="Set by your organisation. They apply wherever you use this account."
        >
          <Facts items={ruleFacts(viewer.rules)} />
        </Card>
      ) : null}
      <Card title="Apps you can open" id="apps-open">
        {open.length ? (
          <ul class="rows">
            {open.map((app) => (
              <Row icon="apps" title={app.name} text={app.description} href={`/go/${app.id}`} />
            ))}
          </ul>
        ) : (
          <EmptyState icon="apps" title="No apps yet" text="Ask your organisation for access." />
        )}
      </Card>
      <Card
        title="What you can do"
        id="can"
        text={viewer.roleNames.length ? `Roles: ${viewer.roleNames.join(", ")}` : undefined}
      >
        <ul class="rows">
          {can.map(([icon, title, href]) => (
            <Row icon={icon} title={title} href={href} />
          ))}
        </ul>
      </Card>
      {viewer.isStaff && viewer.permissions.length ? (
        <Card
          title="Permission keys"
          text="The raw keys LifeSmart apps check. Only staff see this list."
          id="keys"
        >
          <ul class="cluster">
            {viewer.permissions.map((key) => (
              <li>
                <code>{key}</code>
              </li>
            ))}
          </ul>
        </Card>
      ) : null}
    </AccountPage>
  );
}

const FAQ: { id: string; q: string; a: Child }[] = [
  {
    id: "cannot-sign-in",
    q: "I cannot sign in",
    a: (
      <>
        Check you are using the address your invitation went to. If you have forgotten your
        password, <a href="/forgot-password">reset it</a>. If you signed up with Google, use the
        Google button instead of a password.
      </>
    ),
  },
  {
    id: "no-email",
    q: "An email from LifeSmart has not arrived",
    a: "Look in your junk or spam folder and wait five minutes. School and work systems sometimes hold back new senders: ask your IT team to allow mail from lifesmartfinance.com.",
  },
  {
    id: "lost-phone",
    q: "I have lost my phone or authenticator app",
    a: (
      <>
        Sign in with one of your backup codes or another passkey, then{" "}
        <a href="/security/two-step">set up your new phone</a>. If you have neither,{" "}
        <a href="/recover">recover your account</a>. It takes a day, so nobody else can rush it.
      </>
    ),
  },
  {
    id: "passkeys",
    q: "What is a passkey?",
    a: (
      <>
        A way to sign in with your face, fingerprint or screen lock instead of a password. It never
        leaves your device or password manager, and it cannot be typed into a fake site.{" "}
        <a href="/security/two-step">Add one</a>.
      </>
    ),
  },
  {
    id: "invitation",
    q: "My invitation has expired",
    a: "Open the link anyway and ask for a new one from that page. The person who invited you gets a message.",
  },
  {
    id: "wrong-app",
    q: "An app says I do not have access",
    a: (
      <>
        Your organisation chooses which apps it uses. On your <a href="/">home page</a>, press Ask
        for access under the app and we tell the right person.
      </>
    ),
  },
  {
    id: "strange-activity",
    q: "I saw a sign-in that was not me",
    a: (
      <>
        <a href="/security/devices">Sign that device out</a>, then{" "}
        <a href="/security/sign-in#password">change your password</a>. Adding a passkey stops it
        happening again.
      </>
    ),
  },
];

export function helpPage(
  props: Base & { topic?: string; errorCode?: string; reference?: string; from?: string },
) {
  return (
    <AccountPage {...props} narrow title="Help" intro="Answers first, then a person.">
      <Card title="Common questions" id="questions">
        <div class="faq">
          {FAQ.map((item) => (
            <details id={item.id}>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </Card>
      <Card
        title="Ask us"
        text={`We reply to ${props.viewer.email}, usually within one working day.`}
        id="contact"
      >
        <Form
          action="/api/me/support"
          done="Sent. We will reply by email."
          payload={{
            page: props.from,
            errorCode: props.errorCode,
            reference: props.reference,
          }}
          guard
        >
          <Select
            name="topic"
            label="What is it about?"
            required
            value={props.topic ?? ""}
            options={[{ value: "", label: "Choose one" }, ...SUPPORT_TOPICS]}
          />
          <TextArea
            name="message"
            label="What happened?"
            required
            maxlength={4000}
            hint="Never include a password or a sign-in code. We will not ask for one."
          />
          {props.reference ? (
            <p class="hint">Error reference {props.reference} goes with your message.</p>
          ) : null}
          <div class="form-actions">
            <Button type="submit" variant="primary">
              Send
            </Button>
          </div>
        </Form>
      </Card>
      <p class="muted">
        Prefer another way? <a href={HELP_URL}>Contact LifeSmart</a> on our main site.
      </p>
    </AccountPage>
  );
}

const STEPS = ["details", "security", "apps", "emails"] as const;
export type SetupStep = (typeof STEPS)[number];
export const setupStep = (value: string | undefined): SetupStep =>
  STEPS.find((s) => s === value) ?? "details";

/** Something they agreed to has changed, or they signed up without seeing it. */
export function agreePage(props: Base & { policies: PolicyVersion[]; next: string }) {
  const { policies, next } = props;
  return (
    <AccountPage
      {...props}
      narrow
      title="Before you carry on"
      intro="Please read these and agree to them. It takes a minute."
    >
      <Card>
        <ul class="rows">
          {policies.map((policy) => (
            <Row
              icon="privacy"
              title={
                <a href={policy.url} target="_blank" rel="noopener">
                  {POLICIES[policy.policy]}
                </a>
              }
              text={policy.summary ?? "How LifeSmart works with you and your information."}
            />
          ))}
        </ul>
        <div class="form-actions">
          <ActionButton variant="primary" action="/api/me/agree" payload={{ next }}>
            I agree
          </ActionButton>
          <Button href="/sign-out">Sign out</Button>
        </div>
      </Card>
    </AccountPage>
  );
}

export function setupPage(
  props: Base & { step: SetupStep; apps: LauncherApp[]; security: SecurityState },
) {
  const { step, viewer, security } = props;
  const at = STEPS.indexOf(step);
  const next = STEPS[at + 1];
  const to = next ? `/setup?step=${next}` : undefined;
  const titles: Record<SetupStep, string> = {
    details: viewer.org ? `Welcome to ${viewer.org.name}` : "Welcome to LifeSmart",
    security: "Make signing in safe and quick",
    apps: "Your apps",
    emails: "One last thing",
  };
  const intros: Record<SetupStep, string> = {
    details: "Check we have your details right. It takes about a minute.",
    security: "A passkey lets you sign in with your face, fingerprint or screen lock.",
    apps: "One sign-in opens all of these. They are always on your home page.",
    emails: "Choose what we email you about.",
  };
  const strong = security.passkeys.length > 0 || security.totp;
  const Forward = () => (
    <div class="form-actions">
      <Button href={to} variant={step === "security" && !strong ? "default" : "primary"}>
        {step === "security" && !strong ? "Not now" : "Continue"}
      </Button>
    </div>
  );
  return (
    <AccountPage
      {...props}
      narrow
      title={titles[step]}
      intro={intros[step]}
      actions={
        <ActionButton variant="quiet" action="/api/me/setup/finish" next="/">
          Skip setup
        </ActionButton>
      }
    >
      <div class="stack-sm">
        <progress class="progress" max={STEPS.length} value={at + 1} aria-label="Setup progress" />
        <p class="hint">
          Step {at + 1} of {STEPS.length}
        </p>
      </div>
      {step === "details" ? (
        <Card title="Your details" id="details">
          <Form action="/api/profile/me" method="PATCH" next={to}>
            <DetailsFields
              name={viewer.name}
              profile={viewer.profile}
              work={viewer.principal === "employee"}
              organisation={viewer.organisationName}
            />
            <div class="form-actions">
              <Button type="submit" variant="primary">
                Save and continue
              </Button>
            </div>
          </Form>
        </Card>
      ) : null}
      {step === "security" ? (
        <Card title={strong ? "Strong sign-in is on" : "Add a passkey"} id="passkeys">
          {strong ? (
            <Note tone="ok">You are protected. You can add more ways to sign in at any time.</Note>
          ) : (
            <>
              <div data-needs-passkeys>
                <Button variant="primary" icon="fingerprint" attrs={{ "data-add-passkey": true }}>
                  Add a passkey
                </Button>
              </div>
              <p data-without-passkeys hidden>
                This browser cannot make passkeys.
              </p>
              <p>
                Prefer codes from an app?{" "}
                <a href="/security/two-step#totp">Set up an authenticator app</a>.
              </p>
            </>
          )}
          {viewer.mfa.required && !strong ? (
            <Note tone="warn">
              Your role needs this. You can do it later
              {viewer.mfa.deadline ? `, but before ${ukDate(viewer.mfa.deadline)}` : ""}.
            </Note>
          ) : null}
          <Forward />
        </Card>
      ) : null}
      {step === "apps" ? (
        <>
          {props.apps.length ? (
            <ul class="apps">
              {props.apps
                .filter((a) => !a.locked)
                .map((app) => (
                  <AppTile app={app} />
                ))}
            </ul>
          ) : (
            <EmptyState icon="apps" title="No apps yet" text="They appear on your home page." />
          )}
          <Forward />
        </>
      ) : null}
      {step === "emails" ? <NotificationsCard profile={viewer.profile} next="/setup/done" /> : null}
    </AccountPage>
  );
}
