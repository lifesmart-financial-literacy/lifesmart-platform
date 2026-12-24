# Central API key management

Humza’s one place for Analytics API keys across the LifeSmart suite:
**lifesmart-platform** (accounts Worker + Neon `lifesmart-accounts` + analytics dashboard Worker).

Shared contract: the bot spec `analytics-api-v1.md` (Central key management).

**Never commit, paste into tickets, or print keys in logs.** Create/rotate print plaintext once to stdout; push reads a file. Bootstrap pushes via stdin / temp files and does not echo plaintext.

## What was added (this PR)

| Piece                  | Location                                                                             |
| ---------------------- | ------------------------------------------------------------------------------------ |
| Registry tables        | `apps/accounts/migrations/0008_api_keys.sql` (`api_keys`, `key_audit`)               |
| Permission             | `api_keys.manage` (Admin only) + `apps/accounts/migrations/0009_api_keys_manage.sql` |
| App registry           | `keys/apps.json` (11 apps + dashboard push target)                                   |
| CLI                    | `npm run keys -- …` → `scripts/keys.mjs`                                             |
| Bootstrap              | `npm run keys -- bootstrap --all [--dry-run] [--rotate]`                             |
| KV namespaces (ops)    | `npm run keys:kv` → `scripts/create-analytics-kv.mjs`                                |
| Introspection          | `POST /api/keys/introspect` on accounts                                              |
| Admin UI               | Accounts `/admin` → **API keys** (gated by `api_keys.manage`)                        |
| Accounts Analytics API | `/api/analytics/v1/*` (see [ANALYTICS-API.md](./ANALYTICS-API.md))                   |
| Dashboard source       | Analytics **App APIs** (`ANALYTICS_APP_KEY_<ID>` secrets)                            |

Do **not** run migrations, deploy, or set production secrets from the PR agent.

## Limits and use

Open a key at `/admin/keys` to limit where it works from (addresses or networks), how often (checks
a minute) and until when. Replacing a key keeps its limits. The page also lists the last 30 days of
checks: when, from which address, for which endpoint, and why any were refused. Owners are emailed
14 and 3 days before a key ends.

