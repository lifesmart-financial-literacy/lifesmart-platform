import {
  ActionButton,
  Avatar,
  Badge,
  Button,
  Card,
  Checkbox,
  Choices,
  CopyText,
  Facts,
  Field,
  Form,
  TextArea,
  Time,
} from "../../ui/kit";
import { CONTACT_KINDS, type ContactKind, type Portal } from "../../orgs/portal";
import type { Child } from "hono/jsx";
import { Icon } from "../../ui/icons";
import { KIND_LABELS } from "../admin/orgs";
import { type OrgBase, OrgPage, apiOf, baseOf, isTrust } from "./shared";
import type { OrganisationAgreement } from "../../governance/policies";
import type { TemplateFull } from "../admin/platform";
import { plural, ukDate } from "../../ui/format";
import { txtValue } from "../../orgs/domains";

// ---- Domains

export function domainsPage(p: OrgBase) {
  const { portal } = p;
  const { org, manage } = portal;
  const api = apiOf(portal);
  const proven = org.domains.some((d) => d.verifiedAt);
  return (
    <OrgPage
      {...p}
      narrow
      title="Domains"
      intro="Prove your email domain is yours, and people who use it can join without an invitation."
    >
      <Card title="Who can join">
        {manage ? (
          <Form action={`${api}/joining`} done="Saved.">
            <Choices
              name="signupPolicy"
              legend="Who can join"
              value={org.signupPolicy}
              options={[
                { value: "invite", label: "Only people you invite" },
                {
                  value: "domain",
                  label: "Anyone with a proven domain in their email",
                  disabled: !proven && org.signupPolicy !== "domain",
                },
              ]}
              hint={
                proven
                  ? "They still have to confirm the email address is theirs."
                  : "Prove a domain first to turn the second one on."
              }
            />
            <div class="form-actions">
              <Button type="submit">Save</Button>
            </div>
          </Form>
        ) : (
          <p>
            {org.signupPolicy === "domain"
              ? "Anyone with a proven domain in their email."
              : "Only people who are invited."}
          </p>
        )}
      </Card>
      {org.domains.map((d) => (
        <Card
          title={d.domain}
          aside={
            <Badge tone={d.verifiedAt ? "ok" : "warn"}>
              {d.verifiedAt ? "Proven" : "Not proven yet"}
            </Badge>
          }
        >
          {d.verifiedAt ? (
            <p class="muted">
              {d.verifiedBy === "staff"
                ? "LifeSmart checked this one for you."
                : "Keep the DNS record in place. We look for it every day."}
            </p>
          ) : (
            <>
              <p>
                Add this TXT record to the DNS for {d.domain}, or send it to whoever runs your
                website. Then check it here.
              </p>
              <Facts
                items={[
                  ["Type", "TXT"],
                  ["Name", "@ (the domain itself)"],
                  [
                    "Value",
                    <CopyText
                      value={txtValue(d.token ?? "")}
                      label={`the value for ${d.domain}`}
                    />,
                  ],
                  ["Last checked", <Time at={d.checkedAt} />],
                ]}
              />
            </>
          )}
          {manage ? (
            <div class="form-actions">
              {d.verifiedAt ? null : (
                <ActionButton
                  variant="primary"
                  action={`${api}/domains/check`}
                  payload={{ domain: d.domain }}
                  done={`${d.domain} is yours.`}
                  label={`Check now: ${d.domain}`}
                >
                  Check now
                </ActionButton>
              )}
              <ActionButton
                variant="danger"
                action={`${api}/domains/remove`}
                payload={{ domain: d.domain }}
                done={`Removed ${d.domain}.`}
                label={`Remove ${d.domain}`}
                confirm={{
                  title: `Remove ${d.domain}?`,
                  body: "People already here stay. New people with this address will need an invitation.",
                  button: "Remove",
                  danger: true,
                }}
              >
                Remove
              </ActionButton>
            </div>
          ) : null}
        </Card>
      ))}
      {manage ? (
        <Card title="Add a domain">
          <Form action={`${api}/domains`} done="Added. Now prove it is yours.">
            <div class="toolbar">
              <Field name="domain" label="Domain" required placeholder="oakfield.sch.uk" />
              <Button type="submit">Add domain</Button>
            </div>
          </Form>
        </Card>
      ) : null}
    </OrgPage>
  );
}

