import type { DataRequests } from "../../governance/deletion";
import { actionLabel } from "../../labels";
import type { AuditSafety } from "../../governance/audit-chain";
import type { PolicyVersion } from "../../governance/policies";
import { POLICIES } from "../../governance/policies";
import type { EmergencyAccount, Review } from "../../governance/reviews";
import { ukDate } from "../../ui/format";
import {
  ActionButton,
  Badge,
  Button,
  Card,
  Checkbox,
  Dialog,
  EmptyState,
  Field,
  Form,
  Note,
  Row,
  Select,
  TextArea,
  Time,
} from "../../ui/kit";
import type { AdminBase } from "./frame";
import { AdminPage, ExportButton, LevelBadge } from "./frame";

export function policiesPage(
  p: AdminBase & { policies: (PolicyVersion & { accepted: number })[] },
) {
  const newest = new Set<string>();
  const kinds = Object.entries(POLICIES).map(([value, label]) => ({ value, label }));
  return (
    <AdminPage
      {...p}
      title="Policies"
      intro="What people and organisations agree to, and who has agreed to which version."
      actions={
        <>
          {p.viewer.can("accounts.audit.export") ? (
            <ExportButton action="/api/admin/policies/export">Export</ExportButton>
          ) : null}
          <Button variant="primary" icon="plus" opens="new-policy">
            New version
          </Button>
        </>
      }
    >
      <Card title="Versions">
        <ul class="rows">
          {p.policies.map((v) => {
            const current = !newest.has(v.policy);
            newest.add(v.policy);
            return (
              <Row
                wrap
                icon="privacy"
                title={
                  <a href={v.url} target="_blank" rel="noopener">
                    {POLICIES[v.policy]}, version {v.version}
                  </a>
                }
                text={[
                  `From ${ukDate(v.publishedAt)}`,
                  `${v.accepted} agreed`,
                  v.askAgain ? "asked everyone again" : null,
                  v.summary,
                ]
                  .filter(Boolean)
                  .join(", ")}
              >
                <Badge tone={current ? "ok" : "neutral"}>{current ? "Current" : "Replaced"}</Badge>
              </Row>
            );
          })}
        </ul>
        {p.policies.some((v) => v.policy === "dpa") ? null : (
          <Note>
            No data processing agreement yet. Once you add one, organisation owners are asked to
            agree to it.
          </Note>
        )}
      </Card>
      <Dialog
        id="new-policy"
        title="New version"
        text="Put the new wording on the website first. This records that it changed."
      >
        <Form action="/api/admin/policies" done="Version added.">
          <Select name="policy" label="Policy" options={kinds} required />
          <Field name="version" label="Version" required maxlength={40} placeholder="2" />
          <Field
            name="url"
            type="url"
            label="Web address"
            optional
            hint="Leave empty to use the usual privacy or terms page."
          />
          <TextArea name="summary" label="What changed" optional maxlength={500} />
          <Checkbox
            name="askAgain"
            label="Ask everyone to agree again"
            hint="They see it the next time they open their account. Use it when the change matters to them."
          />
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Add version
            </Button>
          </div>
        </Form>
      </Dialog>
    </AdminPage>
  );
}

