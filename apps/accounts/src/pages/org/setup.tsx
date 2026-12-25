import { m, t } from "../../i18n";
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
      title={t("Domains")}
      intro={t(
        "Prove your email domain is yours, and people who use it can join without an invitation.",
      )}
    >
      <Card title={t("Who can join")}>
        {manage ? (
          <Form action={`${api}/joining`} done={t("Saved.")}>
            <Choices
              name="signupPolicy"
              legend={t("Who can join")}
              quietLegend
              value={org.signupPolicy}
              options={[
                { value: "invite", label: t("Only people you invite") },
                {
                  value: "domain",
                  label: t("Anyone with a proven domain in their email"),
                  disabled: !proven && org.signupPolicy !== "domain",
                },
              ]}
              hint={
                proven
                  ? t("They still have to confirm the email address is theirs.")
                  : t("Prove a domain first to turn the second one on.")
              }
            />
            <div class="form-actions">
              <Button type="submit">{t("Save")}</Button>
            </div>
          </Form>
        ) : (
          <p>
            {org.signupPolicy === "domain"
              ? t("Anyone with a proven domain in their email.")
              : t("Only people who are invited.")}
          </p>
        )}
      </Card>
      {org.domains.map((d) => (
        <Card
          title={d.domain}
          aside={
            <Badge tone={d.verifiedAt ? "ok" : "warn"}>
              {d.verifiedAt ? t("Proven") : t("Not proven yet")}
            </Badge>
          }
        >
          {d.verifiedAt ? (
            <p class="muted">
              {d.verifiedBy === "staff"
                ? t("LifeSmart checked this one for you.")
                : t("Keep the DNS record in place. We look for it every day.")}
            </p>
          ) : (
            <>
              <p>{t`Add this TXT record to the DNS for ${d.domain}, or send it to whoever runs your website. Then check it here.`}</p>
              <Facts
                items={[
                  [t("Type"), "TXT"],
                  [t("Name"), t("@ (the domain itself)")],
                  [
                    t("Value"),
                    <CopyText
                      value={txtValue(d.token ?? "")}
                      label={t`the value for ${d.domain}`}
                    />,
                  ],
                  [t("Last checked"), <Time at={d.checkedAt} />],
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
                  done={t`${d.domain} is yours.`}
                  label={t`Check now: ${d.domain}`}
                >
                  {t("Check now")}
                </ActionButton>
              )}
              <ActionButton
                variant="danger"
                action={`${api}/domains/remove`}
                payload={{ domain: d.domain }}
                done={t`Removed ${d.domain}.`}
                label={t`Remove ${d.domain}`}
                confirm={{
                  title: t`Remove ${d.domain}?`,
                  body: t(
                    "People already here stay. New people with this address will need an invitation.",
                  ),
                  button: t("Remove"),
                  danger: true,
                }}
              >
                {t("Remove")}
              </ActionButton>
            </div>
          ) : null}
        </Card>
      ))}
      {manage ? (
        <Card title={t("Add a domain")}>
          <Form action={`${api}/domains`} done={t("Added. Now prove it is yours.")}>
            <div class="toolbar">
              <Field name="domain" label={t("Domain")} required placeholder="oakfield.sch.uk" />
              <Button type="submit">{t("Add domain")}</Button>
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
  microsoft: boolean;
  code: boolean;
}): [string, Child][] {
  const ways = [
    s.password && "password",
    s.google && t("Google"),
    s.microsoft && "Microsoft",
    s.code && t("emailed code"),
    "passkey",
  ].filter(Boolean);
  return [
    [t("Two-step sign-in"), s.requireMfa ? t("Required") : t("Up to each person")],
    [t("Ways to sign in"), ways.join(", ").replace(/^./, (ch) => ch.toUpperCase())],
    [t("Password length"), t`At least ${s.passwordMin ?? 12} characters`],
    [t("Signed out after"), s.maxHours ? plural(s.maxHours, "hour") : "30 days"],
    [
      t("Signed out when not used for"),
      s.idleMinutes ? plural(s.idleMinutes, "minute") : "14 days",
    ],
    [t("Where from"), s.networks.length ? t("Only chosen networks") : t("Anywhere")],
  ];
}

