import { t } from "../i18n";
import type { Child, PropsWithChildren } from "hono/jsx";
import type { AuthErrorCopy } from "../error-copy";
import { TRUST_DAYS } from "../mfa";
import { noticesFor } from "../platform";
import { PASSWORD_MIN } from "../passwords";
import type { DocumentProps, Site } from "../ui/document";
import {
  Document,
  FooterLinks,
  LanguageSwitch,
  ThemeSwitch,
  HELP_URL,
  Wordmark,
} from "../ui/document";
import { Button, Checkbox, EmptyState, Field, FormError, Note } from "../ui/kit";
import { type Brand, themePath } from "../orgs/brand";
import { ukDay, ukTime } from "../ui/format";
import { Icon } from "../ui/icons";

/** What every signed-out page knows. */
export interface AuthContext {
  site: Site;
  /** Already checked against the trusted origins. */
  redirect: string;
  /** Name of the app the person is on their way to. */
  appName?: string | null;
  google: boolean;
  /** Email is configured, so resets and confirmations work. */
  mail: boolean;
  inviteOnly: boolean;
  /** Present: this page belongs to an organisation and looks like it. */
  brand?: Brand | null;
  /** False: that organisation does not allow passwords. */
  password?: boolean;
}

export const branded = (ctx: AuthContext, brand: Brand | null): AuthContext => ({ ...ctx, brand });

type Meta = Pick<DocumentProps, "title" | "description" | "index">;

export function AuthPage(props: PropsWithChildren<{ ctx: AuthContext; meta: Meta }>) {
  return (
    <Document
      {...props.meta}
      site={props.ctx.site}
      script="auth.js"
      notices={noticesFor(props.ctx.site.notices, null)}
      theme={themePath(props.ctx.brand?.colour)}
    >
      <div class="auth" data-auth data-redirect={props.ctx.redirect || "/"}>
        <header class="auth-bar">
          {props.ctx.brand ? <OrgMark brand={props.ctx.brand} /> : <Wordmark />}
          <ThemeSwitch site={props.ctx.site} />
        </header>
        <main class="auth-main" id="main" tabindex={-1}>
          {props.children}
        </main>
        <footer class="auth-foot">
          <FooterLinks site={props.ctx.site} />
          <LanguageSwitch site={props.ctx.site} />
        </footer>
      </div>
    </Document>
  );
}

/** The organisation's own mark, with ours beside it so people know whose account this is. */
function OrgMark({ brand }: { brand: Brand }) {
  return (
    <p class="org-mark">
      {brand.logo ? <img src={brand.logo} alt="" /> : null}
      <strong>{brand.name}</strong>
      <small>{t("with LifeSmart")}</small>
    </p>
  );
}

/** Links between these pages keep where the person was heading. */
function withRedirect(path: string, ctx: AuthContext) {
  const home = new URL("/", ctx.site.origin).toString();
  if (!ctx.redirect || ctx.redirect === home) return path;
  return `${path}?redirect=${encodeURIComponent(ctx.redirect)}`;
}

export function Heading(props: { title: string; children?: Child }) {
  return (
    <div>
      <h1>{props.title}</h1>
      {props.children ? <p>{props.children}</p> : null}
    </div>
  );
}

export function AuthForm(
  props: PropsWithChildren<{
    name: string;
    submit: string;
    attrs?: Record<string, string>;
    hidden?: boolean;
  }>,
) {
  return (
    <form
      class="form"
      hidden={props.hidden}
      method="post"
      novalidate
      data-form={props.name}
      {...props.attrs}
    >
      <FormError />
      {props.children}
      <Button type="submit" variant="primary" block>
        {props.submit}
      </Button>
    </form>
  );
}

function GoogleButton(props: { children: string; next?: string }) {
  return (
    <Button
      block
      icon="google"
      attrs={{ "data-google": true, "data-way": "google", "data-next": props.next }}
    >
      {props.children}
    </Button>
  );
}

const NewPassword = (props: { label?: string; name?: string }) => (
  <Field
    name={props.name ?? "password"}
    label={props.label ?? t("Password")}
    type="password"
    autocomplete="new-password"
    required
    maxlength={128}
    hint={t`${PASSWORD_MIN} or more characters. Three or four unrelated words work well.`}
    attrs={{ "data-meter": "", "data-min": PASSWORD_MIN }}
  />
);