// ---- Security

/** The rules in words, for people who can see them but not change them. */
export function ruleFacts(s: {
  requireMfa: boolean;
  maxHours: number | null;
  idleMinutes: number | null;
  passwordMin: number | null;
  networks: unknown[];
  password: boolean;
  google: boolean;
}): [string, Child][] {
  const ways = [s.password && "password", s.google && "Google", "passkey"].filter(Boolean);
  return [
    ["Two-step sign-in", s.requireMfa ? "Required" : "Up to each person"],
    ["Ways to sign in", ways.join(", ").replace(/^./, (ch) => ch.toUpperCase())],
    ["Password length", `At least ${s.passwordMin ?? 12} characters`],
    ["Signed out after", s.maxHours ? plural(s.maxHours, "hour") : "30 days"],
    ["Signed out when not used for", s.idleMinutes ? plural(s.idleMinutes, "minute") : "14 days"],
    ["Where from", s.networks.length ? "Only chosen networks" : "Anywhere"],
  ];
}

export function securityPage(p: OrgBase & { ip: string; without: number }) {
  const { portal } = p;
  const s = portal.settings.security;
  if (!portal.owner) {
    return (
      <OrgPage {...p} narrow title="Sign-in rules" intro="Only an owner can change these.">
        <Card title="Rules in force">
          <Facts items={ruleFacts(s)} />
        </Card>
      </OrgPage>
    );
  }
  return (
    <OrgPage
      {...p}
      narrow
      title="Sign-in rules"
      intro="These apply to everyone here, wherever they use their LifeSmart account."
    >
      <Form
        action={`${apiOf(portal)}/security`}
        done="Sign-in rules saved."
        guard
        confirm={{
          title: "Change the sign-in rules?",
          body: "They apply straight away. Anyone who no longer meets them has to sign in again.",
          button: "Save rules",
        }}
      >
        <Card title="How people sign in">
          <div class="form">
            <Checkbox
              name="requireMfa"
              checked={s.requireMfa}
              label="Require two-step sign-in or a passkey"
              hint={
                p.without
                  ? `${plural(p.without, "person has", "people have")} neither yet. They get 14 days to set one up.`
                  : "Everyone here already has one."
              }
            />
            <Checkbox
              name="password"
              checked={s.password}
              label="Allow passwords"
              hint="Passkeys are always allowed."
            />
            <Checkbox name="google" checked={s.google} label="Allow Google" />
            <Field
              name="passwordMin"
              type="number"
              label="Shortest password"
              optional
              value={s.passwordMin}
              placeholder="12"
              attrs={{ min: 12, max: 64 }}
              hint="In characters. Applies when someone next sets a password."
            />
          </div>
        </Card>
        <Card title="How long they stay signed in">
          <div class="form">
            <Field
              name="maxHours"
              type="number"
              label="Sign out after, in hours"
              optional
              value={s.maxHours}
              placeholder="720 (30 days)"
              attrs={{ min: 1, max: 720 }}
            />
            <Field
              name="idleMinutes"
              type="number"
              label="Sign out when not used for, in minutes"
              optional
              value={s.idleMinutes}
              placeholder="20160 (14 days)"
              attrs={{ min: 15, max: 20160 }}
            />
          </div>
        </Card>
        <Card title="Where they can sign in from">
          <TextArea
            name="networks"
            label="Networks"
            optional
            value={s.networks.join("\n")}
            placeholder="203.0.113.0/24"
            hint={`One address or range on each line. Leave empty for anywhere. You are at ${p.ip}.`}
          />
          <p class="hint">
            Outside these, people cannot sign in at all, including from home or a phone.
          </p>
        </Card>
        {isTrust(portal) ? (
          <Card title="Schools">
            <Checkbox
              name="schools"
              checked={s.schools}
              label="Also apply these to every school in the trust"
              hint="A school can be stricter, but not looser."
            />
          </Card>
        ) : null}
        <div class="form-actions">
          <Button variant="primary" type="submit">
            Save rules
          </Button>
        </div>
      </Form>
    </OrgPage>
  );
}

