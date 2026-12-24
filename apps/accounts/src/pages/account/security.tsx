import type { Child, PropsWithChildren } from "hono/jsx";
import type { SecurityEvent } from "../../account/events";
import type { SecurityState } from "../../account/security";
import { securityHealth, TRUST_DAYS } from "../../account/security";
import type { PasskeyInfo } from "../../account/passkeys";
import type { ConnectedApp } from "../../connected-apps";
import { PASSWORD_MIN } from "../../passwords";
import type { PublicSession } from "../../sessions";
import { AccountPage } from "../../ui/layout";
import type { Site } from "../../ui/document";
import { plural, ukDate, ukDay } from "../../ui/format";
import type { Viewer } from "../../viewer";
import {
  ActionButton,
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Form,
  Menu,
  MenuItem,
  Note,
  Row,
  Tabs,
  Time,
} from "../../ui/kit";
import { EventRow, HealthList, MfaBanner } from "./home";

interface Base {
  site: Site;
  viewer: Viewer;
}

const SECTIONS = [
  { href: "/security", label: "Overview" },
  { href: "/security/sign-in", label: "Sign-in methods" },
  { href: "/security/two-step", label: "Two-step and passkeys" },
  { href: "/security/devices", label: "Devices" },
  { href: "/security/apps", label: "Connected apps" },
  { href: "/security/activity", label: "Activity" },
];

function SecurityPage(
  props: PropsWithChildren<Base & { title: string; intro?: Child; banner?: Child }>,
) {
  const { site } = props;
  return (
    <AccountPage
      {...props}
      narrow
      crumbs={site.path === "/security" ? undefined : [{ href: "/security", label: "Security" }]}
      banner={
        <>
          <MfaBanner viewer={props.viewer} />
          {props.banner}
        </>
      }
    >
      <Tabs
        label="Security"
        items={SECTIONS.map((s) => ({ ...s, current: s.href === site.path }))}
      />
      {props.children}
    </AccountPage>
  );
}

function RecoveryBanner({ security }: { security: SecurityState }) {
  if (!security.recoveryOpen) return null;
  return (
    <Note tone="danger" role="alert">
      <strong>Someone is recovering this account.</strong> Two-step sign-in and passkeys can be
      removed from {ukDate(security.recoveryOpen.readyAt)}. If that is not you, stop it now.{" "}
      <ActionButton size="sm" action="/api/me/recovery/stop" done="Recovery stopped.">
        Stop recovery
      </ActionButton>
    </Note>
  );
}

export function overviewPage(
  props: Base & { security: SecurityState; events: SecurityEvent[]; devices: number },
) {
  const { viewer, security, events } = props;
  return (
    <SecurityPage
      {...props}
      title="Security"
      intro="How you sign in, and what has happened on your account."
      banner={<RecoveryBanner security={security} />}
    >
      <Card title="Account safety" id="safety">
        <HealthList items={securityHealth(viewer, security)} />
      </Card>
      <Card title="Where you are signed in" id="where">
        <ul class="rows">
          <Row
            icon="laptop"
            title={plural(props.devices, "device")}
            text="Check them, name them, or sign them out."
            href="/security/devices"
          />
        </ul>
      </Card>
      <Card title="Recent activity" id="recent">
        {events.length ? (
          <ul class="rows">
            {events.map((event) => (
              <EventRow event={event} />
            ))}
          </ul>
        ) : (
          <p class="muted">Sign-ins and changes to your account will appear here.</p>
        )}
        <Button href="/security/activity">See all activity</Button>
      </Card>
    </SecurityPage>
  );
}

const State = ({ on, yes, no }: { on: boolean; yes: string; no: string }) => (
  <Badge tone={on ? "ok" : "neutral"}>{on ? yes : no}</Badge>
);

const NewPasswordField = () => (
  <Field
    name="newPassword"
    label="New password"
    type="password"
    autocomplete="new-password"
    required
    maxlength={128}
    hint={`${PASSWORD_MIN} or more characters. Three or four unrelated words work well.`}
    attrs={{ "data-meter": "", "data-min": PASSWORD_MIN }}
  />
);

