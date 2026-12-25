import { t } from "../i18n";
import { Button, EmptyState, Field } from "../ui/kit";
import { type AuthContext, AuthForm, AuthPage, Heading } from "./auth";

/** Opened from a shared link or a code on a screen. Everyone gets an invitation of their own. */
export function joinByLinkPage(ctx: AuthContext, link: { token: string; organisation: string }) {
  return (
    <AuthPage
      ctx={ctx}
      meta={{
        title: t`Join ${link.organisation}`,
        description: t("Get your invitation by email."),
      }}
    >
      <div class="auth-card">
        <div data-step="first" class="stack">
          <Heading title={t`Join ${link.organisation}`}>
            {t("Type your email and we will send you your own invitation.")}
          </Heading>
          <AuthForm
            name="join"
            submit={t("Send my invitation")}
            attrs={{ "data-token": link.token }}
          >
            <Field
              name="email"
              label={t("Email")}
              type="email"
              required
              autocomplete="email"
              hint={t("Use your work or school address if you have one.")}
            />
            <Field
              name="name"
              label={t("Full name")}
              optional
              maxlength={100}
              autocomplete="name"
            />
          </AuthForm>
        </div>
        <div data-step="second" tabindex={-1} hidden>
          <EmptyState
            icon="mail"
            title={t("Check your email")}
            text={t(
              "If you can join, your invitation is on its way. Already a member? Just sign in.",
            )}
          >
            <Button href="/sign-in">{t("Sign in")}</Button>
          </EmptyState>
        </div>
      </div>
    </AuthPage>
  );
}
