import { type Language, language, LANGUAGES, languageTag, messagesFor, t } from "../i18n";
import { raw } from "hono/html";
import { CLIENT_MESSAGES } from "../generated/client-messages";
import type { PropsWithChildren } from "hono/jsx";
import { CLIENT_ASSETS } from "../generated/client";
import type { ThemePreference } from "../staff";
import type { Notice } from "../platform";
import { accentPath } from "../orgs/brand";
import { BAR_COLOURS } from "../theme";
import { Icon } from "./icons";

/** Things about this deployment that every page needs. */
export interface Site {
  /** Public origin, for canonical and Open Graph URLs. */
  origin: string;
  /** Path without the query string. */
  path: string;
  /** The path with its query string: where changing language comes back to. */
  here: string;
  /** Languages to choose from. */
  languages: Language[];
  /** Light or dark, as chosen in this browser. */
  theme?: ThemePreference;
  privacyUrl: string;
  termsUrl?: string;
  statusUrl?: string;
  /** Consent-gated analytics. Empty means off. */
  ga4?: string;
  cfBeacon?: string;
  consentDomain?: string;
  /** Live notices. Each page shows the ones meant for whoever is looking. */
  notices?: Notice[];
}

export interface Preferences {
  theme?: ThemePreference | null;
  accent?: string | null;
  text?: string | null;
  contrast?: string | null;
  motion?: string | null;
}

/** Fingerprinted, so browsers can keep it for a year and still get every new version at once. */
export const assetUrl = (name: "app.js" | "auth.js" | "analytics.js" | "styles.css") =>
  `/assets/${name}?v=${CLIENT_ASSETS[name]!.hash}`;

export interface DocumentProps {
  site: Site;
  title: string;
  description: string;
  script: "app.js" | "auth.js";
  area?: "admin";
  index?: boolean;
  prefs?: Preferences;
  /** Endpoint the command palette asks for people and organisations. */
  search?: string;
  /** An organisation's own colour, as a stylesheet that comes after ours. */
  theme?: string;
  /** Shown above everything, on every page. */
  notices?: Notice[];
}

export function Document(props: PropsWithChildren<DocumentProps>) {
  const { site, prefs } = props;
  const url = new URL(site.path, site.origin).toString();
  const image = new URL("/brand/og-image.png", site.origin).toString();
  const theme = prefs?.theme || site.theme || "system";
  const accent = accentPath(prefs?.accent);
  const bar = props.area === "admin" ? BAR_COLOURS.admin : theme !== "system" && BAR_COLOURS[theme];
  const title = t`${props.title} · LifeSmart Accounts`;
  return (
    <html
      lang={languageTag()}
      data-area={props.area}
      data-theme={theme}
      data-text={prefs?.text || undefined}
      data-contrast={prefs?.contrast || undefined}
      data-motion={prefs?.motion || undefined}
      data-search={props.search}
      data-ga4={site.ga4}
      data-cf-beacon={site.cfBeacon}
      data-consent-domain={site.consentDomain}
      data-privacy-url={site.privacyUrl}
    >
      <head>
        <meta charset="utf-8" />
        <meta
          name="viewport"
          content="width=device-width, initial-scale=1, viewport-fit=cover, interactive-widget=resizes-content"
        />
        <title>{title}</title>
        <meta name="description" content={props.description} />
        <meta name="robots" content={props.index ? "index,follow" : "noindex,nofollow"} />
        {bar ? (
          <meta name="theme-color" content={bar} />
        ) : (
          (["light", "dark"] as const).map((scheme) => (
            <meta
              name="theme-color"
              content={BAR_COLOURS[scheme]}
              media={`(prefers-color-scheme: ${scheme})`}
            />
          ))
        )}
        <meta name="mobile-web-app-capable" content="yes" />
        <meta name="apple-mobile-web-app-title" content="LifeSmart Accounts" />
        <link rel="canonical" href={url} />
        <meta property="og:type" content="website" />
        <meta property="og:site_name" content="LifeSmart Accounts" />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={props.description} />
        <meta property="og:url" content={url} />
        <meta property="og:image" content={image} />
        <meta property="og:image:width" content="1200" />
        <meta property="og:image:height" content="630" />
        <meta property="og:image:alt" content="LifeSmart Accounts" />
        <meta name="twitter:card" content="summary_large_image" />
        <link rel="icon" href="/favicon.ico" sizes="any" />
        <link rel="icon" type="image/png" sizes="32x32" href="/brand/favicon-32.png" />
        <link rel="apple-touch-icon" href="/brand/apple-touch-icon.png" />
        <link rel="manifest" href="/manifest.webmanifest" />
        <link
          rel="preload"
          href="/assets/fonts/hanken-grotesk-400.woff2"
          as="font"
          type="font/woff2"
          crossorigin="anonymous"
        />
        <link
          rel="preload"
          href="/assets/fonts/schibsted-grotesk-700.woff2"
          as="font"
          type="font/woff2"
          crossorigin="anonymous"
        />
        <link rel="stylesheet" href={assetUrl("styles.css")} />
        {props.theme ? <link rel="stylesheet" href={props.theme} id="org-theme" /> : null}
        {accent ? <link rel="stylesheet" href={accent} id="accent-theme" /> : null}
        {language() === "en" ? null : (
          <script type="application/json" id="messages">
            {raw(JSON.stringify(messagesFor(CLIENT_MESSAGES)).replace(/</g, "\\u003c"))}
          </script>
        )}
        <script src={assetUrl(props.script)} defer />
        {site.ga4 || site.cfBeacon ? <script src={assetUrl("analytics.js")} defer /> : null}
      </head>
      <body>
        <a class="skip" href="#main">
          {t("Skip to content")}
        </a>
        {props.notices?.length ? (
          <section class="notices" aria-label={t("Notices")}>
            {props.notices.map((n) => (
              <p class={`notice notice-${n.kind}`}>
                <Icon name={n.kind === "info" ? "info" : "alert"} />
                <span>
                  {n.kind === "incident" ? <strong>{t("Incident:")} </strong> : null}
                  {n.message} {n.link ? <a href={n.link}>{t("Find out more")}</a> : null}
                </span>
              </p>
            ))}
          </section>
        ) : null}
        {props.children}
        <noscript>
          <p class="banner">{t("This page needs JavaScript to save changes and sign you in.")}</p>
        </noscript>
      </body>
    </html>
  );
}

