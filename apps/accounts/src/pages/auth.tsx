import type { Child, PropsWithChildren } from "hono/jsx";
import type { AuthErrorCopy } from "../error-copy";
import { TRUST_DAYS } from "../mfa";
import { noticesFor } from "../platform";
import { PASSWORD_MIN } from "../passwords";
import type { DocumentProps, Site } from "../ui/document";
import { Document, FooterLinks, HELP_URL, Wordmark } from "../ui/document";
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

function AuthPage(props: PropsWithChildren<{ ctx: AuthContext; meta: Meta }>) {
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
        </header>
        <main class="auth-main" id="main" tabindex={-1}>
          {props.children}
        </main>
        <footer class="auth-foot">
          <FooterLinks site={props.ctx.site} />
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
      <small>with LifeSmart</small>
    </p>
  );
}

/** Links between these pages keep where the person was heading. */
function withRedirect(path: string, ctx: AuthContext) {
  const home = new URL("/", ctx.site.origin).toString();
  if (!ctx.redirect || ctx.redirect === home) return path;
  return `${path}?redirect=${encodeURIComponent(ctx.redirect)}`;
}

function Heading(props: { title: string; children?: Child }) {
  return (
    <div>
      <h1>{props.title}</h1>
      {props.children ? <p>{props.children}</p> : null}
    </div>
  );
}

function AuthForm(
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
    label={props.label ?? "Password"}
    type="password"
    autocomplete="new-password"
    required
    maxlength={128}
    hint={`${PASSWORD_MIN} or more characters. Three or four unrelated words work well.`}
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
            I agree to the {link(site.privacyUrl, "privacy policy")}
            {site.termsUrl ? <> and {link(site.termsUrl, "terms of use")}</> : null}.
          </>
        }
        attrs={{ required: true, "aria-describedby": "f-consent-error" }}
      />
      <p class="field-error" id="f-consent-error" hidden />
    </div>
  );
}