function Agree({ site }: { site: Site }) {
  const link = (href: string, label: string) => (
    <a href={href} target="_blank" rel="noopener">
      {label}
    </a>
  );
  return (
    <div class="field" data-field="consent">
      <Checkbox
        name="consent"
        label={
          <>
            {t`I agree to the ${link(site.privacyUrl, t("privacy policy"))}`}
            {site.termsUrl ? <> {t`and ${link(site.termsUrl, t("terms of use"))}`}</> : null}.
          </>
        }
        attrs={{ required: true, "aria-describedby": "f-consent-error" }}
      />
      <p class="field-error" id="f-consent-error" hidden />
    </div>
  );
}

const going = (ctx: AuthContext, otherwise: string) =>
  ctx.appName ? t`to continue to ${ctx.appName}` : otherwise;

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
          {ctx.google && others ? <GoogleButton>{t("Continue with Google")}</GoogleButton> : null}
          {opts.own ? null : (
            <a
              class="btn btn-block"
              href={withRedirect("/sign-in/organisation", ctx)}
              data-keep-query
            >
              <Icon name="building" />
              <span class="btn-label">{t("Sign in with your organisation")}</span>
            </a>
          )}
          {ctx.password === false || !others ? null : (
            <p class="divider">{t("or use your email")}</p>
          )}
        </div>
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
          {ctx.mail ? (
            <p>
              <a href={withRedirect("/forgot-password", ctx)}>{t("Forgot your password?")}</a>
            </p>
          ) : null}
        </AuthForm>
      </div>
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

export function organisationSignInPage(ctx: AuthContext) {
  return (
    <AuthPage
      ctx={ctx}
      meta={{
        title: t("Sign in with your organisation"),
        description: t("Use the account your school or company gave you."),
      }}
    >
      <div class="auth-card">
        <Heading title={t("Sign in with your organisation")}>
          {t("We will send you to your school or company to sign in, then bring you back.")}
        </Heading>
        <AuthForm name="organisation" submit={t("Continue")}>
          <Field
            name="email"
            label={t("Work or school email")}
            type="email"
            required
            autocomplete="email"
            attrs={{ autofocus: true }}
          />
        </AuthForm>
      </div>
      <p class="center">
        <a href={withRedirect("/sign-in", ctx)} data-keep-query>
          {t("Sign in another way")}
        </a>
      </p>
    </AuthPage>
  );
}

export function signUpPage(ctx: AuthContext) {
  return (
    <AuthPage
      ctx={ctx}
      meta={{
        title: t("Create your account"),
        description: t("Create your LifeSmart account. Most people join with an invitation."),
        index: true,
      }}
    >
      <div class="auth-card">
        <Heading title={t("Create your account")}>
          {going(ctx, t("One account for every LifeSmart tool."))}
        </Heading>
        {ctx.inviteOnly ? (
          <Note>
            {t(
              "LifeSmart accounts are by invitation. If you have one, open the link in that email instead. You can also join with a work or school address that LifeSmart recognises.",
            )}
          </Note>
        ) : null}
        {ctx.google ? (
          <div class="stack">
            <GoogleButton>{t("Sign up with Google")}</GoogleButton>
            <p class="divider">{t("or use your email")}</p>
          </div>
        ) : null}
        <AuthForm name="sign-up" submit={t("Create account")}>
          <Field name="name" label={t("Full name")} required maxlength={120} autocomplete="name" />
          <Field
            name="email"
            label={t("Email")}
            type="email"
            required
            autocomplete="email"
            hint={t("We will send a link to confirm it.")}
          />
          <NewPassword />
          <Agree site={ctx.site} />
        </AuthForm>
      </div>
      <p class="center">{t`Already have an account? ${(
        <a href={withRedirect("/sign-in", ctx)} data-keep-query>
          {t("Sign in")}
        </a>
      )}`}</p>
    </AuthPage>
  );
}

