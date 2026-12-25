# Backups of the accounts database

Every other app depends on accounts to sign people in, so this is the database to be able to bring
back. There are two layers:

| What went wrong                               | Use                                   | We could lose  | Back within |
| --------------------------------------------- | ------------------------------------- | -------------- | ----------- |
| A bad change or a wrong delete, noticed today | Neon's own history (branch from then) | A few minutes  | 30 minutes  |
| Neon, or our Neon account, is gone            | Our own copy in R2                    | Up to 24 hours | 2 hours     |

These are proposed targets. They hold once the nightly job is running and a restore has been timed.
How far back Neon's history goes depends on the plan, so check it in the console.

## What the nightly job does

`.github/workflows/accounts-backup.yml` runs `npm run db:backup -- save` at 01:40 UTC:

1. Dumps the database, and counts every table at the same moment.
2. Restores that dump into an empty database, counts again, and has the audit log check its own
   chain. A dump that does not match is never kept.
3. Encrypts it with [age](https://age-encryption.org) to a public key. The private key is not in
   GitHub or Cloudflare, so neither can read a backup.
4. Uploads it to R2, downloads it again and compares.
5. Records it. **Admin, System** shows the last one, and owners are emailed when there has been none
   for 26 hours. That check runs in the app, so it works when GitHub Actions does not.

Who is signed in is left out on purpose, so after a restore everybody signs in again and no ended
session comes back.

## Setting it up (once)

1. On your own computer: `age-keygen -o accounts-backup.key`. Print it twice and seal it with the
   two [emergency envelopes](./environments-and-runbooks.md#emergency-access-to-accounts-nobody-can-get-into-admin).
   Then delete the file. Losing this key means losing every backup.
2. In Cloudflare, make an R2 bucket called `lifesmart-accounts-backups` in the EU jurisdiction. Add
   a lock rule of 30 days, so nobody can delete a recent backup, and a lifecycle rule that deletes
   after 35 days.
3. Make an API token that can only edit that bucket.
4. In GitHub, make an environment called `production-backup`, for the default branch only, with no
   approval. Give it the secrets `ACCOUNTS_DIRECT_DATABASE_URL` (Neon's address without `-pooler`,
   ideally a role that can only read, plus insert on `backup_run`), `CLOUDFLARE_API_TOKEN` and
   `CLOUDFLARE_ACCOUNT_ID`.
5. Add the repository variables `ACCOUNTS_BACKUP_RECIPIENT` (the public key, `age1...`) and
   `ACCOUNTS_BACKUP_BUCKET`. The job is off until the bucket is set.
6. Run it once by hand from the Actions tab, and look at **Admin, System**.

While Actions is blocked by billing, run the same command from a desktop with the variables listed
at the top of `apps/accounts/scripts/backup.mjs`.

## Restoring one

1. Say so on the status page, and stop releases.
2. Take the newest file: `npx wrangler r2 object get lifesmart-accounts-backups/accounts/<file> --file backup.age --remote`
3. Make a new, empty Neon database. The script refuses one that has tables.
4. Open an envelope and type the private key into a file.
5. `SCRATCH_DATABASE_URL=<new database> npm run db:backup -- restore --file backup.age --identity <key file>`
6. `DATABASE_URL=<new database> npm run db:migrate -- --check`
7. Point the Worker at it: `npx wrangler secret put DATABASE_URL`, then `npm run smoke -- https://accounts.lifesmartfinance.com`.
8. Delete the key file and `backup.age`. Tell people that they need to sign in again, and that
   changes since the time in the file name are gone.
9. The new database needs the same `BETTER_AUTH_SECRET` and `BETTER_AUTH_SECRETS`. Without them,
   two-step codes and organisations' sign-in cannot be read. Keep those with the private key.

## Every quarter

Do steps 2 to 6 with a spare database, with `DATABASE_URL` set to production so that it is
recorded. Write the time it took here, then delete the spare database. **Admin, System** shows
"Due" after 100 days.

| Date | Who | Size | Time taken | Problems |
| ---- | --- | ---- | ---------- | -------- |
|      |     |      |            |          |