const going = (ctx: AuthContext, otherwise: string) =>
  ctx.appName ? `to continue to ${ctx.appName}` : otherwise;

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
        title: "Sign in",
        description: "Sign in to your LifeSmart account to use every LifeSmart tool.",
        index: true,
      }}
    >
      {opts.notice ? (
        <Note tone="ok" role="status">
          {opts.notice}
        </Note>
      ) : null}
      <div class="auth-card" data-step="first">
        <Heading title={ctx.brand ? `Sign in to ${ctx.brand.name}` : "Sign in"}>
          {going(ctx, "One account for every LifeSmart tool.")}
        </Heading>
        <div class="stack" data-other-ways>
          {opts.own ? (
            <Button variant="primary" block icon="building" attrs={{ "data-sso": opts.own.id }}>
              {`Continue with ${ctx.brand?.name ?? "your organisation"}`}
            </Button>
          ) : null}
          <Button block icon="fingerprint" attrs={{ "data-passkey": true, "data-way": "passkey" }}>
            Sign in with a passkey
          </Button>
          {ctx.google && others ? <GoogleButton>Continue with Google</GoogleButton> : null}
          {opts.own ? null : (
            <a
              class="btn btn-block"
              href={withRedirect("/sign-in/organisation", ctx)}
              data-keep-query
            >
              <Icon name="building" />
              <span class="btn-label">Sign in with your organisation</span>
            </a>
          )}
          {ctx.password === false || !others ? null : <p class="divider">or use your email</p>}
        </div>
        <AuthForm name="sign-in" submit="Sign in" hidden={ctx.password === false || !others}>
          <Field
            name="email"
            label="Email"
            type="email"
            required
            value={opts.email}
            autocomplete="username webauthn"
          />
          <Field
            name="password"
            label="Password"
            type="password"
            required
            maxlength={128}
            autocomplete="current-password"
          />
          {ctx.mail ? (
            <p>
              <a href={withRedirect("/forgot-password", ctx)}>Forgot your password?</a>
            </p>
          ) : null}
        </AuthForm>
      </div>
      <div class="auth-card" data-step="second" hidden>
        <Heading title="Check it is you">
          Your account has two-step sign-in, so we need a code as well.
        </Heading>
        <AuthForm name="second-step" submit="Sign in">
          <Field
            name="code"
            label="Code from your authenticator app"
            required
            maxlength={16}
            inputmode="numeric"
            autocomplete="one-time-code"
          />
          <Checkbox
            name="trustDevice"
            label={`Do not ask again on this device for ${TRUST_DAYS} days`}
            hint="Only on a device nobody else uses. Some staff roles are always asked."
          />
          <button class="link-btn" type="button" data-backup-toggle>
            Use a backup code
          </button>
          <p class="hint">
            Lost both? <a href="/recover">Recover your account</a>.
          </p>
        </AuthForm>
      </div>
      {others ? (
        <p class="center">
          New to LifeSmart?{" "}
          <a href={withRedirect("/sign-up", ctx)} data-keep-query>
            Create an account
          </a>
        </p>
      ) : (
        <p class="center">
          <a href={withRedirect("/sign-in", ctx)}>Owners can sign in another way</a>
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
        title: "Sign in with your organisation",
        description: "Use the account your school or company gave you.",
      }}
    >
      <div class="auth-card">
        <Heading title="Sign in with your organisation">
          We will send you to your school or company to sign in, then bring you back.
        </Heading>
        <AuthForm name="organisation" submit="Continue">
          <Field
            name="email"
            label="Work or school email"
            type="email"
            required
            autocomplete="email"
            attrs={{ autofocus: true }}
          />
        </AuthForm>
      </div>
      <p class="center">
        <a href={withRedirect("/sign-in", ctx)} data-keep-query>
          Sign in another way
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
        title: "Create your account",
        description: "Create your LifeSmart account. Most people join with an invitation.",
        index: true,
      }}
    >
      <div class="auth-card">
        <Heading title="Create your account">
          {going(ctx, "One account for every LifeSmart tool.")}
        </Heading>
        {ctx.inviteOnly ? (
          <Note>
            LifeSmart accounts are by invitation. If you have one, open the link in that email
            instead. You can also join with a work or school address that LifeSmart recognises.
          </Note>
        ) : null}
        {ctx.google ? (
          <div class="stack">
            <GoogleButton>Sign up with Google</GoogleButton>
            <p class="divider">or use your email</p>
          </div>
        ) : null}
        <AuthForm name="sign-up" submit="Create account">
          <Field name="name" label="Full name" required maxlength={120} autocomplete="name" />
          <Field
            name="email"
            label="Email"
            type="email"
            required
            autocomplete="email"
            hint="We will send a link to confirm it."
          />
          <NewPassword />
          <Agree site={ctx.site} />
        </AuthForm>
      </div>
      <p class="center">
        Already have an account?{" "}
        <a href={withRedirect("/sign-in", ctx)} data-keep-query>
          Sign in
        </a>
      </p>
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
        title: "Set up your account",
        description: "Set up your LifeSmart account from an invitation.",
      }}
    >
      <div class="auth-card">
        <Heading title={`Join ${joining}`}>
          Choose a password and your account is ready to use.
        </Heading>
        {ctx.google ? (
          <div class="stack">
            <GoogleButton next="/?welcome=1">Continue with Google</GoogleButton>
            <p class="hint center">Use the Google account for {invite.email}.</p>
            <p class="divider">or choose a password</p>
          </div>
        ) : null}
        <AuthForm name="sign-up" submit="Create account" attrs={{ "data-token": invite.token }}>
          <Field
            name="email"
            label="Email"
            type="email"
            readonly
            value={invite.email}
            autocomplete="username"
            hint="Your invitation is for this address."
          />
          <Field
            name="name"
            label="Full name"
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
        title: "Check your email",
        description: "Check your email to continue with your LifeSmart account.",
      }}
    >
      <div class="auth-card">
        <Heading title="Check your email">
          We sent a link to <strong>{email || "your email address"}</strong>. Open it to confirm the
          address is yours. It works for 24 hours.
        </Heading>
        <div class="cluster">
          <Button
            href="https://mail.google.com"
            attrs={{ target: "_blank", rel: "noopener noreferrer" }}
          >
            Open Gmail
          </Button>
          <Button
            href="https://outlook.office.com/mail"
            attrs={{ target: "_blank", rel: "noopener noreferrer" }}
          >
            Open Outlook
          </Button>
        </div>
        <p class="muted">
          Nothing after a minute or two? Look in your spam or junk folder, then send it again.
        </p>
        {email ? (
          <>
            <Button block attrs={{ "data-resend": email }}>
              Send the email again
            </Button>
            <p role="status" data-resend-status />
          </>
        ) : null}
        <Button variant="primary" block href={ctx.redirect || "/"}>
          {ctx.appName ? `Continue to ${ctx.appName}` : "Continue for now"}
        </Button>
        <p class="hint center">Some tools only work once your email is confirmed.</p>
      </div>
      <p class="center">
        Wrong address? <a href={withRedirect("/sign-up", ctx)}>Use a different email</a>
      </p>
    </AuthPage>
  );
}