export function invitePage(
  ctx: AuthContext,
  invite: { token: string; email: string; name?: string | null; organisation?: string | null },
) {
  const joining = invite.organisation ?? "LifeSmart";
  return (
    <AuthPage
      ctx={ctx}
      meta={{
        title: t("Set up your account"),
        description: t("Set up your LifeSmart account from an invitation."),
      }}
    >
      <div class="auth-card">
        <Heading title={t`Join ${joining}`}>
          {t("Choose a password and your account is ready to use.")}
        </Heading>
        {ctx.google ? (
          <div class="stack">
            <GoogleButton next="/?welcome=1">{t("Continue with Google")}</GoogleButton>
            <p class="hint center">{t`Use the Google account for ${invite.email}.`}</p>
            <p class="divider">{t("or choose a password")}</p>
          </div>
        ) : null}
        <AuthForm
          name="sign-up"
          submit={t("Create account")}
          attrs={{ "data-token": invite.token }}
        >
          <Field
            name="email"
            label={t("Email")}
            type="email"
            readonly
            value={invite.email}
            autocomplete="username"
            hint={t("Your invitation is for this address.")}
          />
          <Field
            name="name"
            label={t("Full name")}
            required
            maxlength={120}
            autocomplete="name"
            value={invite.name}
          />
          <NewPassword />
          <Agree site={ctx.site} />
        </AuthForm>
      </div>
    </AuthPage>
  );
}

export function checkEmailPage(ctx: AuthContext, email: string) {
  return (
    <AuthPage
      ctx={ctx}
      meta={{
        title: t("Check your email"),
        description: t("Check your email to continue with your LifeSmart account."),
      }}
    >
      <div class="auth-card" data-step="first">
        <Heading
          title={t("Check your email")}
        >{t`We sent a link to ${(<strong>{email || t("your email address")}</strong>)}. Open it to confirm the address is yours. It works for 24 hours.`}</Heading>
        <div class="cluster">
          <Button
            href="https://mail.google.com"
            attrs={{ target: "_blank", rel: "noopener noreferrer" }}
          >
            {t("Open Gmail")}
          </Button>
          <Button
            href="https://outlook.office.com/mail"
            attrs={{ target: "_blank", rel: "noopener noreferrer" }}
          >
            {t("Open Outlook")}
          </Button>
        </div>
        <p class="muted">
          {t(
            "Nothing after a minute or two? Look in your spam or junk folder, then send it again.",
          )}
        </p>
        {email ? (
          <>
            <Button block attrs={{ "data-resend": email }}>
              {t("Send the email again")}
            </Button>
            <p role="status" data-resend-status />
          </>
        ) : (
          <AuthForm name="confirm-email" submit={t("Send the email again")}>
            <Field name="email" label={t("Email")} type="email" required autocomplete="email" />
          </AuthForm>
        )}
        <Button variant={email ? "primary" : undefined} block href={ctx.redirect || "/"}>
          {ctx.appName ? t`Continue to ${ctx.appName}` : t("Continue for now")}
        </Button>
        <p class="hint center">{t("Some tools only work once your email is confirmed.")}</p>
      </div>
      {email ? null : (
        <div class="auth-card" data-step="second" tabindex={-1} hidden>
          <Heading title={t("Check your email")}>
            {t(
              "If that address still needs confirming, a link is on its way. It works for 24 hours.",
            )}
          </Heading>
          <p class="muted">{t("Nothing after a few minutes? Look in your spam or junk folder.")}</p>
        </div>
      )}
      <p class="center">{t`Wrong address? ${(<a href={withRedirect("/sign-up", ctx)}>{t("Use a different email")}</a>)}`}</p>
    </AuthPage>
  );
}

