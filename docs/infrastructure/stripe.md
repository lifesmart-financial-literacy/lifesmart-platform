# Stripe

**Status: shipped behind a flag (29 November 2026).** Net Worth Tool already
takes live payments. LifeSmart.live (Buzzer) and Financial Quiz have the same
Checkout + Customer Portal + webhook model, but **production billing is off**
until Humza approves live charges. Staging is on, in Stripe test mode.
Placeholder test prices are in use; Ali still decides the live catalogue.

Do not flip `STRIPE_BILLING_ENABLED` to `"true"` on production, and do not
create live-mode products, until that approval and live prices exist.

## Flag and secrets

The Worker flag is the string `STRIPE_BILLING_ENABLED`. It must be `"true"` or
nothing changes: existing teacher/member grants stay as they are. Turning the
flag off, or cancelling a subscription, must not remove admin or earlier
feature grants.

Cloudflare Worker secrets (same names as Net Worth Tool):

- `STRIPE_SECRET_KEY`
- `STRIPE_WEBHOOK_SECRET`

Public / non-secret vars:

- `STRIPE_BILLING_ENABLED` - `"true"` or `"false"`
- Price ids (`STRIPE_PRICE_*`) - test placeholders today, set in staging
  wrangler vars only

`GET /api/health` on Buzzer and Financial Quiz includes a non-sensitive
`stripe` object (`billingEnabled`, key/webhook/price booleans, `mode`,
`apiReachable`). `GET /api/health/stripe` is the same snapshot with an
optional Stripe `balance.retrieve()` ping. Neither endpoint returns secrets.

## Net Worth Tool

Already has Stripe in production-shaped config, including the secrets above
and webhook path `/api/webhooks/stripe` on the API host (staging:
`https://networthtool-staging.lifesmartfinance.com/api/webhooks/stripe`).
See that repo's developer docs and `.dev.vars.example`.

## LifeSmart.live (Buzzer)

Modelled on Net Worth Tool. Checkout and the portal are teacher-session
routes under `/api/billing`; the webhook is public with a Stripe signature.

| Environment | Billing flag                                                  | Host                                                                  | Webhook                                              |
| ----------- | ------------------------------------------------------------- | --------------------------------------------------------------------- | ---------------------------------------------------- |
| Production  | `"false"` in `apps/api/wrangler.toml` `[env.production.vars]` | `https://lifesmart.live` (also `https://buzzer.lifesmartfinance.com`) | `https://lifesmart.live/api/webhooks/stripe`         |
| Staging     | `"true"` (Stripe test mode)                                   | `https://staging.lifesmart.live`                                      | `https://staging.lifesmart.live/api/webhooks/stripe` |

Other billing routes: `GET /api/billing/config`, `GET /api/billing/status`,
`POST /api/billing/checkout`, `POST /api/billing/portal`.

State lives in Neon on the production / staging branches: tables
`stripe_customers`, `stripe_subscriptions`, and `stripe_webhook_events`
(migration `0042_stripe_billing`, additive). Billing never deletes staff
feature-flag grants.

Staging price var: `STRIPE_PRICE_MONEY_AND_LIFE` (test-mode placeholder).
Production health on 29 November 2026 reported `billingEnabled: false` and
Stripe secrets not configured, which is expected while live billing is off.

## Financial Quiz

Same flag and secret names. Production is the top-level wrangler config (no
`[env.production]`).

| Environment | Billing flag                                        | Host                                                  | Webhook                                                                   |
| ----------- | --------------------------------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------------- |
| Production  | `"false"` in top-level `wrangler.toml`              | `https://financial-quiz.lifesmartfinance.com`         | `https://financial-quiz.lifesmartfinance.com/api/webhooks/stripe`         |
| Staging     | `"true"` in `[env.staging.vars]` (Stripe test mode) | `https://staging.financial-quiz.lifesmartfinance.com` | `https://staging.financial-quiz.lifesmartfinance.com/api/webhooks/stripe` |

Other billing routes: `GET /api/billing/config`, `GET /api/billing/status`,
`POST /api/billing/checkout` (`{ productKey }`), `POST /api/billing/portal`.

State lives in Firestore (production project `lifesmart-investing-tool`):
`billing/{userId}` is Worker-written; the owner or an admin may read, and
clients cannot write. `billingEvents/{eventId}` is Worker-only. A successful
subscription adds the paid game(s) to `users/{uid}.games`; cancel removes
only games that billing granted.

Staging test price vars: `STRIPE_PRICE_SCHOOL`, `STRIPE_PRICE_STARTER`,
`STRIPE_PRICE_ADULT`, `STRIPE_PRICE_FINANCEQUEST`, `STRIPE_PRICE_BUNDLE`.
These are placeholders from `scripts/stripe-setup-test-products.mjs`, not
final LifeSmart prices.

Repo guide: `docs/STRIPE_BILLING.md` in Financial Quiz.

## When live billing is approved

1. Agree live products and prices (Ali) and create them in the LifeSmart
   Stripe account in live mode - do not reuse the test price ids.
2. Put live `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` on the production
   Workers, and point live webhooks at the production URLs above.
3. Set the production `STRIPE_PRICE_*` vars to the live price ids.
4. Flip `STRIPE_BILLING_ENABLED` to `"true"` on production only after a
   health check shows keys, webhook secret and prices configured.
5. Update this page with the live product names, price ids and the date
   billing was turned on.
