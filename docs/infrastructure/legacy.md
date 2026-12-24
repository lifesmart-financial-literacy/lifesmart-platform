# Old paths, and when they go

What Accounts still carries from before access levels, organisations and single sign-on. Each has
an owner and a date. On that date the owner either removes it or writes down here why it stays.

| What                                | Now                               | Owner | Remove by        |
| ----------------------------------- | --------------------------------- | ----- | ---------------- |
| `user.role = 'admin'`               | Decides nothing. A copy only      | Humza | Done (see below) |
| A person's own organisation label   | LifeSmart staff only              | Humza | 31 March 2027    |
| Moving Firebase accounts at sign-in | Runs when an account is not found | Humza | 30 June 2027     |

## The admin column

One column used to make somebody an admin, beside the access levels that replaced it. A person could
lose the Admin level and stay an admin. Now only access levels count. Migration
`0030_admin_flag.sql` gives the Admin level to any member of staff who had the column and no level,
so nobody loses access.

The column itself stays. It belongs to Better Auth's admin plugin, which we use to turn accounts
off, and it copies the access level each time that changes.

## The organisation label

`user.organisation` is text people typed about themselves. For anyone in an organisation the real
name is shown and sent to apps, and the box cannot be edited. Staff still have it as a team name.

To remove it: check that no app reads the label for staff, drop the box from Profile, the filter in
Admin and the fallback in `src/staff.ts`, then drop the column. This says how many still use it:

```sql
SELECT count(*) FROM "user" WHERE principal = 'employee' AND coalesce(organisation, '') <> '';
```

## Moving Firebase accounts

LifeSmart Home had its own accounts. The first time one of those people signs in here, their
password is checked with Firebase and an account is made (`src/migration.ts`). Every sign-in with an
unknown address therefore also asks Firebase, so it should not stay for ever.

Each move writes `legacy.firebase_account_moved` to the log. This shows them by month:

```sql
SELECT date_trunc('month', created_at) AS month, count(*) FROM firebase_link GROUP BY 1 ORDER BY 1;
```

When a month has had none, or on the date above:

1. Email the Home accounts that have not moved, and give them 30 days.
2. Remove `LEGACY_FIREBASE_WEB_API_KEY` from `wrangler.toml` and release. That turns it off, and
   putting it back turns it on again. Anyone left can use "Forgot password" once they are invited.
3. A month later delete `src/migration.ts` and `src/firebase/legacy.ts`.

`firebase_link` and `src/firebase/serviceAccount.ts` stay: Home still signs people in to Firestore
with them.
