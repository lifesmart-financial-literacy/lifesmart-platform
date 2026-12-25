# LifeSmart status

`status.lifesmartfinance.com`. Every minute it uses LifeSmart Accounts the way a person or an app
would. When that fails twice in a row it says so on the page and tells us.

| Shown as               | What it does                                                           |
| ---------------------- | ---------------------------------------------------------------------- |
| Signing in             | Opens the sign-in page, and asks Accounts whether its database answers |
| Staying signed in      | Asks who is signed in, as every app does. The answer has to be nobody  |
| Opening LifeSmart apps | Reads the sign-in settings that apps use, and the keys they check with |

It shares nothing with Accounts: its own Worker, its own storage, its own email key. The checks are in
`src/checks.ts`. To watch something else, add it there.

## When you are told

- Down: after two failures, so within about two minutes. One message, however much is down.
- Still down: every hour.
- Working again: after two good checks.
- A message that does not get through is tried again every minute for a day.

The message says why. The page does not.

## Setting it up

Needed once for each environment. **Do this before Accounts is released with the link to it.**

1. Put who should be told in `ALERT_EMAILS` in `wrangler.toml`.
2. Make an API key in Resend that can only send, then run
   `npx wrangler secret put RESEND_API_KEY`. For staging, add `--env staging` to each command here.
3. Better still, add a second way that does not need email: `ALERT_WEBHOOK_URL`, from Slack, Teams or
   Google Chat.
4. Set `NOTICE_KEY` to 32 or more random characters, and keep it where you can get at it when Accounts
   is down.
5. **Watch the watcher.** Make a free check at a service that is not on Cloudflare and tells you when
   it stops hearing from something, such as Healthchecks.io or Better Stack. Set `HEARTBEAT_URL` to
   the address it gives you. Without this nobody is told if Cloudflare itself is down, because
   this app and Accounts are both on it.
6. Deploy: `npm run deploy:status` from the root, or run "Status production deploy" in Actions.
7. Check that you are told: on staging, set `ACCOUNTS_URL` to an address that does not work, deploy, and
   wait two minutes. Then put it back.

## If the checks are blocked

Bot Fight Mode is on for our addresses, and can turn away anything that is not a browser. The page then
says "We cannot tell right now", and you get "Cannot check LifeSmart Accounts" after five minutes.
**Look for this the first time you deploy.** On our plan Bot Fight Mode cannot be told to skip one
visitor, so choose one:

- Turn on Super Bot Fight Mode or bot management, which can skip `LifeSmart-Status`.
- Give Accounts a `workers.dev` address and point `ACCOUNTS_URL` here at it. The "wrong issuer"
  check in `src/checks.ts` then needs the public address beside it.

## Saying something on the page

```bash
curl -X POST https://status.lifesmartfinance.com/notices -H "Authorization: Bearer $NOTICE_KEY" -d '{"title":"We are working on it","text":"Signing in is not working. We expect to be back by 3pm."}'
```

The answer has an id. To take it down:

```bash
curl -X DELETE https://status.lifesmartfinance.com/notices/1 -H "Authorization: Bearer $NOTICE_KEY"
```

## Working on it

```bash
npm run dev
```

It opens on port 8790. Locally nothing runs every minute, so open `/__scheduled` for each check.
`/status.json` has everything the page does.
