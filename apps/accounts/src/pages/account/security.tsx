import { SOCIAL_NAMES, type SocialProvider } from "../../sign-in-ways";
import { waysIn } from "../../account/security";
import { m, t } from "../../i18n";
import type { Child, PropsWithChildren } from "hono/jsx";
import type { SecurityEvent } from "../../account/events";
import type { SecurityState } from "../../account/security";
import { securityHealth, TRUST_DAYS } from "../../account/security";
import type { PasskeyInfo } from "../../account/passkeys";
import type { ConnectedApp } from "../../connected-apps";
import { PASSWORD_MIN } from "../../passwords";
import { deviceWords, type PublicSession } from "../../sessions";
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
  { href: "/security", label: m("Overview") },
  { href: "/security/sign-in", label: m("Sign-in methods") },
  { href: "/security/two-step", label: m("Two-step and passkeys") },
  { href: "/security/devices", label: m("Devices") },
  { href: "/security/apps", label: m("Connected apps") },
  { href: "/security/activity", label: m("Activity") },
];

function SecurityPage(
  props: PropsWithChildren<Base & { title: string; intro?: Child; banner?: Child }>,
) {
  const { site } = props;
  return (
    <AccountPage
      {...props}
      narrow
      crumbs={site.path === "/security" ? undefined : [{ href: "/security", label: t("Security") }]}
      banner={
        <>
          <MfaBanner viewer={props.viewer} />
          {props.banner}
        </>
      }
    >
      <Tabs
        label={t("Security")}
        items={SECTIONS.map((s) => ({ ...s, label: t(s.label), current: s.href === site.path }))}
      />
      {props.children}
    </AccountPage>
  );
}

