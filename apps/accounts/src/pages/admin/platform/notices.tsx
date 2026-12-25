import {
  ActionButton,
  Badge,
  Button,
  Card,
  Choices,
  Dialog,
  EmptyState,
  Field,
  Form,
  Row,
  Select,
  TextArea,
} from "../../../ui/kit";
import { type AdminBase, AdminPage } from "../frame";
import type { Maintenance, Notice } from "../../../platform";
import { type OrgOption, moment } from "./shared";

// ---- Notices and maintenance

export type NoticeRow = Notice & { organisation: string | null; createdBy: string | null };

const KINDS = { info: "Information", warning: "Warning", incident: "Incident" } as const;

const AUDIENCES = {
  everyone: "Everyone",
  "sign-in": "People signing in",
  "signed-in": "People who are signed in",
  staff: "Staff",
} as const;

export function noticesPage(
  p: AdminBase & { notices: NoticeRow[]; maintenance: Maintenance | null; orgs: OrgOption[] },
) {
  const now = Date.now();
  const state = (n: NoticeRow) =>
    n.endsAt && Date.parse(n.endsAt) <= now
      ? "past"
      : Date.parse(n.startsAt) > now
        ? "planned"
        : "live";
  const m = p.maintenance;
  const on = m && (!m.endsAt || Date.parse(m.endsAt) > now) ? m : null;
  return (
    <AdminPage
      {...p}
      title="Notices"
      intro="Tell people about problems and planned work, on every page."
      actions={
        <Button variant="primary" icon="plus" opens="new-notice">
          New notice
        </Button>
      }
    >
      <Card
        title="Maintenance mode"
        text="Only staff can sign in, and everyone sees why. People already signed in are not affected."
        aside={
          on ? (
            <Badge tone="danger">{Date.parse(on.startsAt) > now ? "Planned" : "On"}</Badge>
          ) : (
            <Badge>Off</Badge>
          )
        }
      >
        {on ? (
          <>
            <p>{on.message}</p>
            <p class="muted">
              From {moment(on.startsAt)}{" "}
              {on.endsAt ? `until ${moment(on.endsAt)}` : "until you end it"}
            </p>
            <ActionButton
              variant="primary"
              action="/api/admin/maintenance"
              payload={{ on: false }}
              done="Everyone can sign in again."
            >
              End maintenance
            </ActionButton>
          </>
        ) : (
          <Button opens="maintenance">Start or plan maintenance</Button>
        )}
      </Card>
      <Card title="Notices">
        {p.notices.length ? (
          <ul class="rows">
            {p.notices.map((n) => {
              const s = state(n);
              return (
                <Row
                  wrap
                  icon={n.kind === "info" ? "info" : "alert"}
                  title={n.message}
                  text={[
                    KINDS[n.kind],
                    n.organisation ?? AUDIENCES[n.audience],
                    `from ${moment(n.startsAt)}`,
                    n.endsAt ? `to ${moment(n.endsAt)}` : "no end",
                  ].join(", ")}
                >
                  <Badge tone={s === "live" ? "ok" : s === "planned" ? "info" : "neutral"}>
                    {s === "live" ? "Showing" : s === "planned" ? "Planned" : "Ended"}
                  </Badge>
                  {s === "past" ? null : (
                    <ActionButton
                      size="sm"
                      action={`/api/admin/notices/${n.id}/end`}
                      done="Notice taken down."
                      label={`Take down: ${n.message}`}
                    >
                      Take down
                    </ActionButton>
                  )}
                </Row>
              );
            })}
          </ul>
        ) : (
          <EmptyState icon="bell" title="No notices" text="Pages show nothing extra.">
            <Button opens="new-notice">New notice</Button>
          </EmptyState>
        )}
      </Card>
      <Dialog id="new-notice" title="New notice">
        <Form action="/api/admin/notices" done="Notice published.">
          <TextArea name="message" label="Message" required maxlength={300} />
          <Choices
            name="kind"
            legend="Kind"
            value="info"
            options={Object.entries(KINDS).map(([value, label]) => ({ value, label }))}
          />
          <Select
            name="audience"
            label="Who sees it"
            value="everyone"
            options={Object.entries(AUDIENCES).map(([value, label]) => ({ value, label }))}
          />
          <Select
            name="organisationId"
            label="Only one organisation"
            optional
            options={[
              { value: "", label: "All of them" },
              ...p.orgs.map((o) => ({ value: o.id, label: o.name })),
            ]}
          />
          <Field name="link" type="url" label="Link" optional placeholder="https://" />
          <When prefix="notice" />
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Publish notice
            </Button>
          </div>
        </Form>
      </Dialog>
      <Dialog
        id="maintenance"
        title="Maintenance mode"
        text="From this moment only staff can sign in."
      >
        <Form
          action="/api/admin/maintenance"
          done="Maintenance mode saved."
          confirm={{
            title: "Stop people signing in?",
            body: "Schools and businesses cannot sign in until this ends.",
            button: "Start maintenance",
            danger: true,
          }}
        >
          <TextArea
            name="message"
            id="maintenance-message"
            label="What people will read"
            required
            maxlength={300}
            value="LifeSmart is being updated. You can sign in again soon."
          />
          <When prefix="maintenance" />
          <div class="form-actions">
            <Button variant="danger-solid" type="submit">
              Start maintenance
            </Button>
          </div>
        </Form>
      </Dialog>
    </AdminPage>
  );
}

const When = ({ prefix }: { prefix: string }) => (
  <div class="grid-2">
    <Field
      name="startsAt"
      id={`${prefix}-starts`}
      type="datetime-local"
      label="Starts"
      optional
      hint="Empty means now."
    />
    <Field
      name="endsAt"
      id={`${prefix}-ends`}
      type="datetime-local"
      label="Ends"
      optional
      hint="Empty means until you end it."
    />
  </div>
);
