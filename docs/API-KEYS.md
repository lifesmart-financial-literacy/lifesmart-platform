# Central API key management

Humza’s one place for Analytics API keys across the LifeSmart suite:
**lifesmart-platform** (accounts Worker + Neon `lifesmart-accounts` + analytics dashboard Worker).

Shared contract: the bot spec `analytics-api-v1.md` (Central key management).

**Never commit, paste into tickets, or print keys in logs.** Create/rotate print plaintext once to stdout; push reads a file.

## What was added (this PR)

| Piece | Location |
| --- | --- |
| Registry tables | `apps/accounts/migrations/0008_api_keys.sql` (`api_keys`, `key_audit`) |
| Permission | `api_keys.manage` (Admin only) + `apps/accounts/migrations/0009_api_keys_manage.sql` |
| App registry | `keys/apps.json` (11 apps + dashboard push target) |
| CLI | `npm run keys -- …` → `scripts/keys.mjs` |
| Introspection | `POST /api/keys/introspect` on accounts |
| Admin UI | Accounts `/admin` → **API keys** (gated by `api_keys.manage`) |
| Accounts Analytics API | `/api/analytics/v1/*` (see [ANALYTICS-API.md](./ANALYTICS-API.md)) |
| Dashboard source | Analytics **App APIs** (`ANALYTICS_APP_KEY_<ID>` secrets) |

Do **not** run migrations, deploy, or set production secrets from the PR agent.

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

# Push — dry-run by default (prints the wrangler/pages/firebase commands)
npm run keys -- push --app accounts --key-file ~/secrets/accounts.analytics.key --env staging
# Actually write secrets:
npm run keys -- push --app accounts --key-file ~/secrets/accounts.analytics.key --env staging --apply

# Verify registry + live /summary
npm run keys -- verify --app accounts --key-file ~/secrets/accounts.analytics.key \
  --env staging --database-url-file ~/secrets/accounts-staging-db.url

# Audit log
npm run keys -- audit --app accounts --env staging --database-url-file ~/secrets/accounts-staging-db.url
```

Production create/rotate/revoke require `--yes`. Push defaults to dry-run; `--apply` writes.

### What `push` does

1. Writes `ANALYTICS_API_KEY` to the app’s secret store (`wrangler secret put`, Pages secret, or Firebase secrets — per `keys/apps.json`).
2. Writes the dashboard per-app secret `ANALYTICS_APP_KEY_<APP_ID_UPPER>` on Worker `lifesmart-analytics` (staging: `lifesmart-analytics-staging`).

Registry app ids: `home`, `fq`, `spzero`, `lifebalance`, `budget`, `networth`, `live`, `balinca`, `calculator`, `accounts`, `marketing`.

Dashboard config uses `quiz`/`buzzer` for GA4; secret lookup uses `fq`/`live` via `keyAppId`.

## Migrations to run (after merge)

On **LifeSmart** Neon org only — never KERBSIDE:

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

| Secret | Purpose |
| --- | --- |
| `ANALYTICS_API_KEY` | Protects `/api/analytics/v1/*` (comma-separated for overlap) |
| `KEYS_INTROSPECT_SECRET` | Protects `POST /api/keys/introspect` |

Placeholders are in `apps/accounts/.dev.vars.example`.

### Analytics dashboard (`lifesmart-analytics`)

| Secret | Purpose |
| --- | --- |
| `ANALYTICS_APP_KEY_HOME` … `ANALYTICS_APP_KEY_MARKETING` | Per-app keys for the App APIs source |
| Optional `ANALYTICS_APP_KEYS_JSON` | JSON map fallback `{"accounts":"…","fq":"…"}` |

### Each suite app

| Secret | Purpose |
| --- | --- |
| `ANALYTICS_API_KEY` | Local verify of `/api/analytics/v1/*` (comma-separated during rotation) |
| Optional `LIFESMART_KEYS_INTROSPECT_URL` | `https://accounts.lifesmartfinance.com/api/keys/introspect` |
| Optional `LIFESMART_KEYS_APP_TOKEN` | Same value as accounts `KEYS_INTROSPECT_SECRET` |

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
Create / rotate show the secret once in a sheet; revoke is immediate. Prefer the CLI for `push`.

## Rollout after merge

1. Merge this PR (do not auto-deploy secrets).
2. Run migrations `0008` + `0009` on staging, then production accounts Neon.
3. Redeploy accounts (staging → production).
4. Set `KEYS_INTROSPECT_SECRET` on accounts; set `ANALYTICS_API_KEY` after creating the accounts key.
5. For each app: `create` → save plaintext to a mode-600 file → `push --apply` → `verify` → delete the file.
6. Redeploy the analytics dashboard so it can read `ANALYTICS_APP_KEY_*`.
7. Confirm App APIs cards on `https://analytics.lifesmartfinance.com` (missing keys show as `missing_key`, not a hard fail).
8. Rotate with `--overlap-hours 24`, push the new key (comma-join old,new on the app if you push manually), wait for the window, revoke old if still listed.

Existing login and SSO paths are unchanged.
