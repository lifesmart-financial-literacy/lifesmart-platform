import {
  ActionButton,
  Badge,
  Button,
  Card,
  Field,
  Form,
  Note,
  Row,
  Select,
  TextArea,
  Time,
} from "../../../ui/kit";
import { type AdminBase, AdminPage } from "../frame";
import { type OrgOption, moment } from "./shared";
import type { Wording } from "../../../email-wording";

// ---- Email wording

export interface TemplateRow {
  id: string;
  title: string;
  when: string;
  subject: string;
  edited: boolean;
}

export interface TemplateFull {
  id: string;
  title: string;
  when: string;
  variables: string[];
  sample: Record<string, string>;
  words: Wording;
  edited: boolean;
  original: Wording;
  history: { id: string; content: Wording | null; by: string | null; at: string }[];
}

export function templatesPage(p: AdminBase & { templates: TemplateRow[] }) {
  return (
    <AdminPage {...p} title="Email wording" intro="The words in every email LifeSmart sends.">
      <Note>
        The welcome email has its own settings under <a href="/admin/onboarding">Onboarding</a>.
      </Note>
      <Card flush>
        <ul class="rows">
          {p.templates.map((t) => (
            <Row icon="mail" title={t.title} text={`${t.when}.`} href={`/admin/templates/${t.id}`}>
              {t.edited ? <Badge tone="info">Edited</Badge> : null}
            </Row>
          ))}
        </ul>
      </Card>
    </AdminPage>
  );
}

export function templatePage(
  p: AdminBase & { template: TemplateFull; orgs: OrgOption[]; org: OrgOption | null },
) {
  const { template: t, org } = p;
  const base = `/api/admin/templates/${t.id}`;
  return (
    <AdminPage
      {...p}
      title={t.title}
      intro={`Sent when: ${t.when.replace(/^./, (ch) => ch.toLowerCase())}.`}
      crumbs={[{ href: "/admin/templates", label: "Email wording" }]}
    >
      <form class="toolbar" data-filter action={`/admin/templates/${t.id}`} method="get">
        <Select
          name="org"
          label="Wording for"
          value={org?.id}
          options={[
            { value: "", label: "Everyone" },
            ...p.orgs.map((o) => ({ value: o.id, label: o.name })),
          ]}
        />
      </form>
      <div class="editor">
        <Card title={org ? `Wording for ${org.name}` : "Wording"}>
          <Form
            id="wording"
            action={base}
            payload={{ organisationId: org?.id ?? null }}
            done="Wording saved."
            attrs={{ "data-preview": `${base}/preview` }}
            guard
          >
            <Field
              name="subject"
              label="Subject"
              value={t.words.subject}
              required
              maxlength={150}
            />
            <Field
              name="heading"
              label="Heading"
              value={t.words.heading}
              required
              maxlength={150}
            />
            <TextArea name="body" label="Message" value={t.words.body} required maxlength={2000} />
            <Field name="button" label="Button" value={t.words.button} required maxlength={40} />
            {t.variables.length ? (
              <p class="hint">
                Filled in when it is sent:{" "}
                {t.variables.map((v, i) => (
                  <>
                    {i ? ", " : null}
                    <code>{`{{${v}}}`}</code>
                  </>
                ))}
              </p>
            ) : null}
            <div class="form-actions">
              <Button variant="primary" type="submit">
                Save wording
              </Button>
              <Button attrs={{ "data-test-send": `${base}/test`, form: "wording" }}>
                Send me a test
              </Button>
              {t.edited ? (
                <ActionButton
                  variant="quiet"
                  action={base}
                  payload={{ reset: true, organisationId: org?.id ?? null }}
                  done="Back to the original."
                >
                  Use the original
                </ActionButton>
              ) : null}
            </div>
          </Form>
        </Card>
        <Card title="Preview" text="With made-up details.">
          <div class="cluster" role="group" aria-label="Preview as">
            {(["Computer", "Phone", "Text only"] as const).map((name, i) => (
              <Button
                size="sm"
                attrs={{
                  "data-preview-as": ["wide", "phone", "text"][i],
                  "aria-pressed": i === 0 ? "true" : "false",
                }}
              >
                {name}
              </Button>
            ))}
          </div>
          <p class="strong" data-preview-subject />
          <iframe
            class="mail-preview"
            title="Email preview"
            sandbox=""
            data-preview-frame
            data-as="wide"
          />
          <pre class="mail-text" data-preview-text hidden />
        </Card>
      </div>
      {t.history.length ? (
        <Card title="Earlier versions">
          <ul class="rows">
            {t.history.map((h, i) => (
              <Row title={h.content ? h.content.subject : "The original"} text={h.by ?? "Unknown"}>
                <Time at={h.at} />
                {i === 0 ? (
                  <Badge tone="ok">In use</Badge>
                ) : (
                  <ActionButton
                    size="sm"
                    action={base}
                    payload={{
                      ...(h.content ?? { reset: true }),
                      organisationId: org?.id ?? null,
                    }}
                    done="That version is back in use."
                    label={`Use the version from ${moment(h.at)}`}
                  >
                    Use this
                  </ActionButton>
                )}
              </Row>
            ))}
          </ul>
        </Card>
      ) : null}
    </AdminPage>
  );
}