export function securityPage(
  p: OrgBase & { ip: string; without: number; on: { microsoft: boolean; code: boolean } },
) {
  const { portal } = p;
  const s = portal.settings.security;
  if (!portal.owner) {
    return (
      <OrgPage
        {...p}
        narrow
        title={t("Sign-in rules")}
        intro={t("Only an owner can change these.")}
      >
        <Card title={t("Rules in force")}>
          <Facts items={ruleFacts(s)} />
        </Card>
      </OrgPage>
    );
  }
  return (
    <OrgPage
      {...p}
      narrow
      title={t("Sign-in rules")}
      intro={t("These apply to everyone here, wherever they use their LifeSmart account.")}
    >
      <Form
        action={`${apiOf(portal)}/security`}
        done={t("Sign-in rules saved.")}
        guard
        confirm={{
          title: t("Change the sign-in rules?"),
          body: t(
            "They apply straight away. Anyone who no longer meets them has to sign in again.",
          ),
          button: t("Save rules"),
        }}
      >
        <Card title={t("How people sign in")}>
          <div class="form">
            <Checkbox
              name="requireMfa"
              checked={s.requireMfa}
              label={t("Require two-step sign-in or a passkey")}
              hint={
                p.without
                  ? t`${plural(p.without, "person has", "people have")} neither yet. They get 14 days to set one up.`
                  : t("Everyone here already has one.")
              }
            />
            <Checkbox
              name="password"
              checked={s.password}
              label={t("Allow passwords")}
              hint={t("Passkeys are always allowed.")}
            />
            <Checkbox name="google" checked={s.google} label={t("Allow Google")} />
            {p.on.microsoft ? (
              <Checkbox name="microsoft" checked={s.microsoft} label={t("Allow Microsoft")} />
            ) : null}
            {p.on.code ? (
              <Checkbox
                name="code"
                checked={s.code}
                label={t("Allow codes sent by email")}
                hint={t("For people who forget passwords. Two-step sign-in still applies.")}
              />
            ) : null}
            <Field
              name="passwordMin"
              type="number"
              label={t("Shortest password")}
              optional
              value={s.passwordMin}
              placeholder="12"
              attrs={{ min: 12, max: 64 }}
              hint={t("In characters. Applies when someone next sets a password.")}
            />
          </div>
        </Card>
        <Card title={t("How long they stay signed in")}>
          <div class="form">
            <Field
              name="maxHours"
              type="number"
              label={t("Sign out after, in hours")}
              optional
              value={s.maxHours}
              placeholder={t("720 (30 days)")}
              attrs={{ min: 1, max: 720 }}
            />
            <Field
              name="idleMinutes"
              type="number"
              label={t("Sign out when not used for, in minutes")}
              optional
              value={s.idleMinutes}
              placeholder={t("20160 (14 days)")}
              attrs={{ min: 15, max: 20160 }}
            />
          </div>
        </Card>
        <Card title={t("Where they can sign in from")}>
          <TextArea
            name="networks"
            label={t("Networks")}
            optional
            value={s.networks.join("\n")}
            placeholder="203.0.113.0/24"
            hint={t`One address or range on each line. Leave empty for anywhere. You are at ${p.ip}.`}
          />
          <p class="hint">
            {t("Outside these, people cannot sign in at all, including from home or a phone.")}
          </p>
        </Card>
        {isTrust(portal) ? (
          <Card title={t("Schools")}>
            <Checkbox
              name="schools"
              checked={s.schools}
              label={t("Also apply these to every school in the trust")}
              hint={t("A school can be stricter, but not looser.")}
            />
          </Card>
        ) : null}
        <div class="form-actions">
          <Button variant="primary" type="submit">
            {t("Save rules")}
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
      title={t("Branding")}
      intro={t(
        "Your name, logo and colour on your sign-in page, in emails to your people and in their account.",
      )}
    >
      <div class="grid-2">
        <Card title={t("Logo")} text={t("A square picture works best. PNG, JPEG or WebP.")}>
          <div class="cluster">
            <Avatar name={name} image={p.logo} size="lg" square />
            {manage ? (
              <>
                <label class="btn" for="logo-file">
                  <Icon name="upload" />
                  <span class="btn-label">{p.logo ? t("Change logo") : t("Add a logo")}</span>
                </label>
                <input
                  class="sr-only"
                  id="logo-file"
                  type="file"
                  accept="image/png,image/jpeg,image/webp"
                  data-logo={`${api}/logo`}
                />
                {p.logo ? (
                  <ActionButton
                    action={`${api}/logo/remove`}
                    variant="danger"
                    done={t("Logo removed.")}
                  >
                    {t("Remove logo")}
                  </ActionButton>
                ) : null}
              </>
            ) : null}
          </div>
        </Card>
        <Card title={t("Your sign-in page")} text={t("Share this link with your people.")}>
          <CopyText value={p.signIn} label={t("the sign-in link")} />
        </Card>
      </div>
      {manage ? (
        <Card title={t("Name and colour")}>
          <Form action={`${api}/brand`} done={t("Branding saved.")} next={here} guard>
            <Field
              name="displayName"
              label={t("Name to show")}
              optional
              value={settings.displayName}
              placeholder={org.name}
              maxlength={60}
            />
            <Field
              name="colour"
              label={t("Colour")}
              optional
              value={settings.colour}
              placeholder="#14616e"
              maxlength={7}
              hint={t("We darken or lighten it where needed so text stays readable.")}
            />
            <Field
              name="replyTo"
              type="email"
              label={t("Replies to emails go to")}
              optional
              value={settings.replyTo}
              hint={t("Emails still come from LifeSmart's own address.")}
            />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                {t("Save branding")}
              </Button>
            </div>
          </Form>
        </Card>
      ) : null}
      {p.wordings.map((letter) => (
        <Card
          title={t`Email: ${t(letter.title)}`}
          text={t`Sent when: ${t(letter.when).replace(/^./, (ch) => ch.toLowerCase())}.`}
          aside={
            letter.edited ? (
              <Badge tone="info">{t("Your wording")}</Badge>
            ) : (
              <Badge>{t("Standard")}</Badge>
            )
          }
        >
          {manage ? (
            <details class="more">
              <summary>{t("Change the wording")}</summary>
              <Form action={`${api}/emails/${letter.id}`} done={t("Wording saved.")}>
                {(["subject", "heading"] as const).map((part) => (
                  <Field
                    name={part}
                    id={`${letter.id}-${part}`}
                    label={part === "subject" ? t("Subject") : t("Heading")}
                    value={letter.words[part]}
                    required
                    maxlength={150}
                  />
                ))}
                <TextArea
                  name="body"
                  id={`${letter.id}-body`}
                  label={t("Message")}
                  value={letter.words.body}
                  required
                />
                <Field
                  name="button"
                  id={`${letter.id}-button`}
                  label={t("Button")}
                  value={letter.words.button}
                  required
                  maxlength={40}
                />
                <p class="hint">{t`Filled in when it is sent: ${letter.variables.map((v) => `{{${v}}}`).join(", ")}`}</p>
                <div class="form-actions">
                  <Button type="submit" label={t`Save the wording for ${t(letter.title)}`}>
                    {t("Save the wording")}
                  </Button>
                  {letter.edited ? (
                    <ActionButton
                      variant="quiet"
                      action={`${api}/emails/${letter.id}`}
                      payload={{ reset: true }}
                      done={t("Back to the standard wording.")}
                    >
                      {t("Use the standard wording")}
                    </ActionButton>
                  ) : null}
                </div>
              </Form>
            </details>
          ) : (
            <p>{letter.words.subject}</p>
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
        <legend>{t(label)}</legend>
        <div class="toolbar">
          <Field
            name={`${kind}.name`}
            id={`${kind}-name`}
            label={t("Name")}
            optional
            maxlength={100}
            value={contacts[kind]?.name}
          />
          <Field
            name={`${kind}.email`}
            id={`${kind}-email`}
            type="email"
            label={t("Email")}
            optional
            value={contacts[kind]?.email}
          />
          <Field
            name={`${kind}.phone`}
            id={`${kind}-phone`}
            type="tel"
            label={t("Phone")}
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
  none: m("See nothing"),
  view: m("See people, seats and history"),
  manage: m("See and change everything"),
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
    <OrgPage {...p} narrow title={t("Settings")}>
      <Card title={t("About you")}>
        <Facts
          items={[
            [t("Name"), org.name],
            [t("Kind"), t(KIND_LABELS[org.kind] ?? org.kind)],
            [t("Part of"), parent ?? t("Nothing, it stands alone")],
            [
              t("Your contact at LifeSmart"),
              manager ? (
                <a href={`mailto:${manager.email}`}>{manager.name || manager.email}</a>
              ) : (
                <a href="/help">{t("Ask for help")}</a>
              ),
            ],
          ]}
        />
        <p class="hint">{t("Ask LifeSmart to change any of these.")}</p>
      </Card>
      <Card
        title={t("Who we should contact")}
        text={t("Billing also hears when a tool is about to end.")}
      >
        {portal.manage ? (
          <Form action={`${apiOf(portal)}/contacts`} done={t("Contacts saved.")} guard>
            <ContactFields contacts={settings.contacts} />
            <div class="form-actions">
              <Button variant="primary" type="submit">
                {t("Save contacts")}
              </Button>
            </div>
          </Form>
        ) : (
          <Facts
            items={(Object.entries(CONTACT_KINDS) as [ContactKind, string][]).map(
              ([kind, label]) => {
                const c = settings.contacts[kind];
                return [t(label), c ? [c.name, c.email, c.phone].filter(Boolean).join(", ") : null];
              },
            )}
          />
        )}
      </Card>
      {agreement ? (
        <Card
          id="agreement"
          title={t("Data processing agreement")}
          text={t("How LifeSmart looks after your people's information.")}
          aside={
            <Badge tone={agreement.due ? "warn" : "ok"}>
              {agreement.due ? t("Not agreed yet") : t("Agreed")}
            </Badge>
          }
        >
          {agreement.accepted ? (
            <p>{t`${agreement.accepted.by} agreed to version ${agreement.accepted.version} on ${ukDate(agreement.accepted.at)}.`}</p>
          ) : null}
          {agreement.due && agreement.current.summary ? <p>{agreement.current.summary}</p> : null}
          <div class="form-actions">
            <Button
              href={agreement.current.url}
              attrs={{ target: "_blank", rel: "noopener" }}
            >{t`Read version ${agreement.current.version}`}</Button>
            {agreement.due && portal.owner && !portal.trust ? (
              <ActionButton
                variant="primary"
                action={`${apiOf(portal)}/agreement`}
                done={t("Thank you. Your agreement is recorded.")}
              >{t`Agree for ${org.name}`}</ActionButton>
            ) : null}
          </div>
          {agreement.due && !portal.owner ? (
            <p class="hint">{t("An owner needs to agree to this.")}</p>
          ) : null}
        </Card>
      ) : null}
      {parent && portal.owner && !portal.trust ? (
        <Card title={t`What ${parent} can do here`}>
          <Form action={`${apiOf(portal)}/trust-access`} done={t("Saved.")}>
            <Choices
              name="trustAccess"
              legend={t("Its owners and admins can")}
              value={settings.trustAccess}
              options={Object.entries(TRUST_LABELS).map(([value, label]) => ({
                value,
                label: t(label),
              }))}
            />
            <div class="form-actions">
              <Button type="submit">{t("Save")}</Button>
            </div>
          </Form>
        </Card>
      ) : null}
    </OrgPage>
  );
}
