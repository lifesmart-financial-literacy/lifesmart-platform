# ADR 0001: Analytics across the LifeSmart suite

- Status: proposed
- Date: 2026-11-28
- Deciders: Humza Butt
- Package: `@lifesmart-financial-literacy/analytics` (`packages/analytics`)

## Context

The suite is eight web apps used by school pupils (UK and US), teachers and the public. Analytics
today is fragmented and partly broken:

| App                     | Today                                                                                                                                                                               |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LifeSmart-Home          | A hard-coded gtag snippet with the placeholder `G-XXXXXXXXXX` in `index.html` and `seoService.js`, **and** Firebase Analytics (`getAnalytics`) started unconditionally. No consent. |
| Financial-Quiz          | Firebase Analytics with `measurementId` from env; staging builds without it (`id=undefined`).                                                                                       |
| Buzzer                  | First-party classroom analytics (`apps/web/src/analytics`, Neon). Out of scope here.                                                                                                |
| networth-tool, spzero   | First-party Postgres events only; no web analytics.                                                                                                                                 |
| Marketing-Site          | CSP already allows Cloudflare Web Analytics, but no beacon is configured.                                                                                                           |
| Lifebalance, calculator | Nothing.                                                                                                                                                                            |

There is no consent step, no shared event names, no rule that keeps personal data out of events, and
Google's script can load on pages that pupils use. Children's data is the hard constraint: the UK
Age Appropriate Design Code and PECR, UK GDPR, and in the US COPPA (under 13) and state laws.

## Decision

1. **Two layers, both optional and both no-ops when unset.**
   - **Cloudflare Web Analytics (CWA)** is the baseline for pages and Core Web Vitals. It sets no
     cookies, uses no local storage, does no cross-site tracking and keeps no per-visitor profile, so
     it runs without a banner. It is skipped when Global Privacy Control or Do Not Track is on.
   - **GA4 with Consent Mode v2** carries the product events (`tool_started`, `lesson_completed`...)
     that CWA cannot. It runs only after an explicit opt-in.
2. **"Basic" Consent Mode, not "advanced".** `gtag.js` is not even downloaded until the visitor says
   yes. Advanced mode would send cookieless pings to Google before consent, which is hard to square
   with PECR and with an audience that includes children. `ad_storage`, `ad_user_data` and
   `ad_personalization` are denied permanently; Google Signals and ad personalisation are off.
3. **Pupil surfaces get no third-party analytics at all.** `audience: "pupil"` disables GA4 and CWA
   whatever else is set. A page shown inside an iframe (for example a tool embedded in a classroom
   lesson) counts as a pupil surface unless `embeddedAudience` says otherwise. Pupil-facing screens rely on first-party, server-side classroom metrics
   (Buzzer's existing analytics) and Cloudflare's zone-level analytics, which need no script.
4. **A closed event catalogue.** Every event is declared in `EVENT_SCHEMAS`. Parameters can only be
   an id slug, an enum, a bounded integer or a redacted path: **no free text**. Anything that does
   not validate is dropped, never sent. This is how "no PII" is enforced in code instead of by
   review: names, emails, school names, free-text answers and numeric ids cannot be expressed.
5. **URLs are redacted.** Only the path is sent. Query strings and fragments are removed and
   id-like segments (uuids, long hex, 5+ digits, emails, join codes) become `:id`. GA4's automatic
   `page_location` and `page_referrer` are overridden with the redacted values, so a Buzzer join
   code or a magic-link token cannot leak through the page URL.
6. **Opt-in everywhere.** One rule for the UK and the US keeps the code simple and is stricter than
   US law needs. The choice is stored in a first-party cookie (`ls_consent`, 180 days), which is
   strictly necessary. It can be shared across subdomains with `consentCookieDomain`.
7. **Ship it as a single dependency-free module, vendored into each app.** The package is published
   to GitHub Packages like `money-core` and `tokens`, but apps copy the built file with
   `scripts/vendor.mjs` (`<app>/src/lib/lifesmart-analytics/`). Installing from a private registry
   needs a token in every repo's CI and Cloudflare build, plus "Manage Actions access" per package,
   which GitHub only allows in the UI. Vendoring needs none of that. Moving an app onto the registry
   later is a one-line import change, and the file header records the version.

## Why not the alternatives

| Option                                       | Verdict                                                                                                                                                                                                |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| GA4 only, no consent                         | Not lawful for UK/EU visitors, and wrong for pupils. Rejected.                                                                                                                                         |
| GA4 advanced Consent Mode                    | Pings before consent. Rejected for a child audience.                                                                                                                                                   |
| Cloudflare Web Analytics only                | Cookieless and simple, but no custom events, no funnels, no lesson or tool completion. Kept as the baseline layer.                                                                                     |
| Firebase Analytics SDK                       | It is GA4 with a heavier SDK, starts without consent and does its own URL capture. Replaced by the shared module in Home and Quiz.                                                                     |
| Self-hosted (Plausible, PostHog, own Worker) | Best privacy story and the audit's long-term idea (one ingest Worker), but it needs hosting and a dashboard. Revisit in phase 4; the closed catalogue makes switching the transport a one-file change. |
| Per-app ad-hoc events                        | What we have now. Names drift and nothing stops PII.                                                                                                                                                   |

## Consequences

- Opted-in GA4 numbers undercount (people decline). CWA gives the unbiased page-view baseline.
- Every app must pass `app` and `audience`. Apps used by pupils must not run the module with
  `audience: "public"`; if one app serves both, call `setAudience("pupil")` for the pupil routes.
- Adding an event is a package change (schema, test, changelog), then re-vendoring. That friction is
  intended.
- GA4 needs one-off setup in the Google Analytics admin, listed in `packages/analytics/README.md`
  (custom dimensions, 2-month retention, Google Signals off, enhanced measurement site search off).
- Buzzer's pupil classroom analytics are unchanged. Only its marketing and teacher pages use this.

## Follow-ups

- Replace the placeholder privacy link with the shared privacy notice once accounts.lifesmartfinance.com exists.
- Decide whether teachers' dashboards should read GA4 or the first-party store; phase 4 of the roadmap.