function RecoveryBanner({ security }: { security: SecurityState }) {
  if (!security.recoveryOpen) return null;
  return (
    <Note tone="danger" role="alert">
      {t`${(<strong>{t("Someone is recovering this account.")}</strong>)} Two-step sign-in and passkeys can be removed from ${ukDate(security.recoveryOpen.readyAt)}. If that is not you, stop it now.`}{" "}
      <ActionButton size="sm" action="/api/me/recovery/stop" done={t("Recovery stopped.")}>
        {t("Stop recovery")}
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
      title={t("Security")}
      intro={t("How you sign in, and what has happened on your account.")}
      banner={<RecoveryBanner security={security} />}
    >
      <Card title={t("Account safety")} id="safety">
        <HealthList items={securityHealth(viewer, security)} />
      </Card>
      <Card title={t("Where you are signed in")} id="where">
        <ul class="rows">
          <Row
            icon="laptop"
            title={plural(props.devices, "device")}
            text={t("Check them, name them, or sign them out.")}
            href="/security/devices"
          />
        </ul>
      </Card>
      <Card title={t("Recent activity")} id="recent">
        {events.length ? (
          <ul class="rows">
            {events.map((event) => (
              <EventRow event={event} />
            ))}
          </ul>
        ) : (
          <p class="muted">{t("Sign-ins and changes to your account will appear here.")}</p>
        )}
        <Button href="/security/activity">{t("See all activity")}</Button>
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
    label={t("New password")}
    type="password"
    autocomplete="new-password"
    required
    maxlength={128}
    hint={t`${PASSWORD_MIN} or more characters. Three or four unrelated words work well.`}
    attrs={{ "data-meter": "", "data-min": PASSWORD_MIN }}
  />
);

function SocialRow({ id, on, last }: { id: SocialProvider; on: boolean; last: boolean }) {
  const name = SOCIAL_NAMES[id];
  return (
    <Row icon="link" title={name} text={t`Sign in with a ${name} account.`} wrap>
      <State on={on} yes={t("Connected")} no={t("Not connected")} />
      {on ? (
        <ActionButton
          size="sm"
          action="/api/auth/unlink-account"
          payload={{ providerId: id }}
          done={t`${name} disconnected.`}
          disabled={last}
          confirm={{
            title: t`Disconnect ${name}?`,
            body: t(
              "You will no longer be able to sign in with it. Your other ways to sign in keep working.",
            ),
            button: t("Disconnect"),
            danger: true,
          }}
        >
          {t("Disconnect")}
        </ActionButton>
      ) : (
        <Button size="sm" attrs={{ "data-link-social": id }}>
          {t("Connect")}
        </Button>
      )}
    </Row>
  );
}

export function signInMethodsPage(props: Base & { security: SecurityState }) {
  const { viewer, security: s } = props;
  const strong = s.passkeys.length > 0 || s.totp;
  const ways = waysIn(s);
  return (
    <SecurityPage
      {...props}
      title={t("Sign-in methods")}
      intro={t("Every way you can get into your account.")}
      banner={<RecoveryBanner security={s} />}
    >
      {ways < 2 && !strong ? (
        <Note tone="warn">{t`You have one way to sign in, and it can be stolen or lost. ${(<a href="/security/two-step">{t("Add a passkey")}</a>)} to be safer.`}</Note>
      ) : null}
      <Card title={t("How you sign in")} id="methods">
        <ul class="rows">
          <Row
            icon="fingerprint"
            title={t("Passkeys")}
            text={t("Your face, fingerprint or screen lock. The safest and quickest way.")}
            wrap
          >
            <State on={s.passkeys.length > 0} yes={t`${s.passkeys.length} set up`} no={t("None")} />
            <Button size="sm" href="/security/two-step">
              {s.passkeys.length ? t("Manage") : t("Add")}
            </Button>
          </Row>
          <Row
            icon="key"
            title={<span id="password">{t("Password")}</span>}
            text={
              s.password
                ? t("Used with your email address.")
                : t("Optional. You can sign in without one.")
            }
            wrap
          >
            <State on={s.password} yes={t("On")} no={t("Not set")} />
            <Button size="sm" opens="password-dialog">
              {s.password ? t("Change password") : t("Add password")}
            </Button>
          </Row>
          {(["google", "microsoft"] as const).map((id) =>
            s[`${id}Available`] || s[id] ? <SocialRow id={id} on={s[id]} last={ways < 2} /> : null,
          )}
          <Row
            icon="shield"
            title={t("Authenticator app")}
            text={t("Asked for after your password, as a second step.")}
            wrap
          >
            <State on={s.totp} yes={t("On")} no={t("Off")} />
            <Button size="sm" href="/security/two-step">
              {s.totp ? t("Manage") : t("Turn on")}
            </Button>
          </Row>
        </ul>
        {(s.google || s.microsoft) && ways < 2 ? (
          <p class="hint">
            {t`Add a password or passkey before you disconnect ${SOCIAL_NAMES[s.google ? "google" : "microsoft"]}.`}
          </p>
        ) : null}
      </Card>

      <Card
        title={t("Email address")}
        text={t("Where we send sign-in links and security alerts.")}
        id="email"
      >
        <ul class="rows">
          <Row icon="mail" title={viewer.email} wrap>
            <Badge tone={viewer.emailVerified ? "ok" : "warn"}>
              {viewer.emailVerified ? t("Confirmed") : t("Not confirmed")}
            </Badge>
            {!viewer.emailVerified && s.mail ? (
              <ActionButton
                size="sm"
                action="/api/auth/send-verification-email"
                payload={{ email: viewer.email, callbackURL: "/?verified=1" }}
                done={t("Sent. Open the link in the email to confirm.")}
              >
                {t("Send link")}
              </ActionButton>
            ) : null}
            {s.mail && !s.emailChange ? (
              <Button size="sm" opens="email-dialog">
                {t("Change email")}
              </Button>
            ) : null}
          </Row>
          {s.emailChange ? (
            <Row
              icon="clock"
              tone="warn"
              title={s.emailChange.newEmail}
              text={t`Waiting to be confirmed. Ends ${ukDate(s.emailChange.expiresAt)}.`}
              wrap
            >
              <ActionButton
                size="sm"
                action="/api/me/email/cancel"
                done={t("Email change cancelled.")}
              >
                {t("Cancel change")}
              </ActionButton>
            </Row>
          ) : null}
        </ul>
      </Card>

      {s.mail ? (
        <Card
          title={t("Recovery email")}
          text={t("A second address that can help you back in if you lose your phone or passkey.")}
          id="recovery"
        >
          <ul class="rows">
            <Row
              icon="help"
              title={s.recovery?.email ?? t("Not set")}
              text={s.recovery ? null : t("Use a personal address you will keep.")}
              wrap
            >
              {s.recovery ? (
                <Badge tone={s.recovery.verified ? "ok" : "warn"}>
                  {s.recovery.verified ? t("Confirmed") : t("Not confirmed")}
                </Badge>
              ) : null}
              {s.recovery && !s.recovery.verified ? (
                <Button size="sm" variant="primary" opens="recovery-code">
                  {t("Enter code")}
                </Button>
              ) : null}
              <Button size="sm" opens="recovery-dialog">
                {s.recovery ? t("Change") : t("Add recovery email")}
              </Button>
              {s.recovery ? (
                <ActionButton
                  size="sm"
                  action="/api/me/recovery-email/remove"
                  done={t("Recovery email removed.")}
                >
                  {t("Remove")}
                </ActionButton>
              ) : null}
            </Row>
          </ul>
        </Card>
      ) : null}

      <Dialog
        id="password-dialog"
        title={s.password ? t("Change password") : t("Add a password")}
        text={
          s.password
            ? t("Your other devices will be signed out.")
            : t("You can then sign in without Google.")
        }
      >
        <Form
          action={s.password ? "/api/auth/change-password" : "/api/me/password"}
          payload={s.password ? { revokeOtherSessions: true } : undefined}
          done={
            s.password ? t("Password changed. Other devices are signed out.") : t("Password added.")
          }
        >
          {s.password ? (
            <Field
              name="currentPassword"
              label={t("Current password")}
              type="password"
              autocomplete="current-password"
              required
              maxlength={128}
            />
          ) : null}
          <NewPasswordField />
          <div class="form-actions">
            <Button type="submit" variant="primary">
              {t("Save password")}
            </Button>
            <Button attrs={{ "data-close": true }}>{t("Cancel")}</Button>
          </div>
        </Form>
      </Dialog>
      <Dialog
        id="email-dialog"
        title={t("Change email")}
        text={t(
          "We send a link to the new address. Nothing changes until you open it, and we tell your old address straight away.",
        )}
      >
        <Form action="/api/me/email" done={t("Check your new inbox for the link.")}>
          <Field
            name="newEmail"
            label={t("New email")}
            type="email"
            autocomplete="email"
            required
          />
          <div class="form-actions">
            <Button type="submit" variant="primary">
              {t("Send link")}
            </Button>
            <Button attrs={{ "data-close": true }}>{t("Cancel")}</Button>
          </div>
        </Form>
      </Dialog>
      <Dialog
        id="recovery-dialog"
        title={t("Recovery email")}
        text={t("We send a code to check it is yours.")}
      >
        <Form
          action="/api/me/recovery-email"
          done={t("We have sent a code to that address.")}
          attrs={{ "data-then-open": "recovery-code" }}
        >
          <Field
            name="recoveryEmail"
            label={t("Recovery email")}
            type="email"
            autocomplete="off"
            required
          />
          <div class="form-actions">
            <Button type="submit" variant="primary">
              {t("Send code")}
            </Button>
            <Button attrs={{ "data-close": true }}>{t("Cancel")}</Button>
          </div>
        </Form>
      </Dialog>
      <Dialog
        id="recovery-code"
        title={t("Enter the code")}
        text={t("It is in the email we just sent.")}
      >
        <Form action="/api/me/recovery-email/verify" done={t("Recovery email confirmed.")}>
          <Field
            name="code"
            label={t("6 digit code")}
            inputmode="numeric"
            autocomplete="one-time-code"
            required
            maxlength={6}
          />
          <div class="form-actions">
            <Button type="submit" variant="primary">
              {t("Confirm")}
            </Button>
            <Button attrs={{ "data-close": true }}>{t("Cancel")}</Button>
          </div>
        </Form>
      </Dialog>
    </SecurityPage>
  );
}

function PasskeyRow({ passkey, last }: { passkey: PasskeyInfo; last: boolean }) {
  const facts = [
    passkey.provider && passkey.provider !== passkey.name ? passkey.provider : null,
    passkey.synced ? t("On all your devices") : t("On one device"),
    passkey.createdAt ? t`Added ${ukDate(passkey.createdAt)}` : null,
  ].filter(Boolean);
  return (
    <Row
      icon="fingerprint"
      title={passkey.name}
      text={
        <>
          {facts.join(". ")}.{" "}
          {passkey.lastUsedAt ? (
            <>{t`Last used ${(<Time inline at={passkey.lastUsedAt} />)}.`}</>
          ) : (
            t("Not used yet.")
          )}
        </>
      }
    >
      <Menu label={t`Options for ${passkey.name}`}>
        <MenuItem
          icon="edit"
          attrs={{
            "data-rename": "/api/me/passkeys/rename",
            "data-id": passkey.id,
            "data-value": passkey.name,
            "data-title": t("Rename passkey"),
          }}
        >
          {t("Rename")}
        </MenuItem>
        <MenuItem
          icon="trash"
          danger
          action="/api/auth/passkey/delete-passkey"
          payload={{ id: passkey.id }}
          done={t("Passkey removed.")}
          confirm={{
            title: t`Remove ${passkey.name}?`,
            body: last
              ? t(
                  "This is your only passkey. You will need another way to sign in. Delete it from your device or password manager too.",
                )
              : t(
                  "You will not be able to sign in with it again. Delete it from your device or password manager too.",
                ),
            button: t("Remove passkey"),
            danger: true,
          }}
        >
          {t("Remove")}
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
        label={t("Your password")}
        type="password"
        autocomplete="current-password"
        required
        maxlength={128}
      />
    ) : null;
  return (
    <SecurityPage
      {...props}
      title={t("Two-step and passkeys")}
      intro={t("Stop someone who has your password from getting in.")}
      banner={<RecoveryBanner security={s} />}
    >
      <Card
        title={t("Passkeys")}
        text={t(
          "Sign in with your face, a fingerprint or your screen lock. Nothing to type, nothing to steal.",
        )}
        aside={
          <Badge tone={s.passkeys.length ? "ok" : "neutral"}>
            {s.passkeys.length ? t("On") : t("Off")}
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
            {t("Add a passkey")}
          </Button>
        </div>
        <Note tone="info">
          <span data-without-passkeys hidden>
            {t("This browser cannot make passkeys. Try your phone, or use an authenticator app.")}
          </span>
          <span data-needs-passkeys>
            {t("Add one on each kind of device you use, so losing one never locks you out.")}
          </span>
        </Note>
      </Card>

      <Card
        title={t("Authenticator app")}
        text={t(
          "An app such as Google Authenticator or 1Password makes a 6 digit code to type after your password.",
        )}
        aside={<Badge tone={s.totp ? "ok" : "neutral"}>{s.totp ? t("On") : t("Off")}</Badge>}
        id="totp"
      >
        {s.totp ? (
          <ul class="rows">
            <Row
              icon="shield"
              title={t("Backup codes")}
              text={
                s.backupCodesLeft === null
                  ? t("One-time codes for when you do not have your phone.")
                  : t`${plural(s.backupCodesLeft, "code")} left. Each works once if you do not have your phone.`
              }
              wrap
            >
              {s.backupCodesLeft !== null && s.backupCodesLeft < 4 ? (
                <Badge tone="warn">{t("Running low")}</Badge>
              ) : null}
              <Button size="sm" opens="codes-dialog">
                {t("Make new codes")}
              </Button>
            </Row>
            <Row
              icon="trash"
              title={t("Turn off")}
              text={t("Your password alone would be enough.")}
              wrap
            >
              <Button size="sm" variant="danger" opens="totp-off-dialog">
                {t("Turn off")}
              </Button>
            </Row>
          </ul>
        ) : (
          <Button variant={s.passkeys.length ? "default" : "primary"} opens="totp-dialog">
            {t("Set up authenticator app")}
          </Button>
        )}
      </Card>

      {s.totp ? (
        <Card
          title={t("Trusted browsers")}
          text={
            s.trustAllowed
              ? t`Tick "Do not ask again on this device" when you sign in to skip the code there for ${TRUST_DAYS} days.`
              : t("Your role asks for a code at every sign-in, so browsers cannot be trusted.")
          }
          id="trusted"
        >
          {s.trusted.length ? (
            <ul class="rows">
              <Row
                icon="laptop"
                title={plural(s.trusted.length, "trusted browser")}
                text={t`The last one ends ${ukDate(
                  s.trusted
                    .map((t) => t.expiresAt)
                    .sort()
                    .at(-1)!,
                )}.`}
              >
                <ActionButton
                  size="sm"
                  action="/api/me/trusted-devices/forget"
                  done={t("Every browser will be asked for a code again.")}
                >
                  {t("Forget all")}
                </ActionButton>
              </Row>
            </ul>
          ) : (
            <p class="muted">{t("No trusted browsers.")}</p>
          )}
        </Card>
      ) : null}

      <Dialog
        id="totp-dialog"
        title={t("Set up your authenticator app")}
        text={s.password ? t("First, confirm it is you.") : t("You will need your phone.")}
      >
        <Form action="/api/auth/two-factor/enable" attrs={{ "data-totp-start": true }}>
          {password("password-1")}
          <div class="form-actions">
            <Button type="submit" variant="primary">
              {t("Continue")}
            </Button>
            <Button attrs={{ "data-close": true }}>{t("Cancel")}</Button>
          </div>
        </Form>
      </Dialog>
      <Dialog
        id="codes-dialog"
        title={t("Make new backup codes")}
        text={t("Your old codes stop working straight away.")}
      >
        <Form
          action="/api/auth/two-factor/generate-backup-codes"
          attrs={{ "data-backup-codes": true }}
        >
          {password("password-2")}
          <div class="form-actions">
            <Button type="submit" variant="primary">
              {t("Make codes")}
            </Button>
            <Button attrs={{ "data-close": true }}>{t("Cancel")}</Button>
          </div>
        </Form>
      </Dialog>
      <Dialog
        id="totp-off-dialog"
        title={t("Turn off the authenticator app?")}
        text={t(
          "Anyone with your password could sign in. Your backup codes will stop working too.",
        )}
      >
        <Form action="/api/auth/two-factor/disable" done={t("Authenticator app removed.")}>
          {password("password-3")}
          <div class="form-actions">
            <Button type="submit" variant="danger">
              {t("Turn off")}
            </Button>
            <Button attrs={{ "data-close": true }}>{t("Keep it on")}</Button>
          </div>
        </Form>
      </Dialog>
    </SecurityPage>
  );
}

const DEVICE_ICON = { phone: "phone", tablet: "tablet", laptop: "laptop" } as const;

/** A name someone gave their device is theirs, so it is never translated. */
const nameOf = (s: PublicSession) => (s.named ? s.deviceLabel : deviceWords(s.deviceLabel));

export function devicesPage(props: Base & { sessions: PublicSession[]; policy: string }) {
  const { sessions } = props;
  const others = sessions.filter((s) => !s.current).length;
  return (
    <SecurityPage {...props} title={t("Devices")} intro={props.policy}>
      <Card
        title={t("Where you are signed in")}
        id="devices"
        aside={
          others ? (
            <ActionButton
              size="sm"
              action="/api/me/sessions/revoke-others"
              done={t("Every other device is signed out.")}
              confirm={{
                title: t("Sign out every other device?"),
                body: t("You stay signed in here. Anyone using the others has to sign in again."),
                button: t("Sign out others"),
              }}
            >
              {t("Sign out others")}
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
                  {nameOf(s)} {s.current ? <Badge tone="ok">{t("This device")}</Badge> : null}
                </>
              }
              text={
                <>
                  {s.location ? `${s.location}. ` : ""}
                  {s.current ? (
                    t("Active now.")
                  ) : (
                    <>{t`Last active ${(<Time inline at={s.lastActiveAt} />)}.`}</>
                  )}{" "}
                  {t`Signed in ${ukDate(s.createdAt)}.`}
                </>
              }
            >
              <Menu label={t`Options for ${nameOf(s)}`}>
                <MenuItem
                  icon="edit"
                  attrs={{
                    "data-rename": "/api/me/sessions/rename",
                    "data-id": s.id,
                    "data-value": s.named ? s.deviceLabel : "",
                    "data-title": t("Name this device"),
                  }}
                >
                  {s.named ? t("Rename") : t("Give it a name")}
                </MenuItem>
                {s.current ? (
                  <MenuItem icon="signout" href="/sign-out">
                    {t("Sign out")}
                  </MenuItem>
                ) : (
                  <MenuItem
                    icon="signout"
                    danger
                    action="/api/me/sessions/revoke"
                    payload={{ id: s.id }}
                    done={t`${nameOf(s)} is signed out.`}
                  >
                    {t("Sign out this device")}
                  </MenuItem>
                )}
              </Menu>
            </Row>
          ))}
        </ul>
      </Card>
      <Note tone="info">{t`Do not recognise one? Sign it out, then ${(<a href="/security/sign-in#password">{t("change your password")}</a>)}.`}</Note>
    </SecurityPage>
  );
}

