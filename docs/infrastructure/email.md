# Email (Resend)

Transactional email goes out through **Resend**. API keys are Cloudflare
secrets (or local `.dev.vars`), never git.

| App                     | From (as configured)                                                                                                  | Secret name                                                                        | What it sends                                                                                                               |
| ----------------------- | --------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Accounts                | `LifeSmart <accounts@lifesmartfinance.com>` (`EMAIL_FROM` wrangler var)                                               | `RESEND_API_KEY`                                                                   | Email confirmation, resend, password reset (link valid one hour; other sessions revoked). Disabled if the secret is missing |
| LifeSmart.live (Buzzer) | LifeSmart `<noreply@mail.lifesmart.live>` (not env-driven)                                                            | `RESEND_API_KEY`, optional `RESEND_WEBHOOK_SECRET` for `POST /api/webhooks/resend` | Teacher magic links and staff notifications. Locally, if the key is empty, links are printed in the Wrangler terminal       |
| Net Worth Tool          | `RESEND_FROM_EMAIL` / `RESEND_FROM_ADDRESS`                                                                           | `RESEND_API_KEY`                                                                   | Auth and product email                                                                                                      |
| SPZero                  | `SPZero LifeSmart Finance <spzero@send.lifesmartfinance.com>` (hardcoded in `website/api/lib/auth.ts` for production) | `RESEND_API_KEY`                                                                   | Auth / magic link email                                                                                                     |
| Marketing site          | `RESEND_FROM_EMAIL`; destination `CONTACT_TO_EMAIL`                                                                   | `RESEND_API_KEY`                                                                   | Contact / sign-up form submissions                                                                                          |

Buzzer also has `ISSUE_ALERT_EMAILS` and `ACCESS_NOTIFICATIONS_EMAIL` (ops
addresses, never pupils).

The Resend domain and DNS records need to stay verified for each from-address
domain (`lifesmartfinance.com` and `mail.lifesmart.live`).
