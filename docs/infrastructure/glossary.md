# Glossary

| Term                  | Meaning                                                                                                                      |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| Accounts              | The LifeSmart SSO service at accounts.lifesmartfinance.com (`apps/accounts` in lifesmart-platform)                           |
| Actions billing block | GitHub Actions is failing because of a billing or spending-limit error, so deploys are done from the desktop                 |
| Better Auth           | The authentication library used by Accounts, Buzzer, Net Worth and SPZero for their own user stores                          |
| Bot Fight Mode        | Cloudflare bot mitigation on the LifeSmart zones; may 403 scripted hits to custom domains                                    |
| Buzzer                | GitHub repo and historical name for the classroom product **LifeSmart.live**                                                 |
| Custom-token bridge   | SSO pattern for Firebase apps: accounts mints a Firebase custom token from the shared cookie                                 |
| Durable Object        | Cloudflare in-memory/durable actor. Buzzer uses `ClassroomSession` for a live lesson                                         |
| Finance Quest         | A game now hosted in Financial Quiz at `/finance-quest` (previously on Home)                                                 |
| Firebase bridge       | Same as custom-token bridge                                                                                                  |
| Home                  | LifeSmart-Home, the signed-in launcher at home.lifesmartfinance.com                                                          |
| LifeSmart.live        | The teacher-led classroom product (Buzzer repo)                                                                              |
| Measurement ID        | Public GA4 stream id (`G-…`), usually `GA_MEASUREMENT_ID` in GitHub variables                                                |
| Money and Life        | Buzzer lesson pack / feature flag `money-and-life`, togglable globally and per teacher                                       |
| OIDC                  | OpenID Connect. Used by apps that cannot read the accounts cookie (and by Net Worth / SPZero even on `lifesmartfinance.com`) |
| OpenNext              | Adapter that runs the Marketing Next.js app on a Cloudflare Worker                                                           |
| Pages                 | Cloudflare Pages, used by Home and Life Balance                                                                              |
| School Quiz           | Quiz variants in Financial Quiz (`/quiz-landing`): School Quiz, School Starter, Adult Simulation                             |
| SPZero                | Partner education platform at spzero.lifesmartfinance.com                                                                    |
| SSO                   | Single sign-on via the accounts service; always additive to the app's existing login                                         |
| Suite manifest        | `src/lib/suiteManifest.js` in Home; default launcher and Teacher Hub URLs                                                    |
| Teacher Hub           | Home route `/teacher` that lists suite apps for teachers                                                                     |
| Vendor (analytics)    | Copying the built analytics package into an app repo so builds need no GitHub Packages token                                 |
| Worker                | Cloudflare Worker. Most of the suite is hosted this way                                                                      |
| Wrangler              | Cloudflare's CLI (`npx wrangler`), used for dev, secrets, deploy and rollback                                                |
| Zone                  | A Cloudflare DNS zone: `lifesmartfinance.com` or `lifesmart.live`                                                            |
