# Accounts Analytics API v1

Read-only aggregates for `accounts.lifesmartfinance.com`. No names, emails or other personal data.

Auth and shapes follow the shared suite spec (bot store `analytics-api-v1.md`).

## Auth

- Header `Authorization: Bearer <key>` or `X-API-Key: <key>`.
- Worker secret `ANALYTICS_API_KEY` (comma-separated values allowed for rotation).
- Missing secret → `503 { "error": "analytics_api_disabled" }`.
- Bad key → `401 { "error": "unauthorized" }`.
- CORS: only `https://analytics.lifesmartfinance.com` and `https://analytics-staging.lifesmartfinance.com`.

Set the secret with:

```sh
npx wrangler secret put ANALYTICS_API_KEY --name lifesmart-accounts
# staging:
npx wrangler secret put ANALYTICS_API_KEY --name lifesmart-accounts-staging
```

Or from the central CLI after `npm run keys -- create --app accounts …`:

```sh
npm run keys -- push --app accounts --key-file ~/secrets/accounts.analytics.key --env production --apply
```

## Endpoints

Base: `https://accounts.lifesmartfinance.com/api/analytics/v1`

### `GET /health` (no auth)

```json
{ "app": "accounts", "version": "1", "ok": true, "time": "…", "build": "…" }
```

### `GET /metrics`

List of metric names + one-line descriptions.

### `GET /summary?from=YYYY-MM-DD&to=YYYY-MM-DD`

Default range: last 28 calendar days, `Europe/London`.

```json
{
  "app": "accounts",
  "version": "1",
  "range": { "from": "2026-11-03", "to": "2026-12-01" },
  "generatedAt": "…",
  "metrics": {
    "users_total": 0,
    "users_created": 0,
    "sessions_created": 0,
    "sso_access_tokens": 0,
    "oauth_clients": 0,
    "roles": 0,
    "users_with_admin_role": 0,
    "users_banned": 0
  },
  "sources": ["neon:lifesmart-accounts"]
}
```

### `GET /timeseries?metric=users_created|sessions_created&from&to&interval=day|week`

### `GET /events?from&to&limit=`

Aggregated OIDC access-token counts by `client_id` as `sso_signin:<client_id>` — never raw rows.

## curl examples

```sh
curl -sS https://accounts.lifesmartfinance.com/api/analytics/v1/health

curl -sS -H "authorization: Bearer $ANALYTICS_API_KEY" \
  "https://accounts.lifesmartfinance.com/api/analytics/v1/summary?from=2026-11-01&to=2026-12-01"

curl -sS -H "x-api-key: $ANALYTICS_API_KEY" \
  "https://accounts.lifesmartfinance.com/api/analytics/v1/timeseries?metric=users_created&interval=day"
```

## Related

- Central keys: [API-KEYS.md](./API-KEYS.md)
- Dashboard App APIs source: `apps/analytics/worker/app-apis.ts`
