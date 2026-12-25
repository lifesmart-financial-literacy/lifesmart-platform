import { CHOICES, EMAIL_CHOICES, type EmailChoice } from "../email-choices";
import { t } from "../i18n";
import { Button, Checkbox } from "../ui/kit";
import { type AuthContext, AuthForm, AuthPage, Heading } from "./auth";

/**
 * Opened from the foot of an email, signed in or not. The kind of email they came from starts
 * unticked, and nothing changes until they press the button: mail scanners open links too.
 */
export function emailChoicesPage(
  ctx: AuthContext,
  p: {
    token: string;
    stop: EmailChoice | null;
    choices: Partial<Record<EmailChoice, boolean>>;
  },
) {
  return (
    <AuthPage
      ctx={ctx}
      meta={{ title: t("Emails from us"), description: t("Choose which emails you get.") }}
    >
      <div class="auth-card" data-before>
        <Heading title={t("Emails from us")}>{t("Choose which emails you get.")}</Heading>
        <AuthForm
          name="link"
          submit={t("Save my choices")}
          attrs={{ "data-path": "/api/emails", "data-token": p.token }}
        >
          {CHOICES.filter((c) => p.choices[c] !== undefined).map((c) => (
            <Checkbox
              name={c}
              label={t(EMAIL_CHOICES[c].label)}
              hint={t(EMAIL_CHOICES[c].hint)}
              checked={p.choices[c] && c !== p.stop}
            />
          ))}
          <p class="hint">
            {t("We always email you about your security and things you ask us to do.")}
          </p>
        </AuthForm>
      </div>
      <div class="auth-card" data-after hidden>
        <Heading title={t("Saved")}>{t("You can change this whenever you like.")}</Heading>
        <Button href="/" variant="primary" block>
          {t("Your account")}
        </Button>
      </div>
    </AuthPage>
  );
}