export function signInMethodsPage(props: Base & { security: SecurityState }) {
  const { viewer, security: s } = props;
  const strong = s.passkeys.length > 0 || s.totp;
  const ways = [s.password, s.google, s.passkeys.length > 0].filter(Boolean).length;
  return (
    <SecurityPage
      {...props}
      title="Sign-in methods"
      intro="Every way you can get into your account."
      banner={<RecoveryBanner security={s} />}
    >
      {ways < 2 && !strong ? (
        <Note tone="warn">
          You have one way to sign in, and it can be stolen or lost.{" "}
          <a href="/security/two-step">Add a passkey</a> to be safer.
        </Note>
      ) : null}
      <Card title="How you sign in" id="methods">
        <ul class="rows">
          <Row
            icon="fingerprint"
            title="Passkeys"
            text="Your face, fingerprint or screen lock. The safest and quickest way."
            wrap
          >
            <State on={s.passkeys.length > 0} yes={`${s.passkeys.length} set up`} no="None" />
            <Button size="sm" href="/security/two-step">
              {s.passkeys.length ? "Manage" : "Add"}
            </Button>
          </Row>
          <Row
            icon="key"
            title={<span id="password">Password</span>}
            text={
              s.password
                ? "Used with your email address."
                : "Optional. You can sign in without one."
            }
            wrap
          >
            <State on={s.password} yes="On" no="Not set" />
            <Button size="sm" opens="password-dialog">
              {s.password ? "Change password" : "Add password"}
            </Button>
          </Row>
          {s.googleAvailable || s.google ? (
            <Row icon="link" title="Google" text="Sign in with a Google account." wrap>
              <State on={s.google} yes="Connected" no="Not connected" />
              {s.google ? (
                <ActionButton
                  size="sm"
                  action="/api/auth/unlink-account"
                  payload={{ providerId: "google" }}
                  done="Google disconnected."
                  disabled={ways < 2}
                  confirm={{
                    title: "Disconnect Google?",
                    body: "You will no longer be able to sign in with it. Your other ways to sign in keep working.",
                    button: "Disconnect",
                    danger: true,
                  }}
                >
                  Disconnect
                </ActionButton>
              ) : (
                <Button size="sm" attrs={{ "data-link-google": true }}>
                  Connect
                </Button>
              )}
            </Row>
          ) : null}
          <Row
            icon="shield"
            title="Authenticator app"
            text="Asked for after your password, as a second step."
            wrap
          >
            <State on={s.totp} yes="On" no="Off" />
            <Button size="sm" href="/security/two-step">
              {s.totp ? "Manage" : "Turn on"}
            </Button>
          </Row>
        </ul>
        {s.google && ways < 2 ? (
          <p class="hint">Add a password or passkey before you disconnect Google.</p>
        ) : null}
      </Card>

      <Card
        title="Email address"
        text="Where we send sign-in links and security alerts."
        id="email"
      >
        <ul class="rows">
          <Row icon="mail" title={viewer.email} wrap>
            <Badge tone={viewer.emailVerified ? "ok" : "warn"}>
              {viewer.emailVerified ? "Confirmed" : "Not confirmed"}
            </Badge>
            {!viewer.emailVerified && s.mail ? (
              <ActionButton
                size="sm"
                action="/api/auth/send-verification-email"
                payload={{ email: viewer.email, callbackURL: "/?verified=1" }}
                done="Sent. Open the link in the email to confirm."
              >
                Send link
              </ActionButton>
            ) : null}
            {s.mail && !s.emailChange ? (
              <Button size="sm" opens="email-dialog">
                Change email
              </Button>
            ) : null}
          </Row>
          {s.emailChange ? (
            <Row
              icon="clock"
              tone="warn"
              title={s.emailChange.newEmail}
              text={`Waiting to be confirmed. Ends ${ukDate(s.emailChange.expiresAt)}.`}
              wrap
            >
              <ActionButton size="sm" action="/api/me/email/cancel" done="Email change cancelled.">
                Cancel change
              </ActionButton>
            </Row>
          ) : null}
        </ul>
      </Card>

      {s.mail ? (
        <Card
          title="Recovery email"
          text="A second address that can help you back in if you lose your phone or passkey."
          id="recovery"
        >
          <ul class="rows">
            <Row
              icon="help"
              title={s.recovery?.email ?? "Not set"}
              text={s.recovery ? null : "Use a personal address you will keep."}
              wrap
            >
              {s.recovery ? (
                <Badge tone={s.recovery.verified ? "ok" : "warn"}>
                  {s.recovery.verified ? "Confirmed" : "Not confirmed"}
                </Badge>
              ) : null}
              {s.recovery && !s.recovery.verified ? (
                <Button size="sm" variant="primary" opens="recovery-code">
                  Enter code
                </Button>
              ) : null}
              <Button size="sm" opens="recovery-dialog">
                {s.recovery ? "Change" : "Add recovery email"}
              </Button>
              {s.recovery ? (
                <ActionButton
                  size="sm"
                  action="/api/me/recovery-email/remove"
                  done="Recovery email removed."
                >
                  Remove
                </ActionButton>
              ) : null}
            </Row>
          </ul>
        </Card>
      ) : null}

      <Dialog
        id="password-dialog"
        title={s.password ? "Change password" : "Add a password"}
        text={
          s.password
            ? "Your other devices will be signed out."
            : "You can then sign in without Google."
        }
      >
        <Form
          action={s.password ? "/api/auth/change-password" : "/api/me/password"}
          payload={s.password ? { revokeOtherSessions: true } : undefined}
          done={s.password ? "Password changed. Other devices are signed out." : "Password added."}
        >
          {s.password ? (
            <Field
              name="currentPassword"
              label="Current password"
              type="password"
              autocomplete="current-password"
              required
              maxlength={128}
            />
          ) : null}
          <NewPasswordField />
          <div class="form-actions">
            <Button type="submit" variant="primary">
              Save password
            </Button>
            <Button attrs={{ "data-close": true }}>Cancel</Button>
          </div>
        </Form>
      </Dialog>
      <Dialog
        id="email-dialog"
        title="Change email"
        text="We send a link to the new address. Nothing changes until you open it, and we tell your old address straight away."
      >
        <Form action="/api/me/email" done="Check your new inbox for the link.">
          <Field name="newEmail" label="New email" type="email" autocomplete="email" required />
          <div class="form-actions">
            <Button type="submit" variant="primary">
              Send link
            </Button>
            <Button attrs={{ "data-close": true }}>Cancel</Button>
          </div>
        </Form>
      </Dialog>
      <Dialog
        id="recovery-dialog"
        title="Recovery email"
        text="We send a code to check it is yours."
      >
        <Form
          action="/api/me/recovery-email"
          done="We have sent a code to that address."
          attrs={{ "data-then-open": "recovery-code" }}
        >
          <Field
            name="recoveryEmail"
            label="Recovery email"
            type="email"
            autocomplete="off"
            required
          />
          <div class="form-actions">
            <Button type="submit" variant="primary">
              Send code
            </Button>
            <Button attrs={{ "data-close": true }}>Cancel</Button>
          </div>
        </Form>
      </Dialog>
      <Dialog id="recovery-code" title="Enter the code" text="It is in the email we just sent.">
        <Form action="/api/me/recovery-email/verify" done="Recovery email confirmed.">
          <Field
            name="code"
            label="6 digit code"
            inputmode="numeric"
            autocomplete="one-time-code"
            required
            maxlength={6}
          />
          <div class="form-actions">
            <Button type="submit" variant="primary">
              Confirm
            </Button>
            <Button attrs={{ "data-close": true }}>Cancel</Button>
          </div>
        </Form>
      </Dialog>
    </SecurityPage>
  );
}