export function forgotPage(ctx: AuthContext) {
  return (
    <AuthPage
      ctx={ctx}
      meta={{
        title: t("Reset your password"),
        description: t("Reset the password for your LifeSmart account."),
        index: true,
      }}
    >
      <div class="auth-card" data-step="first">
        <Heading title={t("Reset your password")}>
          {t("Enter your email and we will send you a link to choose a new one.")}
        </Heading>
        <AuthForm name="forgot" submit={t("Email me a link")}>
          <Field name="email" label={t("Email")} type="email" required autocomplete="username" />
        </AuthForm>
      </div>
      <div class="auth-card" data-step="second" tabindex={-1} hidden>
        <Heading title={t("Check your email")}>
          {t(
            "If that address has a LifeSmart account, a link is on its way. It works for one hour.",
          )}
        </Heading>
        <p class="muted">{t("Nothing after a few minutes? Look in your spam or junk folder.")}</p>
      </div>
      <p class="center">
        <a href={withRedirect("/sign-in", ctx)}>{t("Back to sign in")}</a>
      </p>
    </AuthPage>
  );
}

export function resetPage(ctx: AuthContext, token: string) {
  const meta = {
    title: t("Choose a new password"),
    description: t("Choose a new password for your LifeSmart account."),
  };
  if (!token) {
    return (
      <AuthPage ctx={ctx} meta={meta}>
        <div class="auth-card">
          <Heading title={t("That link has expired")}>
            {t("Reset links work once, for one hour. Ask for a new one and use it straight away.")}
          </Heading>
          <Button variant="primary" block href={withRedirect("/forgot-password", ctx)}>
            {t("Send a new link")}
          </Button>
        </div>
      </AuthPage>
    );
  }
  return (
    <AuthPage ctx={ctx} meta={meta}>
      <div class="auth-card">
        <Heading title={t("Choose a new password")}>
          {t("Every device signed in to your account will be signed out.")}
        </Heading>
        <AuthForm name="reset" submit={t("Save password")} attrs={{ "data-token": token }}>
          <NewPassword label={t("New password")} />
        </AuthForm>
      </div>
    </AuthPage>
  );
}

export function consentPage(
  ctx: AuthContext,
  app: { name: string | null; icon: string | null; email?: string },
) {
  const name = app.name ?? t("Unknown app");
  return (
    <AuthPage
      ctx={ctx}
      meta={{
        title: app.name ? t`Allow ${app.name}` : t("Allow access"),
        description: t("Allow an app to access your LifeSmart account."),
      }}
    >
      <div class="auth-card">
        <span class="app-icon" aria-hidden="true">
          {(app.icon ?? name).slice(0, 2)}
        </span>
        <Heading title={t`${name} wants to sign you in`}>
          {app.email ? (
            <>{t`Signing in as ${(<strong>{app.email}</strong>)}. ${(<a href="/sign-out">{t("Not you?")}</a>)}`}</>
          ) : (
            t("You need to be signed in to answer.")
          )}
        </Heading>
        {app.name ? null : (
          <Note tone="warn">
            {t("We do not recognise this app. Only continue if you started this sign-in yourself.")}
          </Note>
        )}
        <div>
          <h2>{t("It will see")}</h2>
          <ul class="rows">
            <li class="row">
              <Icon name="user" /> {t("Your name, so it can greet you")}
            </li>
            <li class="row">
              <Icon name="mail" /> {t("Your email address, so it can match your account")}
            </li>
            <li class="row">
              <Icon name="access" /> {t("Your role, so it can show the right tools")}
            </li>
          </ul>
        </div>
        <p class="muted">{t("It cannot see your password or change your account.")}</p>
        {app.email ? (
          <div class="stack stack-sm">
            <Button variant="primary" block attrs={{ "data-consent": "allow" }}>
              {t("Allow")}
            </Button>
            <Button block attrs={{ "data-consent": "deny" }}>
              {t("Cancel")}
            </Button>
          </div>
        ) : (
          <Button variant="primary" block href="/sign-in" attrs={{ "data-keep-query": true }}>
            {t("Sign in first")}
          </Button>
        )}
        <p class="field-error" role="alert" data-consent-error hidden />
      </div>
    </AuthPage>
  );
}