export function forgotPage(ctx: AuthContext) {
  return (
    <AuthPage
      ctx={ctx}
      meta={{
        title: "Reset your password",
        description: "Reset the password for your LifeSmart account.",
        index: true,
      }}
    >
      <div class="auth-card" data-step="first">
        <Heading title="Reset your password">
          Enter your email and we will send you a link to choose a new one.
        </Heading>
        <AuthForm name="forgot" submit="Email me a link">
          <Field name="email" label="Email" type="email" required autocomplete="username" />
        </AuthForm>
      </div>
      <div class="auth-card" data-step="second" tabindex={-1} hidden>
        <Heading title="Check your email">
          If that address has a LifeSmart account, a link is on its way. It works for one hour.
        </Heading>
        <p class="muted">Nothing after a few minutes? Look in your spam or junk folder.</p>
      </div>
      <p class="center">
        <a href={withRedirect("/sign-in", ctx)}>Back to sign in</a>
      </p>
    </AuthPage>
  );
}

export function resetPage(ctx: AuthContext, token: string) {
  const meta = {
    title: "Choose a new password",
    description: "Choose a new password for your LifeSmart account.",
  };
  if (!token) {
    return (
      <AuthPage ctx={ctx} meta={meta}>
        <div class="auth-card">
          <Heading title="That link has expired">
            Reset links work once, for one hour. Ask for a new one and use it straight away.
          </Heading>
          <Button variant="primary" block href={withRedirect("/forgot-password", ctx)}>
            Send a new link
          </Button>
        </div>
      </AuthPage>
    );
  }
  return (
    <AuthPage ctx={ctx} meta={meta}>
      <div class="auth-card">
        <Heading title="Choose a new password">
          Every device signed in to your account will be signed out.
        </Heading>
        <AuthForm name="reset" submit="Save password" attrs={{ "data-token": token }}>
          <NewPassword label="New password" />
        </AuthForm>
      </div>
    </AuthPage>
  );
}

export function consentPage(
  ctx: AuthContext,
  app: { name: string | null; icon: string | null; email?: string },
) {
  const name = app.name ?? "Unknown app";
  return (
    <AuthPage
      ctx={ctx}
      meta={{
        title: app.name ? `Allow ${app.name}` : "Allow access",
        description: "Allow an app to access your LifeSmart account.",
      }}
    >
      <div class="auth-card">
        <span class="app-icon" aria-hidden="true">
          {(app.icon ?? name).slice(0, 2)}
        </span>
        <Heading title={`${name} wants to sign you in`}>
          {app.email ? (
            <>
              Signing in as <strong>{app.email}</strong>. <a href="/sign-out">Not you?</a>
            </>
          ) : (
            "You need to be signed in to answer."
          )}
        </Heading>
        {app.name ? null : (
          <Note tone="warn">
            We do not recognise this app. Only continue if you started this sign-in yourself.
          </Note>
        )}
        <div>
          <h2>It will see</h2>
          <ul class="rows">
            <li class="row">
              <Icon name="user" /> Your name, so it can greet you
            </li>
            <li class="row">
              <Icon name="mail" /> Your email address, so it can match your account
            </li>
            <li class="row">
              <Icon name="access" /> Your role, so it can show the right tools
            </li>
          </ul>
        </div>
        <p class="muted">It cannot see your password or change your account.</p>
        {app.email ? (
          <div class="stack stack-sm">
            <Button variant="primary" block attrs={{ "data-consent": "allow" }}>
              Allow
            </Button>
            <Button block attrs={{ "data-consent": "deny" }}>
              Cancel
            </Button>
          </div>
        ) : (
          <Button variant="primary" block href="/sign-in" attrs={{ "data-keep-query": true }}>
            Sign in first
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
      meta={{ title: "Sign out", description: "Signing you out of your LifeSmart account." }}
    >
      <div
        class="auth-card"
        data-step="first"
        data-sign-out={returning ? "return" : "stay"}
        role="status"
      >
        <Heading title="Signing you out">This only takes a moment.</Heading>
      </div>
      <div class="auth-card" data-step="failed" tabindex={-1} hidden>
        <Heading title="You are still signed in">
          We could not reach LifeSmart to sign you out. Check your connection and try again.
        </Heading>
        <Button variant="primary" block href="/sign-out">
          Try again
        </Button>
      </div>
      <div class="auth-card" data-step="second" tabindex={-1} hidden>
        <Heading title="You are signed out">
          This browser has left every LifeSmart tool. Other devices are still signed in.
        </Heading>
        <Button variant="primary" block href="/sign-in">
          Sign in again
        </Button>
        <p class="hint center">To sign out everywhere, sign in and open Security, then Devices.</p>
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
              submit="Ask for a new invite"
              attrs={opts.token ? { "data-token": opts.token } : {}}
            >
              <Field
                name="email"
                label="Your email"
                type="email"
                required
                autocomplete="email"
                hint="We will tell the person who can invite you."
              />
            </AuthForm>
          ) : null}
        </div>
        {copy.showInviteRequest ? (
          <div data-step="second" tabindex={-1} hidden>
            <EmptyState
              icon="check"
              title="We have passed this on"
              text="If someone can invite you, a new link will arrive at that address."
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
          <p class="hint center">
            Reference for support: <code>{opts.reference}</code>
          </p>
        ) : null}
      </div>
      {copy.secondary?.href === HELP_URL || copy.action?.href === HELP_URL ? null : (
        <p class="center">
          Still stuck? <a href={HELP_URL}>Contact LifeSmart</a>
        </p>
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
        title: "Recover your account",
        description: "Get back into LifeSmart without your phone or backup codes.",
      }}
    >
      <div class="auth-card" data-before>
        <Heading title="Recover your account">
          For when you have lost your phone, passkey and backup codes. If you only forgot your
          password, <a href="/forgot-password">reset it</a> instead.
        </Heading>
        <AuthForm name="link" submit="Email me a link" attrs={{ "data-path": "/api/recovery" }}>
          <Field name="email" label="Email" type="email" autocomplete="username" required />
        </AuthForm>
        <p class="hint">
          There is a 24 hour wait before anything changes, and we tell every address on the account.
          That keeps other people from doing this to you.
        </p>
      </div>
      <div class="auth-card" data-after hidden>
        <Heading title="Check your email">
          If that address has a LifeSmart account, a link is on its way. It works for one hour.
        </Heading>
        <Button href="/sign-in" block>
          Back to sign in
        </Button>
      </div>
    </AuthPage>
  );
}