function PasskeyRow({ passkey, last }: { passkey: PasskeyInfo; last: boolean }) {
  const facts = [
    passkey.provider && passkey.provider !== passkey.name ? passkey.provider : null,
    passkey.synced ? "On all your devices" : "On one device",
    passkey.createdAt ? `Added ${ukDate(passkey.createdAt)}` : null,
  ].filter(Boolean);
  return (
    <Row
      icon="fingerprint"
      title={passkey.name}
      text={
        <>
          {facts.join(". ")}.{" "}
          {passkey.lastUsedAt ? (
            <>
              Last used <Time at={passkey.lastUsedAt} />.
            </>
          ) : (
            "Not used yet."
          )}
        </>
      }
    >
      <Menu label={`Options for ${passkey.name}`}>
        <MenuItem
          icon="edit"
          attrs={{
            "data-rename": "/api/me/passkeys/rename",
            "data-id": passkey.id,
            "data-value": passkey.name,
            "data-title": "Rename passkey",
          }}
        >
          Rename
        </MenuItem>
        <MenuItem
          icon="trash"
          danger
          action="/api/auth/passkey/delete-passkey"
          payload={{ id: passkey.id }}
          done="Passkey removed."
          confirm={{
            title: `Remove ${passkey.name}?`,
            body: last
              ? "This is your only passkey. You will need another way to sign in. Delete it from your device or password manager too."
              : "You will not be able to sign in with it again. Delete it from your device or password manager too.",
            button: "Remove passkey",
            danger: true,
          }}
        >
          Remove
        </MenuItem>
      </Menu>
    </Row>
  );
}

