import { t } from "../../i18n";
import type { SecurityEvent } from "../../account/events";
import type { HealthItem } from "../../account/security";
import { securityHealth, type SecurityState } from "../../account/security";
import type { LauncherApp } from "../../apps";
import type { Invite } from "../../access";
import { deviceWords } from "../../sessions";
import { AccountPage, orgRole } from "../../ui/layout";
import type { Site } from "../../ui/document";
import { Icon } from "../../ui/icons";
import {
  ActionButton,
  Badge,
  Button,
  Card,
  EmptyState,
  Note,
  Row,
  Time,
  Dialog,
  Form,
  TextArea,
} from "../../ui/kit";
import type { Viewer } from "../../viewer";
import { plural, ukDate } from "../../ui/format";

export function MfaBanner({ viewer }: { viewer: Viewer }) {
  const { mfa } = viewer;
  const setUp = (words: string) => <a href="/security/two-step">{words}</a>;
  if (mfa.state === "blocked") {
    return (
      <Note tone="danger" role="alert">
        <strong>
          {viewer.isStaff
            ? t("Your admin access is blocked.")
            : t("Your access to your tools is blocked.")}
        </strong>{" "}
        {viewer.isStaff
          ? t(
              "Your role requires two-step sign-in or a passkey and the 14 days to set it up have ended.",
            )
          : t(
              "Your organisation requires two-step sign-in or a passkey and the 14 days to set it up have ended.",
            )}{" "}
        {t`${setUp(t("Set one up now"))} to get access back.`}
      </Note>
    );
  }
  if (mfa.state !== "grace") return null;
  const left = plural(mfa.daysLeft ?? 0, "day");
  const within = mfa.deadline ? t`${left} (by ${ukDate(mfa.deadline)})` : left;
  return (
    <Note tone="warn" role="status">
      <strong>
        {viewer.isStaff
          ? t("Two-step sign-in is required by your role.")
          : t("Two-step sign-in is required by your organisation.")}
      </strong>{" "}
      {viewer.isStaff
        ? t`Add a passkey or an authenticator app within ${within} or your admin access will be blocked.`
        : t`Add a passkey or an authenticator app within ${within} or your access to your tools will be blocked.`}{" "}
      {setUp(t("Set it up"))}
    </Note>
  );
}

export function AppTile({ app }: { app: LauncherApp }) {
  if (app.locked) {
    return (
      <li class="app-tile app-locked" data-app={app.id} data-name={app.name}>
        <span class="app-icon" aria-hidden="true">
          {app.icon}
        </span>
        <div class="app-body">
          <h3>{app.name}</h3>
          <p>{app.reason ?? app.description}</p>
          <Button size="sm" opens={`ask-${app.id}`} label={t`Ask for access to ${app.name}`}>
            {t("Ask for access")}
          </Button>
          <Dialog
            id={`ask-${app.id}`}
            title={t`Ask for ${app.name}`}
            text={t`This goes to ${app.ask ?? t("an admin")}. We email you the answer.`}
          >
            <Form
              action={`/api/me/apps/${app.id}/request-access`}
              done={t`We have asked ${app.ask ?? t("an admin")} to give you ${app.name}.`}
            >
              <TextArea
                name="reason"
                id={`ask-${app.id}-reason`}
                label={t("What you need it for")}
                optional
                maxlength={500}
              />
              <div class="form-actions">
                <Button variant="primary" type="submit">
                  {t("Send request")}
                </Button>
              </div>
            </Form>
          </Dialog>
        </div>
      </li>
    );
  }
  return (
    <li class="app-tile" data-app={app.id} data-name={app.name}>
      <span class="app-icon" aria-hidden="true">
        {app.icon}
      </span>
      <div class="app-body">
        <h3>
          <a href={`/go/${app.id}`}>{app.name}</a>
        </h3>
        <p>{app.description}</p>
        {app.statusKind === "trial" ? <Badge tone="info">{app.status}</Badge> : null}
      </div>
      <button
        class="btn btn-icon btn-quiet app-pin"
        type="button"
        data-pin={app.id}
        aria-pressed="false"
        aria-label={t`Pin ${app.name} to the top`}
      >
        <Icon name="star" />
      </button>
    </li>
  );
}

export function HealthList({ items }: { items: HealthItem[] }) {
  return (
    <ul class="rows">
      {items.map((item) => (
        <Row
          icon={item.ok ? "check" : "alert"}
          tone={item.ok ? "ok" : "warn"}
          title={item.title}
          text={item.text}
          href={item.href}
        />
      ))}
    </ul>
  );
}

export function EventRow({ event }: { event: SecurityEvent }) {
  const device = event.device && deviceWords(event.device);
  const where = [event.what, device, event.location].filter(Boolean).join(", ");
  return (
    <Row
      icon={event.icon}
      title={event.title}
      text={
        <>
          {where ? `${where}. ` : ""}
          <Time at={event.at} />
        </>
      }
    />
  );
}

