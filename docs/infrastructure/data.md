# Data

Never put connection strings, service-account JSON or passwords in git or in
these docs. The identifiers below are project and branch names only.

## Neon - LifeSmart organisation

Neon organisation: **LifeSmart** (`org-cold-poetry-10834474`), free plan,
region `aws-eu-west-2` (London).

Do not use the personal Neon org or the KERBSIDE org for LifeSmart work.

| Project name                 | Project id                 | Used by             | Branches (ids)                                                                                                                                 |
| ---------------------------- | -------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `lifesmart-accounts`         | `morning-grass-67384062`   | Accounts production | `main` (`br-royal-sound-bj2zvij9`) - default                                                                                                   |
| `lifesmart-accounts-staging` | `red-water-03348136`       | Accounts staging    | `main` (`br-nameless-mud-bjxevz5o`) - default                                                                                                  |
| `Buzzer`                     | `weathered-tree-88092805`  | LifeSmart.live      | `production` (`br-nameless-cake-abtm24c5`) default; `staging` (`br-steep-king-abu0g1xk`); `development` (`br-long-silence-ab2tvmh4`)           |
| `LifeSmart Networth Tool`    | `shiny-resonance-14693602` | Net Worth Tool      | `production` (`br-morning-tooth-abxu2z2o`) default; `staging` (`br-wispy-sky-abmir5dv`); `development` (`br-damp-hill-ab0jjpxg`, **archived**) |

Buzzer uses Postgres 18; the other LifeSmart-org projects use Postgres 17.
Buzzer local development must use a **development** branch connection, never
staging or production. After `npm run db:prepare`, the app role (no
`BYPASSRLS`) is what `DATABASE_URL` should point at; `STAFF_DATABASE_URL`
stays on the owner/migrate role.

### Neon outside this org

**SPZero** uses Postgres (`POSTGRES_URL`) on Neon, but not in the LifeSmart
organisation. It is also not in the personal, KERBSIDE or Bgr8 Neon orgs
visible to this workspace, and the project name and id are not stored in
the repo. It remains in a partner (Paras) org; read the name and id from
that org's Neon console or from the production `POSTGRES_URL`. Ops notes
mention the role `spzero_owner`.

Marketing, Home, Financial Quiz, Life Balance and the calculator do not use
Neon.

## Firebase

| Project id                    | Used by                                                                                                                                                         |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `lifesmart-home`              | LifeSmart Home (Auth + Firestore). Accounts also uses a service account on this project for the custom-token bridge and for lazy migration of legacy Home users |
| `lifesmart-investing-tool`    | Financial Quiz **production** (Auth + Firestore), and the Balinca client app at `balinca.lifesmartfinance.com`                                                  |
| `lifesmart-investing-staging` | Financial Quiz **staging** (Auth + Firestore)                                                                                                                   |

Financial Quiz aliases these as `--project production` and `--project staging`
in `.firebaserc`. There is no default project, so every Firebase CLI command
must pass `--project`.

The Worker admin API is given a `FIREBASE_SERVICE_ACCOUNT` secret. If that key
belongs to the other environment's project, `/api/health` reports
`"problem": "wrong-project"` and the API refuses requests.

Home Firestore also stores the optional launcher override
(`SystemSettings/toolConfig`). Schema notes live in
`docs/firestore-schema.json` in LifeSmart-Home.

## Other stores

| Store                                        | App               | Purpose                                              |
| -------------------------------------------- | ----------------- | ---------------------------------------------------- |
| Cloudflare Durable Object `ClassroomSession` | Buzzer            | Live classroom state                                 |
| Cloudflare Durable Object `Presence`         | SPZero            | Presence                                             |
| R2 `spzero-assets` / `spzero-assets-prod`    | SPZero            | Media assets                                         |
| R2 (bucket name from secrets)                | Net Worth         | File storage (also Bunny CDN / Stream, from secrets) |
| Cloudflare rate-limit bindings               | Marketing, SPZero | Form and API rate limits                             |

Life Balance and the calculator are client-only: they store nothing on a
LifeSmart server.

## How accounts asks its database

Neon is reached over HTTP, so every query is a request of its own: a few milliseconds each, and
Cloudflare allows a Worker 50 of them per request on the free plan (1,000 on a paid one).

- **Each question once.** While a page is being read, the same query with the same values goes to
  the database one time (`apps/accounts/src/read-once.ts`). Any write forgets the answers.
- **Nothing is kept between requests.** Roles and connected apps change rarely, but a copy in one
  Worker cannot be told when another changes them, so a removed permission would keep working for a
  while. Reading the roles is now a single query, alongside others, so a copy would save nothing
  anyone would notice.
- **Side by side.** Queries that do not need each other's answer run together.

`apps/accounts/test/queries.pg.test.ts` holds a limit for each page.

Measured in December 2026 on the second visit, with 20 ms added to each query to stand in for the
network:

| Page                      | Queries before | After | Time before | After  |
| ------------------------- | -------------- | ----- | ----------- | ------ |
| `/api/session`, a teacher | 11             | 9     | 262 ms      | 132 ms |
| `/api/session`, staff     | 15             | 10    | 341 ms      | 129 ms |
| Home, a teacher           | 40             | 31    | 673 ms      | 397 ms |
| Access                    | 32             | 23    | 633 ms      | 373 ms |
| Organisation overview     | 31             | 28    | 533 ms      | 417 ms |
| Admin home                | 53             | 32    | 867 ms      | 330 ms |
| Admin, People             | 46             | 21    | 839 ms      | 254 ms |
| Admin, Access levels      | 38             | 15    | 764 ms      | 178 ms |
| Admin, Organisations      | 38             | 17    | 766 ms      | 223 ms |
| Admin, Audit log          | 39             | 18    | 767 ms      | 228 ms |
| Admin, one person         | 69             | 40    | 988 ms      | 363 ms |