export function twoStepPage(props: Base & { security: SecurityState }) {
  const { security: s } = props;
  // Each dialog has its own copy, so each needs its own id for the label to point at.
  const password = (id: string) =>
    s.password ? (
      <Field
        id={id}
        name="password"
        label="Your password"
        type="password"
        autocomplete="current-password"
        required
        maxlength={128}
      />
    ) : null;
  return (
    <SecurityPage
      {...props}
      title="Two-step and passkeys"
      intro="Stop someone who has your password from getting in."
      banner={<RecoveryBanner security={s} />}
    >
      <Card
        title="Passkeys"
        text="Sign in with your face, a fingerprint or your screen lock. Nothing to type, nothing to steal."
        aside={
          <Badge tone={s.passkeys.length ? "ok" : "neutral"}>
            {s.passkeys.length ? "On" : "Off"}
          </Badge>
        }
        id="passkeys"
      >
        {s.passkeys.length ? (
          <ul class="rows">
            {s.passkeys.map((passkey) => (
              <PasskeyRow passkey={passkey} last={s.passkeys.length === 1} />
            ))}
          </ul>
        ) : null}
        <div data-needs-passkeys>
          <Button
            variant={s.passkeys.length ? "default" : "primary"}
            icon="plus"
            attrs={{ "data-add-passkey": true }}
          >
            Add a passkey
          </Button>
        </div>
        <Note tone="info">
          <span data-without-passkeys hidden>
            This browser cannot make passkeys. Try your phone, or use an authenticator app.
          </span>
          <span data-needs-passkeys>
            Add one on each kind of device you use, so losing one never locks you out.
          </span>
        </Note>
      </Card>

      <Card
        title="Authenticator app"
        text="An app such as Google Authenticator or 1Password makes a 6 digit code to type after your password."
        aside={<Badge tone={s.totp ? "ok" : "neutral"}>{s.totp ? "On" : "Off"}</Badge>}
        id="totp"
      >
        {s.totp ? (
          <ul class="rows">
            <Row
              icon="shield"
              title="Backup codes"
              text={
                s.backupCodesLeft === null
                  ? "One-time codes for when you do not have your phone."
                  : `${plural(s.backupCodesLeft, "code")} left. Each works once if you do not have your phone.`
              }
              wrap
            >
              {s.backupCodesLeft !== null && s.backupCodesLeft < 4 ? (
                <Badge tone="warn">Running low</Badge>
              ) : null}
              <Button size="sm" opens="codes-dialog">
                Make new codes
              </Button>
            </Row>
            <Row icon="trash" title="Turn off" text="Your password alone would be enough." wrap>
              <Button size="sm" variant="danger" opens="totp-off-dialog">
                Turn off
              </Button>
            </Row>
          </ul>
        ) : (
          <Button variant={s.passkeys.length ? "default" : "primary"} opens="totp-dialog">
            Set up authenticator app
          </Button>
        )}
      </Card>

      {s.totp ? (
        <Card
          title="Trusted browsers"
          text={
            s.trustAllowed
              ? `Tick "Do not ask again on this device" when you sign in to skip the code there for ${TRUST_DAYS} days.`
              : "Your role asks for a code at every sign-in, so browsers cannot be trusted."
          }
          id="trusted"
        >
          {s.trusted.length ? (
            <ul class="rows">
              <Row
                icon="laptop"
                title={plural(s.trusted.length, "trusted browser")}
                text={`The last one ends ${ukDate(
                  s.trusted
                    .map((t) => t.expiresAt)
                    .sort()
                    .at(-1)!,
                )}.`}
              >
                <ActionButton
                  size="sm"
                  action="/api/me/trusted-devices/forget"
                  done="Every browser will be asked for a code again."
                >
                  Forget all
                </ActionButton>
              </Row>
            </ul>
          ) : (
            <p class="muted">No trusted browsers.</p>
          )}
        </Card>
      ) : null}

      <Dialog
        id="totp-dialog"
        title="Set up your authenticator app"
        text={s.password ? "First, confirm it is you." : "You will need your phone."}
      >
        <Form action="/api/auth/two-factor/enable" attrs={{ "data-totp-start": true }}>
          {password("password-1")}
          <div class="form-actions">
            <Button type="submit" variant="primary">
              Continue
            </Button>
            <Button attrs={{ "data-close": true }}>Cancel</Button>
          </div>
        </Form>
      </Dialog>
      <Dialog
        id="codes-dialog"
        title="Make new backup codes"
        text="Your old codes stop working straight away."
      >
        <Form
          action="/api/auth/two-factor/generate-backup-codes"
          attrs={{ "data-backup-codes": true }}
        >
          {password("password-2")}
          <div class="form-actions">
            <Button type="submit" variant="primary">
              Make codes
            </Button>
            <Button attrs={{ "data-close": true }}>Cancel</Button>
          </div>
        </Form>
      </Dialog>
      <Dialog
        id="totp-off-dialog"
        title="Turn off the authenticator app?"
        text="Anyone with your password could sign in. Your backup codes will stop working too."
      >
        <Form action="/api/auth/two-factor/disable" done="Authenticator app removed.">
          {password("password-3")}
          <div class="form-actions">
            <Button type="submit" variant="danger">
              Turn off
            </Button>
            <Button attrs={{ "data-close": true }}>Keep it on</Button>
          </div>
        </Form>
      </Dialog>
    </SecurityPage>
  );
}