// ---- Branding

export function brandingPage(p: OrgBase & { wordings: TemplateFull[]; signIn: string }) {
  const { portal } = p;
  const { settings, manage, org } = portal;
  const api = apiOf(portal);
  const here = `${baseOf(portal)}/branding`;
  const name = settings.displayName ?? org.name;
  return (
    <OrgPage
      {...p}
      title="Branding"
      intro="Your name, logo and colour on your sign-in page, in emails to your people and in their account."
    >
      <div class="grid-2">
        <Card title="Logo" text="A square picture works best. PNG, JPEG or WebP.">
          <div class="cluster">
            <Avatar name={name} image={p.logo} size="lg" square />
            {manage ? (
              <>
                <label class="btn" for="logo-file">
                  <Icon name="upload" />
                  <span class="btn-label">{p.logo ? "Change logo" : "Add a logo"}</span>
                </label>
                <input
                  class="sr-only"
                  id="logo-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  data-logo={`${api}/logo`}
                />
                {p.logo ? (
                  <ActionButton action={`${api}/logo/remove`} variant="danger" done="Logo removed.">
                    Remove logo
                  </ActionButton>
                ) : null}
              </>
            ) : null}
          </div>
        </Card>
        <Card title="Your sign-in page" text="Share this link with your people.">
          <CopyText value={p.signIn} label="the sign-in link" />
        </Card>
      </div>
      {manage ? (
        <Card title="Name and colour">
          <Form action={`${api}/brand`} done="Branding saved." next={here} guard>
            <Field
              name="displayName"
              label="Name to show"
              optional
              value={settings.displayName}
              placeholder={org.name}
              maxlength={60}
            />
            <Field
              name="colour"
              label="Colour"
              optional
              value={settings.colour}
              placeholder="#14616e"
              maxlength={7}
              hint="We darken or lighten it where needed so text stays readable."
            />
            <Field
              name="replyTo"
              type="email"
              label="Replies to emails go to"
              optional
              value={settings.replyTo}
              hint="Emails still come from LifeSmart's own address."
            />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Save branding
              </Button>
            </div>
          </Form>
        </Card>
      ) : null}
      {p.wordings.map((t) => (
        <Card
          title={`Email: ${t.title}`}
          text={`Sent when: ${t.when.replace(/^./, (ch) => ch.toLowerCase())}.`}
          aside={t.edited ? <Badge tone="info">Your wording</Badge> : <Badge>Standard</Badge>}
        >
          {manage ? (
            <details class="more">
              <summary>Change the wording</summary>
              <Form action={`${api}/emails/${t.id}`} done="Wording saved.">
                {(["subject", "heading"] as const).map((part) => (
                  <Field
                    name={part}
                    id={`${t.id}-${part}`}
                    label={part === "subject" ? "Subject" : "Heading"}
                    value={t.words[part]}
                    required
                    maxlength={150}
                  />
                ))}
                <TextArea
                  name="body"
                  id={`${t.id}-body`}
                  label="Message"
                  value={t.words.body}
                  required
                />
                <Field
                  name="button"
                  id={`${t.id}-button`}
                  label="Button"
                  value={t.words.button}
                  required
                  maxlength={40}
                />
                <p class="hint">
                  Filled in when it is sent: {t.variables.map((v) => `{{${v}}}`).join(", ")}
                </p>
                <div class="form-actions">
                  <Button type="submit" label={`Save the wording for ${t.title}`}>
                    Save the wording
                  </Button>
                  {t.edited ? (
                    <ActionButton
                      variant="quiet"
                      action={`${api}/emails/${t.id}`}
                      payload={{ reset: true }}
                      done="Back to the standard wording."
                    >
                      Use the standard wording
                    </ActionButton>
                  ) : null}
                </div>
              </Form>
            </details>
          ) : (
            <p>{t.words.subject}</p>
          )}
        </Card>
      ))}
    </OrgPage>
  );
}

// ---- Settings

