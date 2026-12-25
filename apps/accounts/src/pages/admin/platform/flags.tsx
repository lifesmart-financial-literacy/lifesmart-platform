import { ACCESS_LEVELS } from "../../../rbac";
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
  Row,
} from "../../../ui/kit";
import { type AdminBase, AdminPage } from "../frame";
import type { Flag } from "../../../platform";
import type { OrgOption } from "./shared";

// ---- Feature flags

const who = (f: Flag, orgs: OrgOption[]) => {
  if (!f.organisations.length && !f.levels.length && f.percentage === null) return "Everyone";
  return [
    ...f.organisations.map((id) => orgs.find((o) => o.id === id)?.name ?? "An organisation"),
    ...f.levels.map((l) => ACCESS_LEVELS[l as keyof typeof ACCESS_LEVELS]?.name ?? l),
    ...(f.percentage === null ? [] : [`${f.percentage}% of people`]),
  ].join(", ");
};

function FlagForm({ flag, orgs }: { flag?: Flag; orgs: OrgOption[] }) {
  const id = flag?.key ?? "new";
  return (
    <Form
      action="/api/admin/flags"
      payload={flag ? { key: flag.key } : { create: true, enabled: false }}
      done={flag ? "Flag saved." : "Flag made. It is off until you turn it on."}
    >
      {flag ? null : (
        <Field
          name="key"
          label="Name"
          required
          maxlength={60}
          placeholder="new-dashboard"
          hint="What the code asks for. Lowercase, with hyphens."
        />
      )}
      <Field
        name="description"
        id={`${id}-description`}
        label="What it does"
        value={flag?.description}
        required
        maxlength={300}
      />
      <Field
        name="percentage"
        id={`${id}-percentage`}
        type="number"
        label="Share of people, %"
        value={flag?.percentage}
        optional
        attrs={{ min: 0, max: 100 }}
        hint="The same people stay in as the number grows. Leave everything empty for everyone."
      />
      <fieldset class="field">
        <legend class="label">Access levels</legend>
        <div class="grid-2">
          {Object.entries(ACCESS_LEVELS).map(([value, level]) => (
            <Checkbox
              name="levels"
              value={value}
              list
              label={level.name}
              checked={flag?.levels.includes(value)}
            />
          ))}
        </div>
      </fieldset>
      {orgs.length ? (
        <fieldset class="field scroll-list">
          <legend class="label">Organisations</legend>
          {orgs.map((o) => (
            <Checkbox
              name="organisations"
              value={o.id}
              list
              label={o.name}
              checked={flag?.organisations.includes(o.id)}
            />
          ))}
        </fieldset>
      ) : null}
      <div class="form-actions">
        <Button variant="primary" type="submit">
          {flag ? "Save flag" : "Make flag"}
        </Button>
      </div>
    </Form>
  );
}

export function flagsPage(p: AdminBase & { flags: Flag[]; orgs: OrgOption[] }) {
  return (
    <AdminPage
      {...p}
      title="Feature flags"
      intro="Turn features on for some people first, without a deploy."
      actions={
        <Button variant="primary" icon="plus" opens="flag-new">
          New flag
        </Button>
      }
    >
      {p.flags.length ? (
        <Card flush>
          <ul class="rows">
            {p.flags.map((f) => (
              <Row
                wrap
                title={f.key}
                text={`${f.description}${/[.!?]$/.test(f.description) ? "" : "."} For: ${who(f, p.orgs)}`}
              >
                <Badge tone={f.enabled ? "ok" : "neutral"}>{f.enabled ? "On" : "Off"}</Badge>
                <ActionButton
                  size="sm"
                  action="/api/admin/flags"
                  payload={{ key: f.key, enabled: !f.enabled }}
                  done={`${f.key} is ${f.enabled ? "off" : "on"}.`}
                  label={`${f.enabled ? "Turn off" : "Turn on"} ${f.key}`}
                >
                  {f.enabled ? "Turn off" : "Turn on"}
                </ActionButton>
                <Button size="sm" opens={`flag-${f.key}`} label={`Edit ${f.key}`}>
                  Edit
                </Button>
                <ActionButton
                  size="sm"
                  variant="danger"
                  action="/api/admin/flags/remove"
                  payload={{ key: f.key }}
                  done={`${f.key} removed.`}
                  label={`Remove ${f.key}`}
                >
                  Remove
                </ActionButton>
              </Row>
            ))}
          </ul>
        </Card>
      ) : (
        <EmptyState
          icon="flag"
          title="No flags yet"
          text="Make one before you ship something risky."
        >
          <Button opens="flag-new">New flag</Button>
        </EmptyState>
      )}
      <Dialog id="flag-new" title="New flag" wide>
        <FlagForm orgs={p.orgs} />
      </Dialog>
      {p.flags.map((f) => (
        <Dialog id={`flag-${f.key}`} title={f.key} wide>
          <FlagForm flag={f} orgs={p.orgs} />
        </Dialog>
      ))}
    </AdminPage>
  );
}
