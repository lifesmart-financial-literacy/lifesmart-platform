# Releasing the accounts app

```bash
npm run ship -- staging
npm run ship -- production
```

Both run the same steps, from `apps/accounts` on a desktop or in GitHub Actions
(**Accounts staging deploy** by itself after a merge, **Accounts production deploy** by hand):

1. Stop if anything is not committed.
2. For production, stop unless staging is running the same commit. To ship anyway, for an urgent
   fix while staging is down, give `--reason "..."`. It is kept with the version in Cloudflare.
3. Note the version that is live, apply migrations, and check that the database is ready.
4. Deploy, with the secrets in the same step.
5. Test the live site from outside: health, database, the sign-in page with its styles and scripts,
   the answer apps get for somebody signed out, sign-in for connected apps, and that admin is
   closed. `npm run smoke -- <address>` does this part alone, at any time.
6. If a test fails, put the earlier version back, test again, and fail loudly.
7. Write what changed since the version before, and how to go back.

**Migrations are not undone.** The earlier version has to work with the newer database, so a
migration may only add. Remove a column in a later release than the one that stops using it.

**When Cloudflare's bot check answers**, the tests say nothing either way, so the release stays and
says "not tested". Open the site and sign in. For staging, set the repository variable
`ACCOUNTS_STAGING_WORKERS_DEV_URL` to an address the check does not cover.

## Approval

GitHub asks for approval when the `production` environment has reviewers: **Settings, Environments,
production, Required reviewers**. Only a repository admin can set it. Limit the same environment to
the `main` branch. Until then, anyone who can run workflows can release by typing `deploy`.

On a desktop there is no second person to ask, so keep that for when Actions is not available.