export const HELP_URL = "https://lifesmartfinance.com/contact";

/** `help`: our own page, for people who are signed in. */
export function FooterLinks({ site, help = HELP_URL }: { site: Site; help?: string }) {
  return (
    <>
      <a href={help}>{t("Help")}</a>
      {site.statusUrl ? <a href={site.statusUrl}>{t("Status")}</a> : null}
      <a href={site.privacyUrl}>{t("Privacy")}</a>
      {site.termsUrl ? <a href={site.termsUrl}>{t("Terms")}</a> : null}
    </>
  );
}

/** Light or dark in one press. The styles show whichever button is not the look in use. */
export function ThemeSwitch({ site }: { site: Site }) {
  return (
    <form class="theme-switch" method="post" action="/theme">
      <input type="hidden" name="next" value={site.here} />
      <button class="btn btn-icon btn-quiet to-dark" type="submit" name="to" value="dark">
        <Icon name="moon" />
        <span class="sr-only">{t("Use dark colours")}</span>
      </button>
      <button class="btn btn-icon btn-quiet to-light" type="submit" name="to" value="light">
        <Icon name="sun" />
        <span class="sr-only">{t("Use light colours")}</span>
      </button>
    </form>
  );
}

/** Offers each other language in its own words, so people who need it can read it. */
export function LanguageSwitch({ site }: { site: Site }) {
  const others = site.languages.filter((code) => code !== language());
  if (!others.length) return null;
  return (
    <form class="language" method="post" action="/language">
      <input type="hidden" name="next" value={site.here} />
      {others.map((code) => (
        <button type="submit" name="to" value={code} lang={LANGUAGES[code].tag}>
          {LANGUAGES[code].name}
        </button>
      ))}
    </form>
  );
}

export function Wordmark({ admin }: { admin?: boolean }) {
  return (
    <a class="wordmark" href={admin ? "/admin" : "/"}>
      <img src="/brand/icon-64.png" width="28" height="28" alt="" />
      LifeSmart
      {admin ? <small>{t("Admin")}</small> : null}
    </a>
  );
}

/** Components are synchronous, so the whole page is ready as one string. */
export const toHtml = (node: { toString(): string | Promise<string> }) =>
  `<!doctype html>${node.toString() as string}`;