const SCOPES: Record<string, string> = {
  openid: m("Know who you are"),
  profile: m("See your name and photo"),
  email: m("See your email address"),
  offline_access: m("Stay signed in until you remove it"),
  permissions: m("See what you are allowed to do"),
  roles: m("See your roles"),
  org: m("See your organisation"),
};

export function connectedAppsPage(props: Base & { apps: ConnectedApp[] }) {
  return (
    <SecurityPage
      {...props}
      title={t("Connected apps")}
      intro={t("Apps that use your LifeSmart sign-in, and what they can see.")}
    >
      <Card title={t("Apps with access")} id="connected">
        {props.apps.length ? (
          <ul class="rows">
            {props.apps.map((app) => (
              <Row
                icon="apps"
                title={app.name}
                wrap
                text={
                  <>
                    {app.scopes.map((s) => (SCOPES[s] ? t(SCOPES[s]) : s)).join(". ")}.{" "}
                    {app.grantedAt ? t`Connected ${ukDate(app.grantedAt)}. ` : ""}
                    {app.lastUsedAt ? (
                      <>{t`Last used ${(<Time inline at={app.lastUsedAt} />)}.`}</>
                    ) : null}
                  </>
                }
              >
                <ActionButton
                  size="sm"
                  action="/api/me/connected-apps/revoke"
                  payload={{ clientId: app.clientId, name: app.name }}
                  done={t`${app.name} no longer has access.`}
                  confirm={{
                    title: t`Remove access for ${app.name}?`,
                    body: t(
                      "It signs you out there. Anything you saved in the app stays, and you can connect it again by signing in.",
                    ),
                    button: t("Remove access"),
                    danger: true,
                  }}
                >
                  {t("Remove access")}
                </ActionButton>
              </Row>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon="apps"
            title={t("No connected apps")}
            text={t("Apps appear here the first time you sign in to them with LifeSmart.")}
          >
            <Button href="/">{t("See your apps")}</Button>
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
      title={t("Activity")}
      intro={t("Sign-ins and security changes on your account.")}
    >
      <Note tone="info">{t`Something here that was not you? ${(<a href="/security/sign-in#password">{t("Change your password")}</a>)} and ${(<a href="/security/devices">{t("sign out the devices")}</a>)} you do not know.`}</Note>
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
            title={t("Nothing yet")}
            text={t("Sign-ins and changes to your account will be listed here.")}
          />
        )}
      </Card>
      <div class="cluster">
        {props.first ? null : <Button href="/security/activity">{t("Newest")}</Button>}
        {props.next ? <Button href={props.next}>{t("Older")}</Button> : null}
      </div>
    </SecurityPage>
  );
}
