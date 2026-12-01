# Analytics

Design: [ADR 0001 - analytics](../adr/0001-analytics.md).
Package: [`packages/analytics`](../../packages/analytics/README.md)
(`@lifesmart-financial-literacy/analytics`).

The suite uses one **consent-gated**, PII-free module: a typed event
catalogue, a consent banner, GA4 Consent Mode v2 and optional Cloudflare
Web Analytics. With no measurement ID configured, every call is a no-op.

Apps usually **vendor** the built file into `src/lib/lifesmart-analytics`
so CI and Cloudflare builds do not need a GitHub Packages token. Re-vendor
when the package version changes.

## Rules of the road

- GA4 loads only after the visitor clicks **Yes**. Global Privacy Control and
  Do Not Track mean no.
- `audience: "pupil"` means no third-party analytics, ever. Buzzer must keep
  pupil routes dark.
- No free-text parameters (no names, emails, school names or answers).
- Privacy policy: [lifesmartfinance.com/privacy](https://lifesmartfinance.com/privacy).

Typical env names (public IDs, not secrets): `VITE_GA_MEASUREMENT_ID`,
`VUE_APP_GA_MEASUREMENT_ID`, `REACT_APP_GA_MEASUREMENT_ID`, plus optional
`*_CF_BEACON_TOKEN` for Cloudflare Web Analytics. Several apps also have a
Firebase measurement ID used only as a fallback for the Firebase SDK, which
is separate from the suite GA4 ID.

## Measurement IDs currently configured

These are the `GA_MEASUREMENT_ID` GitHub Actions **variables** (public
`G-` IDs), as of 29 November 2026. The package README allows “one GA4
property per environment, or one stream per app”. The suite currently has a
**different ID per app**, which fits “one stream per app”.

On 29 November 2026 a GA4 account **LifeSmart** with property **LifeSmart
Suite** (Europe/London, GBP) was created on `humzabutt1711@gmail.com`, in
the same Google account as GCP project `lifesmart-accounts`. Ownership can
be moved later. The Budget Tool stream (`G-4PWJM2848E`, property
`566218074`) lives in that account. A separate **LifeSmart Marketing Site**
property (`566627429`) holds the current marketing stream
(`G-GTM1TM0984`); the older marketing ID `G-B8FMKFQCGD` remains in the
shared Firebase property and is no longer the production marketing stream.
Other suite IDs below were already live on the Firebase
`lifesmart-home` property (`526706924`). Outstanding admin settings (Google
signals off, user-provided data collection off, 2-month retention,
enhanced-measurement site search / form interactions off, custom definitions
in the package README) still apply.

The accounts site has no suite analytics package yet. Balinca ships Firebase
Analytics id `G-E5MWPG1SGK` (`REACT_APP_FIREBASE_MEASUREMENT_ID`, same
Firebase project as Financial Quiz) and does not yet use the consent-gated
package. The internal dashboard at `apps/analytics` reads these streams
server-side (see `apps/analytics/worker/config.ts`).

| App                     | `GA_MEASUREMENT_ID` |
| ----------------------- | ------------------- |
| Financial Quiz          | `G-10C97YCP9F`      |
| LifeSmart Home          | `G-9EH39WQP6E`      |
| Life Balance            | `G-GRWNK02CK5`      |
| Calculator              | `G-STJNB940VW`      |
| Marketing site          | `G-GTM1TM0984`      |
| Net Worth Tool          | `G-7YGYJDJPC7`      |
| LifeSmart.live (Buzzer) | `G-KCCBB49XFT`      |
| SPZero                  | `G-JRSWNFSKVT`      |
| Budget Tool             | `G-4PWJM2848E`      |

Buzzer also has wrangler vars `ANALYTICS_GA4_ENABLED` (`"true"` on staging
and production, `"false"` at the wrangler top level) so the Worker CSP can
allow Google Analytics on adult pages. Financial Quiz production builds have
used `VUE_APP_ANALYTICS_AUDIENCE=public` at deploy time. SPZero has a repo
variable `ANALYTICS_AUDIENCE=public`.

Buzzer additionally uses `ANALYTICS_CONTINUITY_HMAC_SECRET` for anonymous
seat continuity in first-party classroom analytics - that is a secret, not a
GA4 ID.