Apps get these for free when they check keys with
[`checkApiKey`](developers/README.md#check-an-api-key) and pass the caller's address and endpoint.

## CLI usage

From the repo root (needs Node 22.18+, accounts DB URL for DB commands):

```sh
# Create (prints plaintext once)
npm run keys -- create --app accounts --label "analytics" \
  --env staging --database-url-file ~/secrets/accounts-staging-db.url --yes

# List (prefixes + status only)
npm run keys -- list --app accounts --env staging --database-url-file ~/secrets/accounts-staging-db.url

# Rotate with a 24h overlap (old + new both valid). Prints new plaintext once.
npm run keys -- rotate --app accounts --overlap-hours 24 \
  --env staging --database-url-file ~/secrets/accounts-staging-db.url --yes

# Revoke
npm run keys -- revoke --app accounts --key-id <uuid> --yes \
  --env staging --database-url-file ~/secrets/accounts-staging-db.url

# Push - dry-run by default (prints the wrangler/pages/firebase commands)
npm run keys -- push --app accounts --key-file ~/secrets/accounts.analytics.key --env staging
# Actually write secrets:
npm run keys -- push --app accounts --key-file ~/secrets/accounts.analytics.key --env staging --apply

# Verify registry + live /summary
npm run keys -- verify --app accounts --key-file ~/secrets/accounts.analytics.key \
  --env staging --database-url-file ~/secrets/accounts-staging-db.url

# Audit log
npm run keys -- audit --app accounts --env staging --database-url-file ~/secrets/accounts-staging-db.url

# Bootstrap every registry app (idempotent). Dry-run first:
npm run keys -- bootstrap --all --dry-run \
  --env staging --database-url-file ~/secrets/accounts-staging-db.url
# Create + push missing keys (skips apps that already have an active key):
npm run keys -- bootstrap --all \
  --env staging --database-url-file ~/secrets/accounts-staging-db.url
# Force rotate + push for apps that already have a key:
npm run keys -- bootstrap --all --rotate \
  --env production --database-url-file ~/secrets/accounts-prod-db.url --yes
```

Production create/rotate/revoke/bootstrap require `--yes`. Push defaults to dry-run; `--apply` writes. Bootstrap applies pushes unless `--dry-run`.

### What `push` / bootstrap push does

1. Writes `ANALYTICS_API_KEY` to the app’s secret store (`wrangler secret put`, Pages secret, or Firebase secrets - per `keys/apps.json`).
2. Writes the dashboard per-app secret `ANALYTICS_APP_KEY_<APP_ID_UPPER>` on Worker `lifesmart-analytics` (staging: `lifesmart-analytics-staging`).

Registry app ids: `home`, `fq`, `spzero`, `lifebalance`, `budget`, `networth`, `live`, `balinca`, `calculator`, `accounts`, `marketing`.

Dashboard config uses `quiz`/`buzzer` for GA4; secret lookup uses `fq`/`live` via `keyAppId`.

### Check every app against the dashboard

From the repo root, with Wrangler logged into the LifeSmart Cloudflare account:

```sh
npm run check:app-apis
```

This prints two tables and never prints key values.

1. Public reachability: `/health` and `/summary` with no key.
2. The same calls the App APIs card makes, using the `ANALYTICS_APP_KEY_*` secrets already on `lifesmart-analytics`. That pass starts `wrangler dev --remote` (a preview, not a deploy) and throws the session away when the table is printed.

`--public-only` skips the second pass. Exit code 1 means at least one dashboard-key summary was not `ok`.

How to read a row: `unauthorized` means the dashboard key does not match that app's `ANALYTICS_API_KEY`. `missing_key` means the dashboard secret is unset. `analytics_api_disabled` means the app secret is unset. Any other message means the key was accepted and the summary handler then failed.

### Bootstrap behaviour

- Requires `--all`.
- For each app in `keys/apps.json`: if an **active** (or overlapping) key exists → **skip**, unless `--rotate`.
- Otherwise create one `analytics:read` key (label default `analytics`) and push to the app + dashboard.
- With `--rotate`, rotate existing active keys (default overlap 24h) and push the new plaintext.
- `--dry-run` prints the plan only (no DB writes, no secret puts).

## Cloudflare KV namespaces (budget + Lifebalance)

App PRs for **budget-tool** and **Lifebalance** expect Pages KV bindings. Create the namespaces from this repo (requires Wrangler auth to the LifeSmart Cloudflare account):

```sh
# Print the create commands only
npm run keys:kv -- --dry-run

# Create production namespaces
npm run keys:kv

# Also create preview namespaces
npm run keys:kv -- --preview
```

| App         | Pages project      | Binding name   | Suggested namespace title       |
| ----------- | ------------------ | -------------- | ------------------------------- |
| budget-tool | `lifesmart-budget` | `ANALYTICS_KV` | `lifesmart-budget-ANALYTICS_KV` |
| Lifebalance | `lifebalance`      | `ANALYTICS`    | `lifebalance-ANALYTICS`         |

After create, bind each namespace on the Pages project (script prints both options):

1. **Dashboard:** Workers & Pages → project → Settings → Bindings → Add → KV namespace → Variable name = binding above → select namespace → redeploy.
2. **Wrangler in the app repo:** add `[[kv_namespaces]]` with `binding` + `id` (and optional `preview_id`), then redeploy.

This script only creates namespaces and prints bind instructions; it does not rewrite remote Pages bindings or deploy the apps.

## Migrations to run (after merge)

On **LifeSmart** Neon org only - never KERBSIDE:

1. Backup / branch `lifesmart-accounts` (and staging) as usual.
2. Apply in order:

```sh
cd apps/accounts
DATABASE_URL=… npm run db:migrate   # applies 0008 then 0009 (and earlier files if needed)
```

Or apply the two new files by hand:

- `apps/accounts/migrations/0008_api_keys.sql`
- `apps/accounts/migrations/0009_api_keys_manage.sql`

Then redeploy accounts so the Worker code and Admin catalogue are live. Admin’s `ensureSystemRoles` syncs the Admin role to every catalogue key (including `api_keys.manage`).

## Secrets needed

### Accounts Worker (`lifesmart-accounts` / staging)

| Secret                   | Purpose                                                      |
| ------------------------ | ------------------------------------------------------------ |
| `ANALYTICS_API_KEY`      | Protects `/api/analytics/v1/*` (comma-separated for overlap) |
| `KEYS_INTROSPECT_SECRET` | Protects `POST /api/keys/introspect`                         |

Placeholders are in `apps/accounts/.dev.vars.example`.

### Analytics dashboard (`lifesmart-analytics`)

| Secret                                                   | Purpose                                       |
| -------------------------------------------------------- | --------------------------------------------- |
| `ANALYTICS_APP_KEY_HOME` … `ANALYTICS_APP_KEY_MARKETING` | Per-app keys for the App APIs source          |
| Optional `ANALYTICS_APP_KEYS_JSON`                       | JSON map fallback `{"accounts":"…","fq":"…"}` |

### Each suite app

| Secret                                   | Purpose                                                                 |
| ---------------------------------------- | ----------------------------------------------------------------------- |
| `ANALYTICS_API_KEY`                      | Local verify of `/api/analytics/v1/*` (comma-separated during rotation) |
| Optional `LIFESMART_KEYS_INTROSPECT_URL` | `https://accounts.lifesmartfinance.com/api/keys/introspect`             |
| Optional `LIFESMART_KEYS_APP_TOKEN`      | Same value as accounts `KEYS_INTROSPECT_SECRET`                         |

## Introspection

```sh
curl -sS -X POST https://accounts.lifesmartfinance.com/api/keys/introspect \
  -H "authorization: Bearer $KEYS_INTROSPECT_SECRET" \
  -H "content-type: application/json" \
  -d '{"token":"<api-key>","app":"accounts"}'
```

Response shape: `{ "active": true, "app": "accounts", "scopes": ["analytics:read"], ... }`.
Missing secret → `503 introspect_disabled`. Bad caller auth → `401`.

## Admin UI

Open `https://accounts.lifesmartfinance.com/admin` → **More → API keys** (Admin only).
Create / rotate show the secret once in a sheet; revoke is immediate. Prefer the CLI for `push` / `bootstrap`.

## Production rollout checklist

Ordered ops after this PR merges. Do not skip steps. Prefer staging dress rehearsal first with `--env staging`.

### 1. Neon backup

- [ ] In Neon console (**LifeSmart** org only), take a manual backup / create a restore branch of production `lifesmart-accounts` (and staging if you will migrate it too).
- [ ] Confirm the backup / branch is ready before any migration.

### 2. Migrations

- [ ] Apply accounts migrations on staging Neon: `0006_analytics_events` (if not already), `0007_analytics_view`, `0008_api_keys`, `0009_api_keys_manage` via `cd apps/accounts && DATABASE_URL=… npm run db:migrate`.
- [ ] Smoke staging accounts (sign-in, `/api/health`).
- [ ] Apply the same migration set on **production** `lifesmart-accounts`.
- [ ] Confirm tables `api_keys` / `key_audit` and permission `api_keys.manage` exist.

### 3. Deploy accounts and the analytics dashboard

- [ ] Deploy **accounts** Worker (staging → production): ships Analytics API v1, introspect, Admin API keys UI, first-party ingest.
- [ ] Set accounts secrets if missing: `KEYS_INTROSPECT_SECRET` (and leave `ANALYTICS_API_KEY` for bootstrap / accounts key push).
- [ ] Deploy **analytics dashboard** Worker (`lifesmart-analytics` / staging) so App APIs can read `ANALYTICS_APP_KEY_*`.
- [ ] Confirm `https://accounts.lifesmartfinance.com/api/health` and dashboard load.

### 4. Bootstrap keys

- [ ] Dry-run: `npm run keys -- bootstrap --all --dry-run --env production --database-url-file ~/secrets/accounts-prod-db.url --yes`
- [ ] Apply: `npm run keys -- bootstrap --all --env production --database-url-file ~/secrets/accounts-prod-db.url --yes`
- [ ] Confirm each registry app has an active key (`npm run keys -- list --env production …`) and dashboard secrets were written.
- [ ] Re-run is safe: apps with an active key are skipped unless you pass `--rotate`.

### 5. KV namespaces (before / with app deploys that need them)

- [ ] `npm run keys:kv` (or `--dry-run` first).
- [ ] Bind `ANALYTICS_KV` on Pages project `lifesmart-budget`.
- [ ] Bind `ANALYTICS` on Pages project `lifebalance`.
- [ ] Redeploy those Pages projects after binding.

### 6. Deploy each suite app

Deploy (or merge + ship) apps that consume `ANALYTICS_API_KEY` / Analytics API v1, after bootstrap so secrets exist:

- [ ] accounts (already in step 3)
- [ ] home (`lifesmart-home`)
- [ ] financial-quiz / fq (`lifesmart-american`)
- [ ] spzero
- [ ] lifebalance (after KV bind)
- [ ] budget / budget-tool (`lifesmart-budget`, after KV bind)
- [ ] networth
- [ ] live / buzzer
- [ ] balinca
- [ ] calculator / spzero-widget
- [ ] marketing

### 7. Verify

- [ ] For a sample of apps: `npm run keys -- verify --app <id> --key-file … --env production …` (or hit `/api/analytics/v1/health` + `/summary` with the key).
- [ ] Open `https://analytics.lifesmartfinance.com` → App APIs cards (missing keys show `missing_key`, not a hard fail).
- [ ] Accounts Admin → API keys lists prefixes only (no plaintext).

Existing login and SSO paths are unchanged.