export function reviewsPage(
  p: AdminBase & {
    reviews: Review[];
    emergency: EmergencyAccount[];
    owners: { id: string; name: string; email: string }[];
  },
) {
  const [latest] = p.reviews;
  const open = latest && !latest.closedAt ? latest : null;
  const past = p.reviews.filter((r) => r.closedAt);
  const left = open?.items.filter((i) => !i.decision) ?? [];
  const late = open && Date.parse(open.dueAt) < Date.now();
  return (
    <AdminPage
      {...p}
      title="Access reviews"
      intro="Every three months, check who has owner or admin access and that they still need it."
      actions={
        open ? null : (
          <ActionButton variant="primary" action="/api/admin/reviews" done="Review started.">
            Start a review
          </ActionButton>
        )
      }
    >
      {open ? (
        <Card
          title={`Review from ${ukDate(open.openedAt)}`}
          text={`${left.length} still to check, by ${ukDate(open.dueAt)}. Changing someone's access answers it for you.`}
          aside={<Badge tone={late ? "danger" : "warn"}>{late ? "Late" : "Open"}</Badge>}
        >
          <ul class="rows">
            {open.items.map((i) => (
              <Row
                wrap
                title={i.name || i.email}
                text={
                  <>
                    {i.email}. Last here <Time inline at={i.lastSeenAt} />
                    {i.decidedBy ? `. Kept by ${i.decidedBy}` : null}
                  </>
                }
              >
                <LevelBadge level={i.level} />
                {i.decision ? (
                  <Badge tone="ok">{i.decision === "keep" ? "Kept" : "Changed"}</Badge>
                ) : (
                  <>
                    <ActionButton
                      size="sm"
                      action={`/api/admin/reviews/${open.id}/keep`}
                      payload={{ userId: i.userId }}
                      done={`${i.name || i.email} keeps their access.`}
                      label={`Still needed: ${i.name || i.email}`}
                      disabled={i.userId === p.viewer.id && p.owners.length > 1}
                    >
                      Still needed
                    </ActionButton>
                    <Button
                      size="sm"
                      href={`/admin/users/${i.userId}?tab=access`}
                      label={`Change access for ${i.name || i.email}`}
                    >
                      Change
                    </Button>
                  </>
                )}
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      <Card
        title="Emergency accounts"
        text="Owner accounts nobody uses day to day, for when no one else can get in. Every owner is emailed when one signs in."
        aside={
          p.owners.length ? (
            <Button size="sm" icon="plus" opens="emergency">
              Add
            </Button>
          ) : null
        }
      >
        {p.emergency.length ? (
          <ul class="rows">
            {p.emergency.map((e) => (
              <Row
                wrap
                icon="key"
                title={e.email}
                text={
                  <>
                    Kept: {e.keptAt}. Last used <Time inline at={e.lastUsedAt} />
                  </>
                }
              >
                {!e.passkeys ? (
                  <Badge tone="danger">No security key</Badge>
                ) : e.untested ? (
                  <Badge tone="warn">Try signing in</Badge>
                ) : (
                  <Badge tone="ok">Ready</Badge>
                )}
                <ActionButton
                  size="sm"
                  action="/api/admin/emergency/remove"
                  payload={{ userId: e.userId }}
                  done="No longer an emergency account."
                  label={`Remove ${e.email}`}
                >
                  Remove
                </ActionButton>
              </Row>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon="key"
            title="None set up"
            text="Keep two, with their security keys in different places."
          />
        )}
      </Card>
      {past.length ? (
        <Card title="Past reviews">
          <ul class="rows">
            {past.map((r) => (
              <Row
                title={ukDate(r.openedAt)}
                text={`${r.items.length} checked, ${r.items.filter((i) => i.decision === "changed").length} changed, finished ${ukDate(r.closedAt!)}`}
              >
                <ExportButton size="sm" action={`/api/admin/reviews/${r.id}/export`}>
                  Export
                </ExportButton>
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
      <Dialog
        id="emergency"
        title="Add an emergency account"
        text="It must be an owner with a security key. See the emergency access runbook."
      >
        <Form action="/api/admin/emergency" done="Emergency account added.">
          <Select
            name="userId"
            label="Account"
            required
            options={p.owners.map((o) => ({ value: o.id, label: o.email }))}
          />
          <Field
            name="keptAt"
            label="Where the key and password are kept"
            required
            maxlength={200}
            placeholder="Sealed envelope, office safe"
          />
          <div class="form-actions">
            <Button variant="primary" type="submit">
              Add account
            </Button>
          </div>
        </Form>
      </Dialog>
    </AdminPage>
  );
}

const PROBLEMS = {
  missing: "Rows are missing",
  changed: "A row was changed",
  rebuilt: "The log was rebuilt",
};
const COPY_LABELS: Record<string, string> = {
  stream: "Security monitoring",
  archive: "Archive storage",
};

/** On the System page: can the audit log still be trusted, and is it being copied out? */
export function AuditSafetyCard({ safety }: { safety: AuditSafety }) {
  const { chain, copies } = safety;
  return (
    <Card title="Audit log">
      <ul class="rows">
        <Row
          icon={chain.ok ? "check" : "alert"}
          tone={chain.ok ? "ok" : "danger"}
          title={chain.ok ? "Nothing has been changed or removed" : PROBLEMS[chain.problem!]}
          text={
            <>
              {chain.ok
                ? `${chain.rows} rows checked just now`
                : `Starting at row ${chain.brokenAt}. See the audit log runbook`}
              .{" "}
              {safety.checkedAt ? (
                <>
                  Last signed <Time inline at={safety.checkedAt} />
                </>
              ) : (
                "Not signed yet"
              )}
            </>
          }
        >
          <Badge tone={chain.ok ? "ok" : "danger"}>{chain.ok ? "Intact" : "Broken"}</Badge>
        </Row>
        {copies.map((copy) => (
          <Row
            icon="upload"
            title={COPY_LABELS[copy.name] ?? copy.name}
            text={
              <>
                {copy.behind ? `${copy.behind} rows to send. ` : ""}Last sent{" "}
                <Time inline at={copy.lastOkAt} />
                {copy.lastError ? `. ${copy.lastError}` : null}
              </>
            }
          >
            <Badge tone={copy.lastError ? "danger" : "ok"}>
              {copy.lastError ? "Failing" : "Working"}
            </Badge>
          </Row>
        ))}
      </ul>
      {copies.length ? null : (
        <p class="hint">
          Not copied anywhere else yet. Set AUDIT_STREAM_URL or AUDIT_ARCHIVE to keep a second copy.
        </p>
      )}
    </Card>
  );
}

export function dataRequestsPage(p: AdminBase & { requests: DataRequests }) {
  const { waiting, done } = p.requests;
  return (
    <AdminPage
      {...p}
      title="Data requests"
      intro="People who asked for their account to be deleted, and what was done about people's data."
    >
      <Card
        title="Waiting to be deleted"
        text="Each account goes by itself on its date. Its owner can keep it until then."
      >
        {waiting.length ? (
          <ul class="rows">
            {waiting.map((r) => (
              <Row
                wrap
                icon="user"
                title={<a href={`/admin/users/${r.id}`}>{r.name || r.email}</a>}
                text={
                  r.held
                    ? `Not deleted yet: ${r.held}`
                    : `${r.email}. Asked on ${ukDate(r.askedAt)}, goes on ${ukDate(r.deleteAfter)}`
                }
              >
                {r.held ? <Badge tone="warn">Held up</Badge> : null}
                <ActionButton
                  size="sm"
                  action={`/api/admin/data-requests/${r.id}/keep`}
                  confirm={{
                    title: "Keep this account?",
                    body: "Only do this when they told you they changed their mind. We email them to say so.",
                    button: "Keep the account",
                  }}
                  done="Account kept."
                >
                  Keep the account
                </ActionButton>
              </Row>
            ))}
          </ul>
        ) : (
          <EmptyState
            icon="check"
            title="Nobody is waiting"
            text="To send someone their data or delete an account for them, open the person in People."
          />
        )}
      </Card>
      <Card title="Done lately" text="From the audit log, newest first.">
        {done.length ? (
          <ul class="rows">
            {done.map((r) => (
              <Row
                icon="list"
                title={actionLabel(r.action)}
                text={r.by ?? "Not kept, or automatic"}
              >
                <Time at={r.at} />
              </Row>
            ))}
          </ul>
        ) : (
          <EmptyState icon="list" title="Nothing yet" />
        )}
      </Card>
    </AdminPage>
  );
}
