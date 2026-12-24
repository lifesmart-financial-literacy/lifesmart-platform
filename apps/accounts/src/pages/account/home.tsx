import type { SecurityEvent } from "../../account/events";
import type { HealthItem } from "../../account/security";
import { securityHealth, type SecurityState } from "../../account/security";
import type { LauncherApp } from "../../apps";
import type { Invite } from "../../access";
import { AccountPage, ORG_ROLE_LABELS } from "../../ui/layout";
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
import { ukDate } from "../../ui/format";

export function MfaBanner({ viewer }: { viewer: Viewer }) {
  const { mfa } = viewer;
  const what = viewer.isStaff ? "admin access" : "access to your tools";
  const who = viewer.isStaff ? "Your role" : "Your organisation";
  if (mfa.state === "blocked") {
    return (
      <Note tone="danger" role="alert">
        <strong>Your {what} is blocked.</strong> {who} requires two-step sign-in or a passkey and
        the 14 days to set it up have ended. <a href="/security/two-step">Set one up now</a> to get
        access back.
      </Note>
    );
  }
  if (mfa.state !== "grace") return null;
  const days = mfa.daysLeft ?? 0;
  return (
    <Note tone="warn" role="status">
      <strong>Two-step sign-in is required by {who.toLowerCase()}.</strong> Add a passkey or an
      authenticator app within {days} {days === 1 ? "day" : "days"}
      {mfa.deadline ? ` (by ${ukDate(mfa.deadline)})` : ""} or your {what} will be blocked.{" "}
      <a href="/security/two-step">Set it up</a>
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
          <Button size="sm" opens={`ask-${app.id}`} label={`Ask for access to ${app.name}`}>
            Ask for access
          </Button>
          <Dialog
            id={`ask-${app.id}`}
            title={`Ask for ${app.name}`}
            text={`This goes to ${app.ask ?? "an admin"}. We email you the answer.`}
          >
            <Form
              action={`/api/me/apps/${app.id}/request-access`}
              done={`We have asked ${app.ask ?? "an admin"} to give you ${app.name}.`}
            >
              <TextArea
                name="reason"
                id={`ask-${app.id}-reason`}
                label="What you need it for"
                optional
                maxlength={500}
              />
              <div class="form-actions">
                <Button variant="primary" type="submit">
                  Send request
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
        aria-label={`Pin ${app.name} to the top`}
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
  const where = [event.what, event.device, event.location].filter(Boolean).join(", ");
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
      title={`Join ${name}`}
      text={
        <>
          You have been invited
          {invite.orgRole
            ? ` as ${ORG_ROLE_LABELS[invite.orgRole]?.toLowerCase() ?? invite.orgRole}`
            : ""}
          . Ends {ukDate(invite.expiresAt)}.
        </>
      }
      wrap
    >
      <ActionButton
        size="sm"
        variant="primary"
        action="/api/me/invites/accept"
        payload={{ id: invite.id }}
        done={`You have joined ${name}.`}
      >
        Accept
      </ActionButton>
      <ActionButton
        size="sm"
        action="/api/me/invites/decline"
        payload={{ id: invite.id }}
        done="Invitation declined."
        confirm={{
          title: `Decline the invitation to ${name}?`,
          body: "They would need to invite you again if you change your mind.",
          button: "Decline",
        }}
      >
        Decline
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
        title="Finish setting up"
        text="Four short steps. You can skip any of them."
        wrap
      >
        <Button href="/setup" size="sm" variant="primary">
          Continue
        </Button>
        <ActionButton size="sm" action="/api/me/setup/finish" done="Setup skipped.">
          Skip
        </ActionButton>
      </Row>
    ) : null,
    security.emailChange ? (
      <Row
        icon="mail"
        title="Confirm your new email"
        text={`Open the link we sent to ${security.emailChange.newEmail}.`}
        href="/security/sign-in"
      />
    ) : null,
  ].filter(Boolean);
  return (
    <AccountPage
      site={site}
      viewer={viewer}
      title={first ? `Hello, ${first}` : "Hello"}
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
            <Card title="To do" id="todo">
              <ul class="rows">{todo}</ul>
            </Card>
          ) : null}
          <section aria-labelledby="apps-title" class="stack">
            <div class="cluster-between">
              <h2 id="apps-title">Your apps</h2>
              {apps.length > 6 ? (
                <input
                  class="input input-search"
                  type="search"
                  placeholder="Find an app"
                  aria-label="Find an app"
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
                title="No apps yet"
                text="When you are given access to a LifeSmart app, it appears here."
              >
                <Button href="/help">Get help</Button>
              </EmptyState>
            )}
            <p class="muted" data-empty-for="apps" hidden>
              No app has that name.
            </p>
          </section>
          {props.links.length ? (
            <Card title="Useful links" id="links">
              <ul class="rows">
                {props.links.map((link) => (
                  <Row icon="external" title={link.label} href={link.url} />
                ))}
              </ul>
            </Card>
          ) : null}
        </div>
        <div class="stack-lg">
          <Card title="Account safety" id="safety">
            <HealthList items={health} />
          </Card>
          <Card
            title="Recent activity"
            id="recent"
            aside={
              <a class="small" href="/security/activity">
                See all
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
              <p class="muted">Sign-ins and changes to your account will appear here.</p>
            )}
          </Card>
        </div>
      </div>
    </AccountPage>
  );
}