const DEVICE_ICON = { phone: "phone", tablet: "tablet", laptop: "laptop" } as const;

export function devicesPage(props: Base & { sessions: PublicSession[]; policy: string }) {
  const { sessions } = props;
  const others = sessions.filter((s) => !s.current).length;
  return (
    <SecurityPage {...props} title="Devices" intro={props.policy}>
      <Card
        title="Where you are signed in"
        id="devices"
        aside={
          others ? (
            <ActionButton
              size="sm"
              action="/api/me/sessions/revoke-others"
              done="Every other device is signed out."
              confirm={{
                title: "Sign out every other device?",
                body: "You stay signed in here. Anyone using the others has to sign in again.",
                button: "Sign out others",
              }}
            >
              Sign out others
            </ActionButton>
          ) : null
        }
      >
        <ul class="rows">
          {sessions.map((s) => (
            <Row
              icon={DEVICE_ICON[s.deviceKind as keyof typeof DEVICE_ICON] ?? "laptop"}
              title={
                <>
                  {s.deviceLabel} {s.current ? <Badge tone="ok">This device</Badge> : null}
                </>
              }
              text={
                <>
                  {s.location ? `${s.location}. ` : ""}
                  {s.current ? (
                    "Active now."
                  ) : (
                    <>
                      Last active <Time at={s.lastActiveAt} />.
                    </>
                  )}{" "}
                  Signed in {ukDate(s.createdAt)}.
                </>
              }
            >
              <Menu label={`Options for ${s.deviceLabel}`}>
                <MenuItem
                  icon="edit"
                  attrs={{
                    "data-rename": "/api/me/sessions/rename",
                    "data-id": s.id,
                    "data-value": s.named ? s.deviceLabel : "",
                    "data-title": "Name this device",
                  }}
                >
                  {s.named ? "Rename" : "Give it a name"}
                </MenuItem>
                {s.current ? (
                  <MenuItem icon="signout" href="/sign-out">
                    Sign out
                  </MenuItem>
                ) : (
                  <MenuItem
                    icon="signout"
                    danger
                    action="/api/me/sessions/revoke"
                    payload={{ id: s.id }}
                    done={`${s.deviceLabel} is signed out.`}
                  >
                    Sign out this device
                  </MenuItem>
                )}
              </Menu>
            </Row>
          ))}
        </ul>
      </Card>
      <Note tone="info">
        Do not recognise one? Sign it out, then{" "}
        <a href="/security/sign-in#password">change your password</a>.
      </Note>
    </SecurityPage>
  );
}

