# Stripe

**Status: work in progress (29 November 2026).** Do not treat this page as a
finished integration guide.

## What already exists

**Net Worth Tool** already has Stripe in production-shaped config: secrets
`STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET`, and a webhook path
`/api/webhooks/stripe` on the API host (staging:
`https://networthtool-staging.lifesmartfinance.com/api/webhooks/stripe`).
See that repo's developer docs and `.dev.vars.example` for the variable
names.

## What is being added

Stripe for **LifeSmart.live (Buzzer)** and **Financial Quiz**, modelled on
Net Worth Tool, is in progress. Until that work lands:

- No Buzzer or Financial Quiz Stripe secrets are documented here.
- Product and price IDs are **TODO**.
- Test mode / staging should be proven before any live keys are used.

When the integration ships, update this page with the products, webhook
endpoints, secret names and which environment is live.
