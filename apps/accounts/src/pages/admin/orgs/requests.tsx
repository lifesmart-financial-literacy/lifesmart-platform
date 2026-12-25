import { type AccessRequest, type OrgRequest, requestText } from "../../../orgs/requests";
import { AccessRow } from "../../org";
import { type AdminBase, AdminPage } from "../frame";
import {
  Badge,
  Button,
  Card,
  Dialog,
  EmptyState,
  Field,
  Form,
  Row,
  TextArea,
  Time,
  type Tone,
} from "../../../ui/kit";
import { plural, ukDate } from "../../../ui/format";

export interface RequestsData {
  asks: OrgRequest[];
  access: AccessRequest[];
  ending: {
    organisationId: string;
    organisationName: string;
    toolName: string;
    status: string;
    endsAt: string;
    graceDays: number;
  }[];
}

const ASK_ANSWER: Record<string, { label: string; tone: Tone }> = {
  done: { label: "Yes", tone: "ok" },
  declined: { label: "No", tone: "neutral" },
};

function AskRow({ ask, may }: { ask: OrgRequest; may: boolean }) {
  const what = requestText(ask);
  const answer = (approve: boolean) => {
    const id = `${approve ? "yes" : "no"}-${ask.id}`;
    return (
      <Dialog
        id={id}
        title={approve ? `Give ${ask.organisationName} ${what}?` : `Say no to ${what}?`}
        text={
          approve
            ? "This changes the organisation straight away, and emails whoever asked."
            : "We email whoever asked."
        }
      >
        <Form action={`/api/admin/requests/org/${ask.id}`} payload={{ approve }} done="Answered.">
          {approve && ask.kind !== "seats" ? (
            <Field
              name="endsAt"
              id={`${id}-ends`}
              type="date"
              label="Ends"
              required={ask.kind === "renewal"}
              optional={ask.kind !== "renewal"}
            />
          ) : null}
          <TextArea name="reply" id={`${id}-reply`} label="Message" optional maxlength={500} />
          <div class="form-actions">
            <Button variant={approve ? "primary" : "danger"} type="submit">
              {approve ? "Approve" : "Say no"}
            </Button>
          </div>
        </Form>
      </Dialog>
    );
  };
  return (
    <Row
      wrap
      icon="building"
      title={`${ask.organisationName} asked for ${what}`}
      text={
        <>
          {ask.note ? `"${ask.note}", ` : ""}
          {ask.createdBy}, <Time at={ask.createdAt} />
        </>
      }
    >
      {ask.status !== "waiting" ? (
        <Badge tone={ASK_ANSWER[ask.status]!.tone}>{ASK_ANSWER[ask.status]!.label}</Badge>
      ) : may ? (
        <>
          <Button
            size="sm"
            variant="primary"
            opens={`yes-${ask.id}`}
            label={`Approve ${what} for ${ask.organisationName}`}
          >
            Approve
          </Button>
          <Button
            size="sm"
            opens={`no-${ask.id}`}
            label={`Say no to ${what} for ${ask.organisationName}`}
          >
            Say no
          </Button>
          {answer(true)}
          {answer(false)}
        </>
      ) : (
        <Badge tone="warn">Waiting</Badge>
      )}
    </Row>
  );
}

/** What organisations and people are asking for, and what runs out soon. */
export function requestsPage(p: AdminBase & RequestsData) {
  const mayTools = p.viewer.can("accounts.orgs.entitlements");
  const mayPeople = p.viewer.can("accounts.orgs.members");
  const waiting = p.asks.filter((a) => a.status === "waiting");
  const asking = p.access.filter((a) => a.status === "waiting");
  const answered = p.asks.filter((a) => a.status !== "waiting").slice(0, 20);
  return (
    <AdminPage
      {...p}
      title="Requests and renewals"
      intro="What organisations and their people are asking for, and what ends soon."
    >
      <Card title="From organisations">
        {waiting.length ? (
          <ul class="rows">
            {waiting.map((ask) => (
              <AskRow ask={ask} may={mayTools} />
            ))}
          </ul>
        ) : (
          <EmptyState icon="check" title="Nothing waiting" text="New requests are emailed too." />
        )}
      </Card>
      <Card title="From people" text="Organisations can answer their own. You can step in.">
        {asking.length ? (
          <ul class="rows">
            {asking.map((r) => (
              <AccessRow
                request={r}
                org
                action={mayPeople ? `/api/admin/requests/access/${r.id}` : null}
              />
            ))}
          </ul>
        ) : (
          <p class="muted">Nobody is waiting.</p>
        )}
      </Card>
      <Card title="Ending in the next 60 days">
        {p.ending.length ? (
          <ul class="rows">
            {p.ending.map((e) => {
              const over = Date.parse(e.endsAt) < Date.now();
              return (
                <Row
                  icon="clock"
                  tone={over ? "danger" : "warn"}
                  title={`${e.organisationName}: ${e.toolName}`}
                  text={`${over ? "Ended" : "Ends"} ${ukDate(e.endsAt)}${e.graceDays ? `, plus ${plural(e.graceDays, "day")}` : ""}`}
                  href={`/admin/orgs/${e.organisationId}?tab=tools`}
                >
                  {e.status === "trial" ? <Badge tone="info">Trial</Badge> : null}
                </Row>
              );
            })}
          </ul>
        ) : (
          <p class="muted">Nothing ends soon.</p>
        )}
      </Card>
      {answered.length ? (
        <Card title="Answered">
          <ul class="rows">
            {answered.map((ask) => (
              <AskRow ask={ask} may={false} />
            ))}
          </ul>
        </Card>
      ) : null}
    </AdminPage>
  );
}
