import { t } from "../i18n";
import { TRUST_DAYS } from "../mfa";
import { EMAIL_CODE_MINUTES } from "../sign-in-ways";
import { Button, Checkbox, Field, Note } from "../ui/kit";
import { Icon } from "../ui/icons";
import {
  type AuthContext,
  AuthForm,
  AuthPage,
  Heading,
  SocialButtons,
  going,
  withRedirect,
} from "./auth";

export function signInPage(
  ctx: AuthContext,
  opts: {
    notice?: string;
    email?: string;
    /** This organisation signs people in itself. `only`: and wants everyone to use that. */
    own?: { id: string; only: boolean };
  } = {},
) {
  const others = !opts.own?.only;
  return (
    <AuthPage
      ctx={ctx}
      meta={{
        title: t("Sign in"),
        description: t("Sign in to your LifeSmart account to use every LifeSmart tool."),
        index: true,
      }}
    >
      {opts.notice ? (
        <Note tone="ok" role="status">
          {opts.notice}
        </Note>
      ) : null}
      <div class="auth-card" data-step="first">
        <Heading title={ctx.brand ? t`Sign in to ${ctx.brand.name}` : t("Sign in")}>
          {going(ctx, t("One account for every LifeSmart tool."))}
        </Heading>
        <div class="stack" data-other-ways>
          {opts.own ? (
            <Button variant="primary" block icon="building" attrs={{ "data-sso": opts.own.id }}>
              {t`Continue with ${ctx.brand?.name ?? t("your organisation")}`}
            </Button>
          ) : null}
          <Button block icon="fingerprint" attrs={{ "data-passkey": true, "data-way": "passkey" }}>
            {t("Sign in with a passkey")}
          </Button>
          {others ? <SocialButtons ctx={ctx} label={(name) => t`Continue with ${name}`} /> : null}
          {opts.own ? null : (
            <a
              data-way="organisation"
              class="btn btn-block"
              href={withRedirect("/sign-in/organisation", ctx)}
              data-keep-query
            >
              <Icon name="building" />
              <span class="btn-label">{t("Sign in with your organisation")}</span>
            </a>
          )}
          {(ctx.password === false && !ctx.code) || !others ? null : (
            <p class="divider">{t("or use your email")}</p>
          )}
        </div>
        {ctx.code && others && ctx.password === false ? (
          <AuthForm
            name="send-code"
            submit={t("Email me a code")}
            submitAttrs={{ "data-way": "code" }}
          >
            <Field
              name="codeEmail"
              label={t("Email")}
              type="email"
              required
              autocomplete="username"
            />
          </AuthForm>
        ) : null}
        <AuthForm name="sign-in" submit={t("Sign in")} hidden={ctx.password === false || !others}>
          <Field
            name="email"
            label={t("Email")}
            type="email"
            required
            value={opts.email}
            autocomplete="username webauthn"
          />
          <Field
            name="password"
            label={t("Password")}
            type="password"
            required
            maxlength={128}
            autocomplete="current-password"
          />
          <p class="hint" role="status" data-ways-note hidden />
          {ctx.mail ? (
            <p>
              <a href={withRedirect("/forgot-password", ctx)}>{t("Forgot your password?")}</a>
            </p>
          ) : null}
        </AuthForm>
        {ctx.code && others && ctx.password !== false ? (
          <Button block icon="mail" attrs={{ "data-code": true, "data-way": "code" }}>
            {t("Email me a code instead")}
          </Button>
        ) : null}
      </div>
      {ctx.code && others ? (
        <div class="auth-card" data-step="code" hidden>
          <Heading title={t("Check your email")}>
            {t`If ${(<strong data-code-to />)} has an account, we sent it a code. It works for ${EMAIL_CODE_MINUTES} minutes.`}
          </Heading>
          <AuthForm name="email-code" submit={t("Sign in")}>
            <Field
              name="otp"
              label={t("Code from the email")}
              required
              maxlength={8}
              inputmode="numeric"
              autocomplete="one-time-code"
              hint={t("Sent a link instead? Open it to confirm your address and sign in.")}
            />
          </AuthForm>
          <p class="hint" role="status" data-code-status />
          <div class="cluster">
            <button class="link-btn" type="button" data-code-again>
              {t("Send another code")}
            </button>
            <button class="link-btn" type="button" data-code-back>
              {t("Sign in another way")}
            </button>
          </div>
        </div>
      ) : null}
      <div class="auth-card" data-step="second" hidden>
        <Heading title={t("Check it is you")}>
          {t("Your account has two-step sign-in, so we need a code as well.")}
        </Heading>
        <AuthForm name="second-step" submit={t("Sign in")}>
          <Field
            name="code"
            label={t("Code from your authenticator app")}
            required
            maxlength={16}
            inputmode="numeric"
            autocomplete="one-time-code"
          />
          <Checkbox
            name="trustDevice"
            label={t`Do not ask again on this device for ${TRUST_DAYS} days`}
            hint={t("Only on a device nobody else uses. Some staff roles are always asked.")}
          />
          <button class="link-btn" type="button" data-backup-toggle>
            {t("Use a backup code")}
          </button>
          <p class="hint">{t`Lost both? ${(<a href="/recover">{t("Recover your account")}</a>)}.`}</p>
        </AuthForm>
      </div>
      {others ? (
        <p class="center">{t`New to LifeSmart? ${(
          <a href={withRedirect("/sign-up", ctx)} data-keep-query>
            {t("Create an account")}
          </a>
        )}`}</p>
      ) : (
        <p class="center">
          <a href={withRedirect("/sign-in", ctx)}>{t("Owners can sign in another way")}</a>
        </p>
      )}
    </AuthPage>
  );
}