export function recoverStartPage(ctx: AuthContext, opts: { token: string; readyAt: Date | null }) {
  const { token, readyAt } = opts;
  if (!readyAt) {
    return linkPage(ctx, {
      title: "Start account recovery",
      text: "In 24 hours you can remove two-step sign-in and passkeys, then choose a new password. Until then you or anyone on the account can stop it.",
      path: "/api/recovery/start",
      token,
      button: "Start the 24 hour wait",
      done: {
        title: "The wait has started",
        text: "Keep the email. Open the same link again after 24 hours to finish.",
        href: "/sign-in",
        label: "Back to sign in",
      },
    });
  }
  if (readyAt.getTime() > Date.now()) {
    return (
      <AuthPage
        ctx={ctx}
        meta={{ title: "Recovery is waiting", description: "Account recovery is waiting." }}
      >
        <div class="auth-card">
          <Heading title="Not quite yet">
            You can finish from {ukDay(readyAt)} at {ukTime(readyAt)}. Open the link in your email
            again then.
          </Heading>
          <Button href="/sign-in" block>
            Back to sign in
          </Button>
        </div>
      </AuthPage>
    );
  }
  return linkPage(ctx, {
    title: "Finish recovering your account",
    text: "This removes two-step sign-in and every passkey, and signs out every device. We then email you a link to choose a new password.",
    path: "/api/recovery/finish",
    token,
    button: "Finish recovery",
    done: {
      title: "Almost there",
      text: "Check your inbox for a link to choose a new password. Then add a passkey, so this does not happen again.",
      href: "/sign-in",
      label: "Sign in",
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
      meta={{ title: `Join ${invite.organisation}`, description: "Accept your invitation." }}
    >
      <div class="auth-card">
        <Heading title={`Join ${invite.organisation}`}>
          {right
            ? `You will join as ${invite.email}. Your other organisations and apps stay as they are.`
            : invite.signedInAs
              ? `This invitation is for ${invite.email}, but you are signed in as ${invite.signedInAs}.`
              : `You already have a LifeSmart account for ${invite.email}. Sign in to accept.`}
        </Heading>
        {right ? (
          <AuthForm
            name="link"
            submit={`Join ${invite.organisation}`}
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
            {invite.signedInAs ? "Use a different account" : "Sign in"}
          </Button>
        )}
      </div>
    </AuthPage>
  );
}
