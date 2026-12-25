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

## Accounts (organisations)

Organisations pay for tools and seats here: a school buys "Live for schools, 40 seats" and
everybody in it can open the tool. Individual teachers still pay inside each app. **Off in every
environment** until the steps below are done.

| What             | Where                                                                  |
| ---------------- | ---------------------------------------------------------------------- |
| Flag             | `STRIPE_BILLING_ENABLED` in `apps/accounts/wrangler.toml`              |
| Webhook          | `https://accounts.lifesmartfinance.com/api/webhooks/stripe`            |
| Webhook, staging | `https://staging-accounts.lifesmartfinance.com/api/webhooks/stripe`    |
| Plans            | `/admin/billing`, one for each price in Stripe                         |
| One customer     | The Billing tab of an organisation, and `/org/<slug>/billing` for them |
| Code             | `apps/accounts/src/billing`, API version pinned in `stripe.ts`         |

How it decides:

- Stripe is the source of truth. A webhook only says "look again", so late, repeated or
  out-of-order ones do no harm. The hourly `billing` job puts right any that never came.
- A paid tool cannot be changed by hand. If staff had already turned it on, that is remembered and
  **comes back when the subscription ends**. Other tools are never touched.
- `trialing`, `active` and `past_due` keep the tools on. `unpaid`, `paused` and `canceled` do not.
  Stripe's own settings (Billing, Subscriptions and emails) decide how long it tries before giving
  up, so set those to match how patient we want to be with a school.
- A subscription staff start by invoice turns tools on before the invoice is paid. One an owner
  starts by card does so only once it is paid.
- More seats are invoiced straight away for the rest of the term. Fewer come off the next invoice.
- Turning the flag off stops every call to Stripe. Tools stay as they were, and customers can still
  read their invoices.
- We email when a card fails, when an invoice is 1, 7 and 14 days late, and 30 days before a yearly
  renewal. If Stripe's own reminder emails are on too, customers get both: choose one.

To switch it on, in a Stripe sandbox for staging first:

1. Make one product for each plan, with a yearly price that repeats.
2. Make a restricted key that can write Customers, Subscriptions, Checkout Sessions and Customer
   portal sessions, and read Prices, Invoices and Charges.
3. Add the webhook with the events in `HANDLED` (`src/billing/sync.ts`).
4. In the Customer Portal settings, allow card, address and invoice history. Leave changing seats
   and cancelling off: seats have to be checked against who is using them.
5. Decide about VAT. Nothing here charges it: Stripe Tax needs an active registration first, and
   then `automatic_tax` on both calls in `src/billing/actions.ts`.
6. `wrangler secret put` both secrets, set the flag to `"true"`, deploy, and add the plans.
7. Try a card that works, one that is declined, an invoice, a refund and a cancellation.

Live and test customers have different numbers, so never point one database at both.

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
