# ADR 0001: Single sign-on at accounts.lifesmartfinance.com

- **Status:** Proposed
- **Date:** 2026-11-28
- **Roadmap:** Phase 3 of the LifeSmart Suite Audit & Roadmap
- **Implementation:** `apps/accounts` (the sign-on Worker), `packages/auth-client` (browser
  client), LifeSmart-Home behind `VITE_SSO_ENABLED` (first consumer)

## Context

Every LifeSmart tool has its own sign-in today. Verified against each repo's default branch
on 28 Nov 2026:

| App (repo)                                        | Domain                                         | Auth today                                                                                                     | User data                              |
| ------------------------------------------------- | ---------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | -------------------------------------- |
| Home (LifeSmart-Home)                             | home.lifesmartfinance.com                      | Firebase Auth, project `lifesmart-home`: email + password, Google, Apple                                       | Firestore `Users/{uid}` (same project) |
| Financial Quiz (Financial-Quiz, ex-LifeSmart-NA)  | financial-quiz.lifesmartfinance.com            | Firebase Auth, `lifesmart-investing-tool` (prod) / `lifesmart-investing-staging`, plus access codes for pupils | Firestore                              |
| LifeSmart.live (Buzzer)                           | lifesmart.live (+ buzzer.lifesmartfinance.com) | Better Auth 1.7, teachers only: magic link + email OTP, domain allowlist (`evaluateAccess`)                    | Neon + Drizzle, RLS                    |
| networth-tool                                     | networthtool.lifesmartfinance.com              | Better Auth 1.7: email + password, Google                                                                      | Neon, Stripe, R2                       |
| spzero                                            | spzero.lifesmartfinance.com                    | Better Auth + SPZero partner SSO plugin                                                                        | Neon + Drizzle                         |
| Lifebalance, lifesmart-calculator, Marketing-Site | lifebalance., calculator, apex                 | None                                                                                                           | None / local state                     |

So there are **two Firebase projects** holding end users (Home and Financial Quiz), **three
separate Better Auth databases** (Buzzer, networth, spzero) and three apps with no accounts.
A person who uses Home, the net worth tool and the quiz has three unrelated logins. Pupils in
LifeSmart.live and the quiz deliberately have no accounts (safeguarding) and that stays true.

Constraints:

- Everything runs on Cloudflare (Workers / Pages). Neon is the suite's default database.
- All apps except LifeSmart.live sit on `*.lifesmartfinance.com`; `lifesmart.live` is a
  different registrable domain, so a shared cookie can never reach it.
- Home and Financial Quiz keep Firestore for the foreseeable future, and their security
  rules are written against `request.auth.uid`.
- No big-bang cut-over: each app must be able to adopt SSO behind a flag and roll back.

## Decision

Run **one Better Auth instance as the LifeSmart identity provider** on a Cloudflare Worker at
`accounts.lifesmartfinance.com`, backed by its own Neon database. Apps adopt it in one of
three ways, depending on what they are:

1. **Shared session cookie** for apps on `*.lifesmartfinance.com`. The accounts service sets
   `lifesmart.session_token` with `Domain=lifesmartfinance.com; HttpOnly; Secure;
SameSite=Lax`. Browsers send it on same-site requests, so any subdomain can ask
   `GET accounts.lifesmartfinance.com/api/session` (credentialed CORS, trusted origins only)
   who is signed in. Sign-in, sign-up and sign-out are pages on the accounts service with a
   validated `?redirect=` back to the app.
