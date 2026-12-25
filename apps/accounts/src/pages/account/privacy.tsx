import type { Agreement } from "../../account/privacy";
import { COPY_HOURS } from "../../account/privacy";
import { t } from "../../i18n";
import { GRACE_DAYS } from "../../governance/deletion";
import { ukDate } from "../../ui/format";
import { ActionButton, Button, Card, Dialog, EmptyState, Field, Form, Row } from "../../ui/kit";
import { AccountPage } from "../../ui/layout";
import type { Base } from "./other";

/** The two forms of the same copy. `token` comes from an emailed link. */
function Downloads({ token }: { token?: string }) {
  const button = (format: "page" | "json", label: string) => (
    <ActionButton
      icon="download"
      variant={format === "page" ? "primary" : undefined}
      action="/api/me/export"
      payload={{ format, ...(token ? { token } : {}) }}
      done={t("Downloaded.")}
      attrs={{ "data-download": true }}
    >
      {label}
    </ActionButton>
  );
  return (
    <>
      {button("page", t("Download to read"))}
      {button("json", t("Download for another service"))}
    </>
  );
}

export function privacyPage(
  props: Base & { apps: string[]; agreements: Agreement[]; email: boolean },
) {
  const { site, agreements } = props;
  const waiting = props.viewer.settings.deletesAt;
  return (
    <AccountPage
      {...props}
      narrow
      title={t("Privacy")}
      intro={t("What we hold about you, and how to take it or remove it.")}
    >
      <Card
        title={t("Your data")}
        text={t(
          "Your details, organisations, devices, security activity and the emails we sent you, in one file. What you do inside each app is held by that app.",
        )}
        id="export"
      >
        <div class="cluster">
          <Downloads />
          {props.email ? (
            <ActionButton
              icon="mail"
              action="/api/me/export/email"
              done={t`Sent. The link works for ${COPY_HOURS} hours.`}
            >
              {t("Email me a link")}
            </ActionButton>
          ) : null}
        </div>
        <p class="hint">{t`The one for another service is JSON. For a copy of data held by an app, ${(<a href="/help?topic=privacy#contact">{t("ask us")}</a>)}. See also ${(<a href="/privacy/data">{t("what we hold, and for how long")}</a>)}.`}</p>
      </Card>
      <Card
        title={t("Emails from us")}
        text={t("Security alerts, reminders, summaries and product updates.")}
      >
        <Button href="/profile#notifications">{t("Choose your emails")}</Button>
      </Card>
      <Card
        title={t("Analytics")}
        text={t(
          "Choose whether we may count anonymous page visits to improve LifeSmart. No ads are used.",
        )}
        id="consents"
      >
        <div class="cluster">
          <Button attrs={{ "data-consent-settings": true }}>{t("Change analytics choice")}</Button>
          <a href={site.privacyUrl}>{t("Read the privacy policy")}</a>
        </div>
      </Card>
      <Card
        title={t("What you agreed to")}
        text={t("Policies you accepted, and analytics choices you made while signed in.")}
        id="agreements"
      >
        {agreements.length ? (
          <ul class="rows">
            {agreements.map((a) => (
              <Row
                icon="check"
                title={a.version ? t`${t(a.what)}, version ${a.version}` : t(a.what)}
                text={ukDate(a.at)}
              />
            ))}
          </ul>
        ) : (
          <EmptyState icon="list" title={t("Nothing yet")} />
        )}
      </Card>
      <Card
        title={t("Delete account")}
        text={t`This removes your LifeSmart sign-in and everything in this account. We wait ${GRACE_DAYS} days first, so you can change your mind.`}
        danger
        id="delete"
      >
        {waiting ? (
          <>
            <p>{t`Your account will be deleted on ${ukDate(waiting)}.`}</p>
            <ActionButton action="/api/me/keep" done={t("Your account is staying.")}>
              {t("Keep my account")}
            </ActionButton>
          </>
        ) : (
          <Button variant="danger" opens="delete-dialog">
            {t("Delete my account")}
          </Button>
        )}
      </Card>
      {waiting ? null : (
        <Dialog
          id="delete-dialog"
          title={t("Delete your account?")}
          text={t`You will be signed out of every LifeSmart tool now. In ${GRACE_DAYS} days your account is deleted for good. Until then, sign in or use the link we email you to keep it.`}
        >
          {props.apps.length ? (
            <div>
              <p>
                {t("These apps keep their own data about you until they are asked to delete it:")}
              </p>
              <ul class="bullets">
                {props.apps.map((name) => (
                  <li>{name}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <Form action="/api/me/delete" next="/sign-in?deleting=1">
            <Field
              name="confirm"
              label={t("Type DELETE to confirm")}
              autocomplete="off"
              required
              hint={t("We may ask you to prove it is you.")}
              attrs={{ pattern: "DELETE", title: t("Type DELETE in capitals.") }}
            />
            <div class="form-actions">
              <Button type="submit" variant="danger-solid">
                {t("Delete account")}
              </Button>
              <Button attrs={{ "data-close": true }}>{t("Keep my account")}</Button>
            </div>
          </Form>
        </Dialog>
      )}
    </AccountPage>
  );
}

/** Opened from the emailed link. */
export function dataCopyPage(props: Base & { token: string }) {
  return (
    <AccountPage
      {...props}
      narrow
      title={t("Your data is ready")}
      crumbs={[{ href: "/privacy", label: t("Privacy") }]}
      intro={t("A copy of what LifeSmart Accounts holds about you, made when you download it.")}
    >
      <Card title={t("Download it")}>
        <div class="cluster">
          <Downloads token={props.token} />
        </div>
      </Card>
    </AccountPage>
  );
}