export function signOutPage(ctx: AuthContext, returning: boolean) {
  return (
    <AuthPage
      ctx={ctx}
      meta={{ title: t("Sign out"), description: t("Signing you out of your LifeSmart account.") }}
    >
      <div
        class="auth-card"
        data-step="first"
        data-sign-out={returning ? "return" : "stay"}
        role="status"
      >
        <Heading title={t("Signing you out")}>{t("This only takes a moment.")}</Heading>
      </div>
      <div class="auth-card" data-step="failed" tabindex={-1} hidden>
        <Heading title={t("You are still signed in")}>
          {t("We could not reach LifeSmart to sign you out. Check your connection and try again.")}
        </Heading>
        <Button variant="primary" block href="/sign-out">
          {t("Try again")}
        </Button>
      </div>
      <div class="auth-card" data-step="second" tabindex={-1} hidden>
        <Heading title={t("You are signed out")}>
          {t("This browser has left every LifeSmart tool. Other devices are still signed in.")}
        </Heading>
        <Button variant="primary" block href="/sign-in">
          {t("Sign in again")}
        </Button>
        <p class="hint center">
          {t("To sign out everywhere, sign in and open Security, then Devices.")}
        </p>
      </div>
    </AuthPage>
  );
}

export function errorPage(
  ctx: AuthContext,
  copy: AuthErrorCopy,
  opts: { token?: string; reference?: string } = {},
) {
  return (
    <AuthPage
      ctx={ctx}
      meta={{ title: copy.title, description: copy.body.replace(/\s+/g, " ").slice(0, 200) }}
    >
      <div class="auth-card">
        <div data-step="first" class="stack">
          <Heading title={copy.title}>{copy.body}</Heading>
          {copy.showInviteRequest ? (
            <AuthForm
              name="invite-request"
              submit={t("Ask for a new invite")}
              attrs={opts.token ? { "data-token": opts.token } : {}}
            >
              <Field
                name="email"
                label={t("Your email")}
                type="email"
                required
                autocomplete="email"
                hint={t("We will tell the person who can invite you.")}
              />
            </AuthForm>
          ) : null}
        </div>
        {copy.showInviteRequest ? (
          <div data-step="second" tabindex={-1} hidden>
            <EmptyState
              icon="check"
              title={t("We have passed this on")}
              text={t("If someone can invite you, a new link will arrive at that address.")}
            />
          </div>
        ) : null}
        {copy.action ? (
          <Button variant="primary" block href={copy.action.href}>
            {copy.action.label}
          </Button>
        ) : null}
        {copy.secondary ? (
          <p class="center">
            <a href={copy.secondary.href}>{copy.secondary.label}</a>
          </p>
        ) : null}
        {opts.reference ? (
          <p class="hint center">{t`Reference for support: ${(<code>{opts.reference}</code>)}`}</p>
        ) : null}
      </div>
      {copy.secondary?.href === HELP_URL || copy.action?.href === HELP_URL ? null : (
        <p class="center">{t`Still stuck? ${(<a href={HELP_URL}>{t("Contact LifeSmart")}</a>)}`}</p>
      )}
    </AuthPage>
  );
}

/** One question from a link in an email. The answer is a button, so opening it is harmless. */
export function linkPage(
  ctx: AuthContext,
  page: {
    title: string;
    text: string;
    path: string;
    token: string;
    button: string;
    done: { title: string; text: string; href: string; label: string };
  },
) {
  return (
    <AuthPage ctx={ctx} meta={{ title: page.title, description: page.title }}>
      <div class="auth-card" data-before>
        <Heading title={page.title}>{page.text}</Heading>
        <AuthForm
          name="link"
          submit={page.button}
          attrs={{ "data-path": page.path, "data-token": page.token }}
        >
          {null}
        </AuthForm>
      </div>
      <div class="auth-card" data-after hidden>
        <Heading title={page.done.title}>{page.done.text}</Heading>
        <Button href={page.done.href} variant="primary" block>
          {page.done.label}
        </Button>
      </div>
    </AuthPage>
  );
}