const SCOPES: Record<string, string> = {
  openid: "Know who you are",
  profile: "See your name and photo",
  email: "See your email address",
  offline_access: "Stay signed in until you remove it",
  permissions: "See what you are allowed to do",
  roles: "See your roles",
  org: "See your organisation",
};

export function connectedAppsPage(props: Base & { apps: ConnectedApp[] }) {
  return (
    <SecurityPage
      {...props}
      title="Connected apps"
      intro="Apps that use your LifeSmart sign-in, and what they can see."
    >
      <Card title="Apps with access" id="connected">
        {props.apps.length ? (
          <ul class="rows">
            {props.apps.map((app) => (
              <Row
                icon="apps"
                title={app.name}
                wrap
                text={
                  <>
                    {app.scopes.map((s) => SCOPES[s] ?? s).join(". ")}.{" "}
                    {app.grantedAt ? `Connected ${ukDate(app.grantedAt)}. ` : ""}
                    {app.lastUsedAt ? (
                      <>
                        Last used <Time at={app.lastUsedAt} />.
                      </>
                    ) : null}
                  </>
                }
              >
                <ActionButton
                  size="sm"
                  action="/api/me/connected-apps/revoke"
                  payload={{ clientId: app.clientId, name: app.name }}
                  done={`${app.name} no longer has access.`}
                  confirm={{
                    title: `Remove access for ${app.name}?`,
                    body: "It signs you out there. Anything you saved in the app stays, and you can connect it again by signing in.",
                    button: "Remove access",
                    danger: true,
                  }}
                >
                  Remove access
                </ActionButton>
              </Row>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon="apps"
            title="No connected apps"
            text="Apps appear here the first time you sign in to them with LifeSmart."
          >
            <Button href="/">See your apps</Button>
          </EmptyState>
        )}
      </Card>
    </SecurityPage>
  );
}

export function activityPage(
  props: Base & { events: SecurityEvent[]; next: string | null; first: boolean },
) {
  const days = new Map<string, SecurityEvent[]>();
  for (const event of props.events) {
    const day = ukDay(event.at);
    days.set(day, [...(days.get(day) ?? []), event]);
  }
  return (
    <SecurityPage
      {...props}
      title="Activity"
      intro="Sign-ins and security changes on your account."
    >
      <Note tone="info">
        Something here that was not you?{" "}
        <a href="/security/sign-in#password">Change your password</a> and{" "}
        <a href="/security/devices">sign out the devices</a> you do not know.
      </Note>
      <Card>
        {props.events.length ? (
          [...days].map(([day, events]) => (
            <>
              <h2 class="day">{day}</h2>
              <ul class="rows">
                {events.map((event) => (
                  <EventRow event={event} />
                ))}
              </ul>
            </>
          ))
        ) : (
          <EmptyState
            icon="shield"
            title="Nothing yet"
            text="Sign-ins and changes to your account will be listed here."
          />
        )}
      </Card>
      <div class="cluster">
        {props.first ? null : <Button href="/security/activity">Newest</Button>}
        {props.next ? <Button href={props.next}>Older</Button> : null}
      </div>
    </SecurityPage>
  );
}
