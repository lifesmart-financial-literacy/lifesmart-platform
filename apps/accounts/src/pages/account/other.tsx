import { language, LANGUAGES, t } from "../../i18n";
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
import { AccountPage, orgRole } from "../../ui/layout";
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
    { value: "", label: t("Match my device") },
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
        label={t("Full name")}
        autocomplete="name"
        required
        maxlength={120}
        value={props.name}
      />
      {props.work ? (
        <>
          <Field
            name="jobTitle"
            label={t("Job title")}
            autocomplete="organization-title"
            maxlength={120}
            value={profile.jobTitle}
          />
          <Select
            name="employeeType"
            label={t("Employment")}
            value={profile.employeeType ?? ""}
            options={[{ value: "", label: t("Not set") }, ...EMPLOYEE_TYPE_OPTIONS]}
          />
          <Field
            name="organisation"
            label={t("Team or organisation")}
            autocomplete="organization"
            maxlength={120}
            value={props.organisation ?? profile.organisation}
            readonly={Boolean(props.organisation)}
            hint={props.organisation ? t("Comes from your organisation membership.") : undefined}
          />
        </>
      ) : null}
      <Select
        name="timezone"
        label={t("Time zone")}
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
      title={t("Profile")}
      intro={t("How you appear in every LifeSmart tool, and how this site looks to you.")}
      banner={<MfaBanner viewer={viewer} />}
    >
      <Card title={t("Photo")} id="photo">
        <div class="cluster">
          <Avatar name={viewer.name} email={viewer.email} image={viewer.image} size="lg" />
          <div class="stack-sm">
            <div class="cluster">
              <label class="btn" for="photo-file">
                <Icon name="upload" />
                <span class="btn-label">{viewer.image ? t("Change photo") : t("Add a photo")}</span>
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
                  done={t("Photo removed.")}
                >
                  {t("Remove")}
                </ActionButton>
              ) : null}
            </div>
            <p class="hint">{t("You can crop it next. Without one, people see your initials.")}</p>
          </div>
        </div>
      </Card>
      {!employee && viewer.org ? (
        <Card
          title={t("Your organisation")}
          text={t("Set by your organisation, so it cannot be changed here.")}
          id="organisation"
        >
          <Facts
            items={[
              [t("Organisation"), viewer.org.name],
              [t("Your role"), orgRole(viewer.org.role)],
            ]}
          />
        </Card>
      ) : null}
      <Card title={t("Your details")} id="details">
        <Form action="/api/profile/me" method="PATCH" done={t("Profile saved.")} guard>
          <DetailsFields
            name={viewer.name}
            profile={profile}
            work={employee}
            organisation={viewer.organisationName}
          />
          <div class="form-actions">
            <Button type="submit" variant="primary">
              {t("Save details")}
            </Button>
          </div>
        </Form>
      </Card>
      <Card title={t("Display")} text={t("Applies on every device you sign in to.")} id="display">
        <Form
          action="/api/profile/me"
          method="PATCH"
          done={t("Theme saved.")}
          attrs={{ "data-autosave": true }}
        >
          <Choices
            name="themePreference"
            legend={t("Theme")}
            value={profile.themePreference}
            options={[
              { value: "system", label: t("Match my device") },
              { value: "light", label: t("Light") },
              { value: "dark", label: t("Dark") },
            ]}
          />
        </Form>
        {props.site.languages.length > 1 ? (
          <Form action="/api/me/display" next="/profile" attrs={{ "data-autosave": true }}>
            <Choices
              name="language"
              legend={t("Language")}
              value={language()}
              options={props.site.languages.map((code) => ({
                value: code,
                label: LANGUAGES[code].name,
              }))}
            />
          </Form>
        ) : null}
        <Form action="/api/me/display" done={t("Display saved.")} attrs={{ "data-autosave": true }}>
          <Choices
            name="textSize"
            legend={t("Text size")}
            value={settings.textSize}
            options={[
              { value: "normal", label: t("Normal") },
              { value: "large", label: t("Large") },
              { value: "larger", label: t("Larger") },
            ]}
          />
          <Choices
            name="contrast"
            legend={t("Contrast")}
            value={settings.contrast}
            options={[
              { value: "normal", label: t("Normal") },
              { value: "more", label: t("More") },
            ]}
          />
          <Choices
            name="motion"
            legend={t("Movement")}
            value={settings.motion}
            options={[
              { value: "system", label: t("Match my device") },
              { value: "reduce", label: t("Less movement") },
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
    <Card title={t("Emails from us")} id="notifications">
      <Form
        action="/api/profile/me"
        method="PATCH"
        done={next ? undefined : t("Email choices saved.")}
        next={next}
        attrs={next ? undefined : { "data-autosave": true }}
      >
        <Checkbox
          name="notifyEmailSecurity"
          label={t("Security alerts")}
          hint={t(
            "New devices, password and two-step changes. We always email you about address changes and account recovery.",
          )}
          checked={profile.notifyEmailSecurity}
        />
        <Checkbox
          name="notifyEmailProduct"
          label={t("Product updates and tips")}
          hint={t("Now and then, never more than monthly.")}
          checked={profile.notifyEmailProduct}
        />
        {next ? (
          <div class="form-actions">
            <Button type="submit" variant="primary">
              {t("Finish")}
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
        { href: "/admin/users", label: t("People") },
        { href: `/admin/users/${person.id}`, label: person.name || person.email },
      ]}
      banner={
        <Note
          tone="info"
          role="status"
        >{t`Editing profile for ${(<strong>{person.email}</strong>)}. Changes apply to their LifeSmart account.`}</Note>
      }
    >
      <Card
        title={t("Their details")}
        text={t("Only the person themselves can change their photo.")}
        id="details"
        aside={<Avatar name={person.name} email={person.email} image={person.image} size="lg" />}
      >
        <Form
          action={`/api/admin/users/${person.id}/profile`}
          method="PATCH"
          done={t("Profile saved.")}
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
              {t("Save details")}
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
      title={t("Privacy")}
      intro={t("What we hold about you, and how to take it or remove it.")}
    >
      <Card
        title={t("Analytics")}
        text={t(
          "Choose whether we may count anonymous page visits to improve LifeSmart. No ads are used.",
        )}
        id="consents"
      >
        <div class="cluster">
          <Button attrs={{ "data-consent-settings": true }}>{t("Change analytics choice")}</Button>
          <a href={site.privacyUrl}>{t("Read the privacy policy")}</a>
        </div>
      </Card>
      <Card
        title={t("Your data")}
        text={t(
          "Your details, organisations, devices, security activity and the emails we sent you, in one file. What you do inside each app is held by that app.",
        )}
        id="export"
      >
        <ActionButton
          icon="download"
          action="/api/me/export"
          done={t("Downloaded.")}
          attrs={{ "data-download": true }}
        >
          {t("Download my data")}
        </ActionButton>
        <p class="hint">{t`The file is JSON, which other services can read. For a copy of data held by an app, ${(<a href="/help?topic=privacy#contact">{t("ask us")}</a>)}. See also ${(<a href="/privacy/data">{t("what we hold, and for how long")}</a>)}.`}</p>
      </Card>
      <Card
        title={t("Delete account")}
        text={t(
          "This removes your LifeSmart sign-in and everything in this account, straight away. Data inside each app stays with that app until you ask for it to be removed.",
        )}
        danger
        id="delete"
      >
        <Button variant="danger" opens="delete-dialog">
          {t("Delete my account")}
        </Button>
      </Card>
      <Dialog
        id="delete-dialog"
        title={t("Delete your account?")}
        text={t("You will be signed out of every LifeSmart tool. This cannot be undone.")}
      >
        <Form action="/api/auth/delete-user" next="/sign-in?deleted=1">
          {props.password ? (
            <Field
              name="password"
              label={t("Your password")}
              type="password"
              autocomplete="current-password"
              required
              maxlength={128}
            />
          ) : null}
          <Field
            name="confirm"
            label={t("Type DELETE to confirm")}
            autocomplete="off"
            required
            attrs={{ pattern: "DELETE", title: t("Type DELETE in capitals.") }}
          />
          <div class="form-actions">
            <Button type="submit" variant="danger-solid">
              {t("Delete account")}
            </Button>
            <Button attrs={{ "data-close": true }}>{t("Keep my account")}</Button>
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
    ["user", t("Change your profile, sign-in methods and email choices"), "/profile"],
    ...(org ? ([["building", t`See what is shared with ${org.name}`]] as [IconName, Child][]) : []),
    ...(runs
      ? ([["users", t`Manage people and settings for ${org.name}`, "/org"]] as [
          IconName,
          Child,
          string,
        ][])
      : []),
    ...(viewer.isStaff
      ? ([["shield", t("Open the LifeSmart admin console"), "/admin"]] as [
          IconName,
          Child,
          string,
        ][])
      : []),
  ];
  return (
    <AccountPage
      {...props}
      narrow
      title={t("Access")}
      intro={t("What this account can open and do.")}
    >
      {viewer.orgs.length ? (
        <Card title={t("Organisations")} id="organisations">
          <ul class="rows">
            {viewer.orgs.map((o) => (
              <Row
                lead={<Avatar name={o.name} image={o.logo} size="sm" square />}
                title={o.name}
                text={orgRole(o.role)}
              >
                {o.id === org?.id ? (
                  <Badge tone="ok">{t("Current")}</Badge>
                ) : (
                  <ActionButton
                    size="sm"
                    action="/api/me/active-org"
                    payload={{ organisationId: o.id }}
                    done={t`You are now in ${o.name}.`}
                  >
                    {t("Switch to this")}
                  </ActionButton>
                )}
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      {viewer.rules && hasRules(viewer.rules) ? (
        <Card
          title={t("Sign-in rules")}
          id="rules"
          text={t("Set by your organisation. They apply wherever you use this account.")}
        >
          <Facts items={ruleFacts(viewer.rules)} />
        </Card>
      ) : null}
      <Card title={t("Apps you can open")} id="apps-open">
        {open.length ? (
          <ul class="rows">
            {open.map((app) => (
              <Row icon="apps" title={app.name} text={app.description} href={`/go/${app.id}`} />
            ))}
          </ul>
        ) : (
          <EmptyState
            icon="apps"
            title={t("No apps yet")}
            text={t("Ask your organisation for access.")}
          />
        )}
      </Card>
      <Card
        title={t("What you can do")}
        id="can"
        text={viewer.roleNames.length ? t`Roles: ${viewer.roleNames.join(", ")}` : undefined}
      >
        <ul class="rows">
          {can.map(([icon, title, href]) => (
            <Row icon={icon} title={title} href={href} />
          ))}
        </ul>
      </Card>
      {viewer.isStaff && viewer.permissions.length ? (
        <Card
          title={t("Permission keys")}
          text={t("The raw keys LifeSmart apps check. Only staff see this list.")}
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

const faq = (): { id: string; q: string; a: Child }[] => [
  {
    id: "cannot-sign-in",
    q: t("I cannot sign in"),
    a: (
      <>{t`Check you are using the address your invitation went to. If you have forgotten your password, ${(<a href="/forgot-password">{t("reset it")}</a>)}. If you signed up with Google, use the Google button instead of a password.`}</>
    ),
  },
  {
    id: "no-email",
    q: t("An email from LifeSmart has not arrived"),
    a: t(
      "Look in your junk or spam folder and wait five minutes. School and work systems sometimes hold back new senders: ask your IT team to allow mail from lifesmartfinance.com.",
    ),
  },
  {
    id: "lost-phone",
    q: t("I have lost my phone or authenticator app"),
    a: (
      <>{t`Sign in with one of your backup codes or another passkey, then ${(<a href="/security/two-step">{t("set up your new phone")}</a>)}. If you have neither, ${(<a href="/recover">{t("recover your account")}</a>)}. It takes a day, so nobody else can rush it.`}</>
    ),
  },
  {
    id: "passkeys",
    q: t("What is a passkey?"),
    a: (
      <>{t`A way to sign in with your face, fingerprint or screen lock instead of a password. It never leaves your device or password manager, and it cannot be typed into a fake site. ${(<a href="/security/two-step">{t("Add one")}</a>)}.`}</>
    ),
  },
  {
    id: "invitation",
    q: t("My invitation has expired"),
    a: t(
      "Open the link anyway and ask for a new one from that page. The person who invited you gets a message.",
    ),
  },
  {
    id: "wrong-app",
    q: t("An app says I do not have access"),
    a: (
      <>{t`Your organisation chooses which apps it uses. On your ${(<a href="/">{t("home page")}</a>)}, press Ask for access under the app and we tell the right person.`}</>
    ),
  },
  {
    id: "strange-activity",
    q: t("I saw a sign-in that was not me"),
    a: (
      <>{t`${(<a href="/security/devices">{t("Sign that device out")}</a>)}, then ${(<a href="/security/sign-in#password">{t("change your password")}</a>)}. Adding a passkey stops it happening again.`}</>
    ),
  },
];

export function helpPage(
  props: Base & { topic?: string; errorCode?: string; reference?: string; from?: string },
) {
  return (
    <AccountPage {...props} narrow title={t("Help")} intro={t("Answers first, then a person.")}>
      <Card title={t("Common questions")} id="questions">
        <div class="faq">
          {faq().map((item) => (
            <details id={item.id}>
              <summary>{item.q}</summary>
              <p>{item.a}</p>
            </details>
          ))}
        </div>
      </Card>
      <Card
        title={t("Ask us")}
        text={t`We reply to ${props.viewer.email}, usually within one working day.`}
        id="contact"
      >
        <Form
          action="/api/me/support"
          done={t("Sent. We will reply by email.")}
          payload={{
            page: props.from,
            errorCode: props.errorCode,
            reference: props.reference,
          }}
          guard
        >
          <Select
            name="topic"
            label={t("What is it about?")}
            required
            value={props.topic ?? ""}
            options={[
              { value: "", label: t("Choose one") },
              ...SUPPORT_TOPICS.map((s) => ({ ...s, label: t(s.label) })),
            ]}
          />
          <TextArea
            name="message"
            label={t("What happened?")}
            required
            maxlength={4000}
            hint={t("Never include a password or a sign-in code. We will not ask for one.")}
          />
          {props.reference ? (
            <p class="hint">{t`Error reference ${props.reference} goes with your message.`}</p>
          ) : null}
          <div class="form-actions">
            <Button type="submit" variant="primary">
              {t("Send")}
            </Button>
          </div>
        </Form>
      </Card>
      <p class="muted">{t`Prefer another way? ${(<a href={HELP_URL}>{t("Contact LifeSmart")}</a>)} on our main site.`}</p>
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
      title={t("Before you carry on")}
      intro={t("Please read these and agree to them. It takes a minute.")}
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
              text={policy.summary ?? t("How LifeSmart works with you and your information.")}
            />
          ))}
        </ul>
        <div class="form-actions">
          <ActionButton variant="primary" action="/api/me/agree" payload={{ next }}>
            {t("I agree")}
          </ActionButton>
          <Button href="/sign-out">{t("Sign out")}</Button>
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
    details: viewer.org ? t`Welcome to ${viewer.org.name}` : t("Welcome to LifeSmart"),
    security: t("Make signing in safe and quick"),
    apps: t("Your apps"),
    emails: t("One last thing"),
  };
  const intros: Record<SetupStep, string> = {
    details: t("Check we have your details right. It takes about a minute."),
    security: t("A passkey lets you sign in with your face, fingerprint or screen lock."),
    apps: t("One sign-in opens all of these. They are always on your home page."),
    emails: t("Choose what we email you about."),
  };
  const strong = security.passkeys.length > 0 || security.totp;
  const Forward = () => (
    <div class="form-actions">
      <Button href={to} variant={step === "security" && !strong ? "default" : "primary"}>
        {step === "security" && !strong ? t("Not now") : t("Continue")}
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
          {t("Skip setup")}
        </ActionButton>
      }
    >
      <div class="stack-sm">
        <progress
          class="progress"
          max={STEPS.length}
          value={at + 1}
          aria-label={t("Setup progress")}
        />
        <p class="hint">{t`Step ${at + 1} of ${STEPS.length}`}</p>
      </div>
      {step === "details" ? (
        <Card title={t("Your details")} id="details">
          <Form action="/api/profile/me" method="PATCH" next={to}>
            <DetailsFields
              name={viewer.name}
              profile={viewer.profile}
              work={viewer.principal === "employee"}
              organisation={viewer.organisationName}
            />
            <div class="form-actions">
              <Button type="submit" variant="primary">
                {t("Save and continue")}
              </Button>
            </div>
          </Form>
        </Card>
      ) : null}
      {step === "security" ? (
        <Card title={strong ? t("Strong sign-in is on") : t("Add a passkey")} id="passkeys">
          {strong ? (
            <Note tone="ok">
              {t("You are protected. You can add more ways to sign in at any time.")}
            </Note>
          ) : (
            <>
              <div data-needs-passkeys>
                <Button variant="primary" icon="fingerprint" attrs={{ "data-add-passkey": true }}>
                  {t("Add a passkey")}
                </Button>
              </div>
              <p data-without-passkeys hidden>
                {t("This browser cannot make passkeys.")}
              </p>
              <p>{t`Prefer codes from an app? ${(<a href="/security/two-step#totp">{t("Set up an authenticator app")}</a>)}.`}</p>
            </>
          )}
          {viewer.mfa.required && !strong ? (
            <Note tone="warn">{t`Your role needs this. You can do it later${viewer.mfa.deadline ? t`, but before ${ukDate(viewer.mfa.deadline)}` : ""}.`}</Note>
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
            <EmptyState
              icon="apps"
              title={t("No apps yet")}
              text={t("They appear on your home page.")}
            />
          )}
          <Forward />
        </>
      ) : null}
      {step === "emails" ? <NotificationsCard profile={viewer.profile} next="/setup/done" /> : null}
    </AccountPage>
  );
}