2. **Firebase bridge** for Firestore apps (Home, Financial Quiz). After the session check,
   the app calls `POST /api/firebase-token { projectId }` and gets a Firebase custom token
   (signed with that project's service account, held only by the accounts Worker) for the
   user's Firebase uid, then `signInWithCustomToken`. Existing uids are preserved through a
   `firebase_link` table, so Firestore data and rules don't change.
3. **OIDC** for LifeSmart.live (different domain) in a later phase: the accounts service
   adds Better Auth's OAuth/OIDC provider plugin, and Buzzer becomes a relying party with
   Better Auth's `genericOAuth` plugin for teachers. Buzzer keeps its own session, RLS and
   access allowlist; only "who is this teacher" comes from LifeSmart accounts.

Pupils stay account-free everywhere.

```mermaid
flowchart LR
  subgraph lifesmartfinance.com [*.lifesmartfinance.com, shared cookie]
    home[Home] -->|/api/session + firebase-token| acc
    quiz[Financial Quiz] -->|firebase-token| acc
    nw[networth-tool] -->|session / JWT| acc
    lb[Life Balance / calculator\noptional save]
  end
  acc[accounts.lifesmartfinance.com\nBetter Auth + Neon]
  live[lifesmart.live teachers] -->|OIDC| acc
  acc -->|custom tokens| fb[(Firebase: lifesmart-home,\nlifesmart-investing-*)]
```

## Options considered

### A. Better Auth IdP on Workers + Neon (chosen)

- **For:** it is already the majority choice (Buzzer, networth, spzero), so the team knows its
  config, adapters and failure modes; runs natively on Workers with the Neon HTTP driver;
  has first-party cross-subdomain cookies, Google/Apple providers, rate limiting, account
  linking, a JWT/JWKS plugin and an OIDC provider plugin for the `lifesmart.live` case; data
  lives in Neon next to the rest of the suite; no per-user pricing.
- **Against:** we operate it ourselves (patching, as the 1.7.x advisories showed);
  Firestore apps need the custom-token bridge; email verification and password reset
  need a mail sender (Resend, already used by Buzzer).

### B. One Firebase Auth project as the IdP, session cookies on .lifesmartfinance.com

Pick `lifesmart-home` (or a new project), mint Firebase session cookies on a small Worker,
and have every app verify them.

- **For:** Home and the quiz already speak Firebase; Google/Apple/email are built in.
- **Against:** the three Better Auth apps would have to throw away working auth, RLS keyed on
  Better Auth user ids and their tests; `firebase-admin` doesn't run on Workers, so session
  cookie minting/verification has to be re-implemented with WebCrypto anyway; users would
  still be split across two Firebase projects (Home vs quiz), which Firebase can't merge;
  OIDC for `lifesmart.live` would need Identity Platform (paid) or a custom bridge; it moves
  identity _away_ from Neon, the suite's chosen data platform.

### C. Hosted identity (Clerk, Auth0, WorkOS, Cloudflare Access)

- **For:** least code to own; good admin UIs.
- **Against:** per-MAU cost for a B2C + schools product; school data leaves our Neon/EU
  footprint; every app still needs migration and the Firebase bridge; Cloudflare Access is
  for staff apps, not consumers.

## Details

### Session and cookies

- 30-day sessions, refreshed at most daily, 5-minute signed cookie cache to keep
  `/api/session` cheap.
- Staging uses cookie prefix `lifesmart-staging` so staging and production cookies on the
  same parent domain never collide.
- `/api/session` and `/api/firebase-token` only answer trusted origins: `https://` and
  `*.lifesmartfinance.com` or an explicit `EXTRA_TRUSTED_ORIGINS` list. The same function
  validates `?redirect=`, so CORS and the open-redirect guard can't drift apart.
- Cookie-authenticated POSTs require a trusted `Origin` (CSRF), Better Auth's origin check is
  forced on, and pages ship a strict CSP (`script-src 'self'`, `frame-ancestors 'none'`).
- `*.pages.dev` previews and `localhost` are cross-site to the cookie, so they can't use the
  shared session. Staging consumers must be on a `*.lifesmartfinance.com` host (e.g.
  `staging-home.lifesmartfinance.com`); local dev runs the accounts Worker locally.

### Server-side verification for API apps (networth, spzero, Buzzer API)

Phase 3a only needs the browser session. When an app's own API must trust the identity
(networth first), add Better Auth's `jwt` plugin to the accounts service: the app's frontend
gets a short-lived JWT from `/api/auth/token` and the API verifies it against
`/api/auth/jwks` with `jose`, no shared database or secret. That is a follow-up ADR-sized PR,
not part of the first implementation.

### User migration

| Source                            | How users move                                                                                                                                                                                                                                                                                                                                                 |
| --------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Home, email + password (Firebase) | **Lazy.** On first sign-in at accounts, if no account exists for the email and Firebase's `signInWithPassword` (Home's public web API key) accepts the password, create the account with that password and link the Firebase uid. Implemented as a Better Auth `before` hook so the rate limiter applies. Existing accounts are never given a second password. |
| Home, Google / Apple (Firebase)   | Sign in with the same provider at accounts. On the first Firebase-token request, a **verified** email is looked up in the Firebase project (`accounts:lookup`, service account) and the uid linked. Unverified emails never inherit Firebase data. Apple needs the Apple provider configured on accounts first.                                                |
| Dormant Home users                | Optional later bulk import: `firebase auth:export` with the project's scrypt parameters and a Firebase-scrypt verifier in Better Auth's `password.verify`. Only if lazy migration leaves too many behind.                                                                                                                                                      |
| Financial Quiz staff (Firebase)   | Same bridge against `lifesmart-investing-tool`; access codes for pupils are untouched.                                                                                                                                                                                                                                                                         |
| networth / spzero (Better Auth)   | Copy `user` + `account` rows (scrypt hashes are Better Auth's own format, so passwords carry over) into accounts, keeping a `legacy_user_id` map so app data foreign keys still resolve.                                                                                                                                                                       |
| Buzzer teachers                   | No password to move (magic link/OTP). On first OIDC login, match by verified email to the existing Buzzer teacher row.                                                                                                                                                                                                                                         |

Firebase Auth itself is **not** switched off: Home and the quiz keep using it as the
Firestore session, fed by custom tokens.

### Rollout

| Step | What                                                                                                                                                                         | Flag / rollback                           |
| ---- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------- |
| 1    | Merge this ADR, `apps/accounts`, `packages/auth-client`. Deploy accounts to **staging** (`staging-accounts.`, manual workflow).                                              | Nothing user-facing.                      |
| 2    | Home staging build with `VITE_SSO_ENABLED=true` + `VITE_ACCOUNTS_URL=staging` on `staging-home.lifesmartfinance.com`; test email, Google, legacy migration, Firestore reads. | Flag off by default; prod Home unchanged. |
| 3    | Production accounts: add the production route and a tag-driven deploy (separate PR), Resend for verification + reset.                                                        | Accounts can exist without consumers.     |
| 4    | Turn the flag on for production Home. Keep the old Firebase login reachable at `/login?legacy=1` for two weeks.                                                              | Rebuild Home with the flag off.           |
| 5    | networth-tool via JWT (above), then Financial Quiz staff via the bridge.                                                                                                     | Per-app flag.                             |
| 6    | Buzzer teachers via OIDC, with magic link kept as fallback until adoption is clear.                                                                                          | Buzzer feature flag.                      |
| 7    | spzero last (partner SSO upstream). Lifebalance/calculator only if "save your results" is wanted.                                                                            | —                                         |

### Consequences

- One account per person across `*.lifesmartfinance.com`; sign out on accounts signs out
  everywhere that checks the session.
- The accounts Worker holds Firebase service-account keys for every bridged project; they are
  Worker secrets only, never in app bundles or repos (the 2024 leak is why this matters).
- A new critical service: if accounts is down, sign-in is down for every adopting app. It is a
  stateless Worker on Neon, and apps keep their Firebase/Better Auth sessions until expiry.
- Apps lose their own sign-up forms over time; branding lives in one place.

## Open questions

- Neon org/region for the accounts database (EU, `aws-eu-west-2` suggested) and who owns it.
- Whether Apple sign-in is worth carrying over (needs an Apple developer key).
- Teacher/school model (`org/school/teacher`) ownership: accounts vs Buzzer. Proposed:
  accounts owns `organisation` + membership once Buzzer is on OIDC.
