# @lifesmart-financial-literacy/analytics

Consent-aware, PII-free analytics for the LifeSmart suite. One dependency-free module: a typed
event catalogue, a consent gate with a built-in banner, GA4 Consent Mode v2 and Cloudflare Web
Analytics. With no ID configured every call is a no-op and nothing touches the DOM.

Why it works this way: [ADR 0001](../../docs/adr/0001-analytics.md).

```ts
import { initAnalytics, track } from "./lib/lifesmart-analytics"; // vendored copy, see below

initAnalytics({
  app: "calculator", // buzzer | calculator | home | lifebalance | marketing | networth | quiz | spzero
  audience: "public", // public | teacher | pupil (pupil = no third-party analytics, ever)
  ga4MeasurementId: import.meta.env.VITE_GA_MEASUREMENT_ID, // G-XXXXXXXXXX, optional
  cloudflareBeaconToken: import.meta.env.VITE_CF_BEACON_TOKEN, // optional, cookieless
  privacyUrl: "https://lifesmartfinance.com/privacy",
});

track("tool_started", { tool: "compound-interest", entry: "direct" });
track("tool_completed", { tool: "compound-interest", duration_s: 42 });
```

`page_view` is sent automatically on load and on every History API change, with a redacted path.

## What it will and will not send

- Only events in `EVENT_SCHEMAS`. Parameters are id slugs (`a-z0-9` plus `._:-`), enums, bounded
  integers or redacted paths. No free text, so no names, emails, school names or answers.
- Unknown or invalid events are dropped (set `debug: true` to see why).
- GA4 loads only after the visitor clicks **Yes**. Global Privacy Control and Do Not Track mean no.
  `audience: "pupil"` means no.
- An ID that is missing, empty, `"undefined"` or a placeholder such as `G-XXXXXXXXXX` is ignored.
- If a `gtag.js` tag for the same ID is already on the page, the module will not add a second one.
  Remove hard-coded tags when you adopt it.

## Using it in an app

The package is published to GitHub Packages, but apps copy the built file so their CI and
Cloudflare builds need no registry token:

```sh
npm ci && npm run build -w @lifesmart-financial-literacy/analytics
node packages/analytics/scripts/vendor.mjs ../<app>/src/lib/lifesmart-analytics [--no-types]
node packages/analytics/scripts/vendor.mjs ../<app>/src/lib/lifesmart-analytics --check   # drift check
```

Add a "Cookie settings" link that calls `getAnalytics().consent.openBanner()` so visitors can
change their mind. Re-vendor whenever the package version changes.

## Setup Humza has to do once

| What                                                     | Where                                                                                                                                                        |
| -------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| One GA4 property per environment (or one stream per app) | analytics.google.com. Create web data streams, copy each `G-...` ID.                                                                                         |
| GA4 > Admin > Data collection                            | Google signals **off**; user-provided data collection **off**.                                                                                               |
| GA4 > Admin > Data retention                             | Event data retention: 2 months.                                                                                                                              |
| GA4 > Data stream > Enhanced measurement                 | Turn **off** site search and form interactions (they read the URL query string).                                                                             |
| GA4 > Admin > Custom definitions                         | Event-scoped dimensions: `app`, `audience`, `tool`, `entry`, `format`, `lesson_id`, `activity_id`, `cta_id`, `location`, `feature`, `action`, `destination`. |
| Cloudflare > Web Analytics > Add a site                  | One site per hostname; copy the token (32 hex characters). Skip it if the zone uses automatic setup.                                                         |
| Per-repo env vars                                        | See each adoption PR for the variable name (`*_GA_MEASUREMENT_ID`, `*_CF_BEACON_TOKEN`). They are public values, not secrets.                                |