export function PendingInvite({
  invite,
  organisation,
}: {
  invite: Invite;
  organisation: string | null;
}) {
  const name = organisation ?? "LifeSmart";
  return (
    <Row
      icon="building"
      title={t`Join ${name}`}
      text={
        invite.orgRole
          ? t`You have been invited as ${orgRole(invite.orgRole).toLowerCase()}. Ends ${ukDate(invite.expiresAt)}.`
          : t`You have been invited. Ends ${ukDate(invite.expiresAt)}.`
      }
      wrap
    >
      <ActionButton
        size="sm"
        variant="primary"
        action="/api/me/invites/accept"
        payload={{ id: invite.id }}
        done={t`You have joined ${name}.`}
      >
        {t("Accept")}
      </ActionButton>
      <ActionButton
        size="sm"
        action="/api/me/invites/decline"
        payload={{ id: invite.id }}
        done={t("Invitation declined.")}
        confirm={{
          title: t`Decline the invitation to ${name}?`,
          body: t("They would need to invite you again if you change your mind."),
          button: t("Decline"),
        }}
      >
        {t("Decline")}
      </ActionButton>
    </Row>
  );
}

export function homePage(props: {
  site: Site;
  viewer: Viewer;
  notice?: string;
  apps: LauncherApp[];
  security: SecurityState;
  events: SecurityEvent[];
  invite: { invite: Invite; organisation: string | null } | null;
  links: { label: string; url: string }[];
  setup: boolean;
}) {
  const { site, viewer, apps, security, events, invite } = props;
  const first = viewer.name.trim().split(/\s+/)[0];
  const health = securityHealth(viewer, security);
  const todo = [
    invite ? <PendingInvite {...invite} /> : null,
    props.setup ? (
      <Row
        icon="rocket"
        title={t("Finish setting up")}
        text={t("Four short steps. You can skip any of them.")}
        wrap
      >
        <Button href="/setup" size="sm" variant="primary">
          {t("Continue")}
        </Button>
        <ActionButton size="sm" action="/api/me/setup/finish" done={t("Setup skipped.")}>
          {t("Skip")}
        </ActionButton>
      </Row>
    ) : null,
    security.emailChange ? (
      <Row
        icon="mail"
        title={t("Confirm your new email")}
        text={t`Open the link we sent to ${security.emailChange.newEmail}.`}
        href="/security/sign-in"
      />
    ) : null,
  ].filter(Boolean);
  return (
    <AccountPage
      site={site}
      viewer={viewer}
      title={first ? t`Hello, ${first}` : t("Hello")}
      banner={
        <>
          {props.notice ? (
            <Note tone="ok" role="status">
              {props.notice}
            </Note>
          ) : null}
          <MfaBanner viewer={viewer} />
        </>
      }
    >
      <div class="home-grid">
        <div class="stack-lg">
          {todo.length ? (
            <Card title={t("To do")} id="todo">
              <ul class="rows">{todo}</ul>
            </Card>
          ) : null}
          <section aria-labelledby="apps-title" class="stack">
            <div class="cluster-between">
              <h2 id="apps-title">{t("Your apps")}</h2>
              {apps.length > 6 ? (
                <input
                  class="input input-search"
                  type="search"
                  placeholder={t("Find an app")}
                  aria-label={t("Find an app")}
                  data-filter-list="apps"
                />
              ) : null}
            </div>
            {apps.length ? (
              <ul class="apps" id="apps" data-pins>
                {apps.map((app) => (
                  <AppTile app={app} />
                ))}
              </ul>
            ) : (
              <EmptyState
                icon="apps"
                title={t("No apps yet")}
                text={t("When you are given access to a LifeSmart app, it appears here.")}
              >
                <Button href="/help">{t("Get help")}</Button>
              </EmptyState>
            )}
            <p class="muted" data-empty-for="apps" hidden>
              {t("No app has that name.")}
            </p>
          </section>
          {props.links.length ? (
            <Card title={t("Useful links")} id="links">
              <ul class="rows">
                {props.links.map((link) => (
                  <Row icon="external" title={link.label} href={link.url} />
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
        <div class="stack-lg">
          <Card title={t("Account safety")} id="safety">
            <HealthList items={health} />
          </Card>
          <Card
            title={t("Recent activity")}
            id="recent"
            aside={
              <a class="small" href="/security/activity">
                {t("See all")}
              </a>
            }
          >
            {events.length ? (
              <ul class="rows">
                {events.map((event) => (
                  <EventRow event={event} />
                ))}
              </ul>
            ) : (
              <p class="muted">{t("Sign-ins and changes to your account will appear here.")}</p>
            )}
          </Card>
        </div>
      </div>
    </AccountPage>
  );
}