/** Who to write to. Staff fill in the same fields in the console. */
export const ContactFields = ({ contacts }: { contacts: Portal["settings"]["contacts"] }) => (
  <>
    {(Object.entries(CONTACT_KINDS) as [ContactKind, string][]).map(([kind, label]) => (
      <fieldset class="field">
        <legend>{label}</legend>
        <div class="toolbar">
          <Field
            name={`${kind}.name`}
            id={`${kind}-name`}
            label="Name"
            optional
            maxlength={100}
            value={contacts[kind]?.name}
          />
          <Field
            name={`${kind}.email`}
            id={`${kind}-email`}
            type="email"
            label="Email"
            optional
            value={contacts[kind]?.email}
          />
          <Field
            name={`${kind}.phone`}
            id={`${kind}-phone`}
            type="tel"
            label="Phone"
            optional
            maxlength={30}
            value={contacts[kind]?.phone}
          />
        </div>
      </fieldset>
    ))}
  </>
);

export const TRUST_LABELS: Record<string, string> = {
  none: "See nothing",
  view: "See people, seats and history",
  manage: "See and change everything",
};

export function settingsPage(
  p: OrgBase & {
    parent: string | null;
    manager: { name: string | null; email: string } | null;
    agreement: OrganisationAgreement | null;
  },
) {
  const { portal, parent, manager, agreement } = p;
  const { org, settings } = portal;
  return (
    <OrgPage {...p} narrow title="Settings">
      <Card title="About you">
        <Facts
          items={[
            ["Name", org.name],
            ["Kind", KIND_LABELS[org.kind] ?? org.kind],
            ["Part of", parent ?? "Nothing, it stands alone"],
            [
              "Your contact at LifeSmart",
              manager ? (
                <a href={`mailto:${manager.email}`}>{manager.name || manager.email}</a>
              ) : (
                <a href="/help">Ask for help</a>
              ),
            ],
          ]}
        />
        <p class="hint">Ask LifeSmart to change any of these.</p>
      </Card>
      <Card title="Who we should contact" text="Billing also hears when a tool is about to end.">
        {portal.manage ? (
          <Form action={`${apiOf(portal)}/contacts`} done="Contacts saved." guard>
            <ContactFields contacts={settings.contacts} />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Save contacts
              </Button>
            </div>
          </Form>
        ) : (
          <Facts
            items={(Object.entries(CONTACT_KINDS) as [ContactKind, string][]).map(
              ([kind, label]) => {
                const c = settings.contacts[kind];
                return [label, c ? [c.name, c.email, c.phone].filter(Boolean).join(", ") : null];
              },
            )}
          />
        )}
      </Card>
      {agreement ? (
        <Card
          id="agreement"
          title="Data processing agreement"
          text="How LifeSmart looks after your people's information."
          aside={
            <Badge tone={agreement.due ? "warn" : "ok"}>
              {agreement.due ? "Not agreed yet" : "Agreed"}
            </Badge>
          }
        >
          {agreement.accepted ? (
            <p>
              {agreement.accepted.by} agreed to version {agreement.accepted.version} on{" "}
              {ukDate(agreement.accepted.at)}.
            </p>
          ) : null}
          {agreement.due && agreement.current.summary ? <p>{agreement.current.summary}</p> : null}
          <div class="form-actions">
            <Button href={agreement.current.url} attrs={{ target: "_blank", rel: "noopener" }}>
              Read version {agreement.current.version}
            </Button>
            {agreement.due && portal.owner && !portal.trust ? (
              <ActionButton
                variant="primary"
                action={`${apiOf(portal)}/agreement`}
                done="Thank you. Your agreement is recorded."
              >
                Agree for {org.name}
              </ActionButton>
            ) : null}
          </div>
          {agreement.due && !portal.owner ? (
            <p class="hint">An owner needs to agree to this.</p>
          ) : null}
        </Card>
      ) : null}
      {parent && portal.owner && !portal.trust ? (
        <Card title={`What ${parent} can do here`}>
          <Form action={`${apiOf(portal)}/trust-access`} done="Saved.">
            <Choices
              name="trustAccess"
              legend="Its owners and admins can"
              value={settings.trustAccess}
              options={Object.entries(TRUST_LABELS).map(([value, label]) => ({ value, label }))}
            />
            <div class="form-actions">
              <Button type="submit">Save</Button>
            </div>
          </Form>
        </Card>
      ) : null}
    </OrgPage>
  );
}