export function recoverPage(ctx: AuthContext) {
  return (
    <AuthPage
      ctx={ctx}
      meta={{
        title: t("Recover your account"),
        description: t("Get back into LifeSmart without your phone or backup codes."),
      }}
    >
      <div class="auth-card" data-before>
        <Heading
          title={t("Recover your account")}
        >{t`For when you have lost your phone, passkey and backup codes. If you only forgot your password, ${(<a href="/forgot-password">{t("reset it")}</a>)} instead.`}</Heading>
        <AuthForm
          name="link"
          submit={t("Email me a link")}
          attrs={{ "data-path": "/api/recovery" }}
        >
          <Field name="email" label={t("Email")} type="email" autocomplete="username" required />
        </AuthForm>
        <p class="hint">
          {t(
            "There is a 24 hour wait before anything changes, and we tell every address on the account. That keeps other people from doing this to you.",
          )}
        </p>
      </div>
      <div class="auth-card" data-after hidden>
        <Heading title={t("Check your email")}>
          {t(
            "If that address has a LifeSmart account, a link is on its way. It works for one hour.",
          )}
        </Heading>
        <Button href="/sign-in" block>
          {t("Back to sign in")}
        </Button>
      </div>
    </AuthPage>
  );
}

export function recoverStartPage(ctx: AuthContext, opts: { token: string; readyAt: Date | null }) {
  const { token, readyAt } = opts;
  if (!readyAt) {
    return linkPage(ctx, {
      title: t("Start account recovery"),
      text: t(
        "In 24 hours you can remove two-step sign-in and passkeys, then choose a new password. Until then you or anyone on the account can stop it.",
      ),
      path: "/api/recovery/start",
      token,
      button: t("Start the 24 hour wait"),
      done: {
        title: t("The wait has started"),
        text: t("Keep the email. Open the same link again after 24 hours to finish."),
        href: "/sign-in",
        label: t("Back to sign in"),
      },
    });
  }
  if (readyAt.getTime() > Date.now()) {
    return (
      <AuthPage
        ctx={ctx}
        meta={{ title: t("Recovery is waiting"), description: t("Account recovery is waiting.") }}
      >
        <div class="auth-card">
          <Heading
            title={t("Not quite yet")}
          >{t`You can finish from ${ukDay(readyAt)} at ${ukTime(readyAt)}. Open the link in your email again then.`}</Heading>
          <Button href="/sign-in" block>
            {t("Back to sign in")}
          </Button>
        </div>
      </AuthPage>
    );
  }
  return linkPage(ctx, {
    title: t("Finish recovering your account"),
    text: t(
      "This removes two-step sign-in and every passkey, and signs out every device. We then email you a link to choose a new password.",
    ),
    path: "/api/recovery/finish",
    token,
    button: t("Finish recovery"),
    done: {
      title: t("Almost there"),
      text: t(
        "Check your inbox for a link to choose a new password. Then add a passkey, so this does not happen again.",
      ),
      href: "/sign-in",
      label: t("Sign in"),
    },
  });
}

/** An invitation to an organisation, for someone who already has a LifeSmart account. */
export function joinPage(
  ctx: AuthContext,
  invite: { token: string; email: string; organisation: string; signedInAs: string | null },
) {
  const here = `/invite/accept?token=${encodeURIComponent(invite.token)}`;
  const right = invite.signedInAs?.toLowerCase() === invite.email.toLowerCase();
  return (
    <AuthPage
      ctx={ctx}
      meta={{ title: t`Join ${invite.organisation}`, description: t("Accept your invitation.") }}
    >
      <div class="auth-card">
        <Heading title={t`Join ${invite.organisation}`}>
          {right
            ? t`You will join as ${invite.email}. Your other organisations and apps stay as they are.`
            : invite.signedInAs
              ? t`This invitation is for ${invite.email}, but you are signed in as ${invite.signedInAs}.`
              : t`You already have a LifeSmart account for ${invite.email}. Sign in to accept.`}
        </Heading>
        {right ? (
          <AuthForm
            name="link"
            submit={t`Join ${invite.organisation}`}
            attrs={{
              "data-path": "/api/me/invites/accept",
              "data-token": invite.token,
              "data-next": "/",
            }}
          >
            {null}
          </AuthForm>
        ) : (
          <Button
            variant="primary"
            block
            href={
              invite.signedInAs
                ? `/sign-out?redirect=${encodeURIComponent(here)}`
                : `/sign-in?redirect=${encodeURIComponent(here)}`
            }
          >
            {invite.signedInAs ? t("Use a different account") : t("Sign in")}
          </Button>
        )}
      </div>
    </AuthPage>
  );
}
