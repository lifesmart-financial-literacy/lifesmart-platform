# The developer MCP server and API

Everything accounts.lifesmartfinance.com can do, for one developer's own programs: an MCP server for assistants, and the same endpoints over plain HTTP.

It is locked to **one account**, the first permanent owner in `packages/permissions`. Being an owner or an admin is not enough. Everybody else gets a 403 from the API and a plain 404 from the pages.

- [Connect a program](#connect-a-program)
- [Tokens](#tokens)
- [How a call works](#how-a-call-works)
- [Reading without waste](#reading-without-waste)
- [Changing things](#changing-things)
- [What is not offered](#what-is-not-offered)
- [Add an endpoint](#add-an-endpoint)
- [Rules that must stay true](#rules-that-must-stay-true)
- [When something goes wrong](#when-something-goes-wrong)

The reference for every endpoint is at `/admin/mcp` on the site, and in [mcp-openapi.json](mcp-openapi.json). The rules every endpoint follows are in [mcp-contract.md](mcp-contract.md).

## Connect a program

1. Open **Admin, Developer MCP** and choose **New token**. Give it only the scopes that program needs.
2. Copy the token. You can copy it again from the token's page later. Put it in an environment variable named `LIFESMART_ACCOUNTS_TOKEN`. Do not write it in a settings file.

**Claude Code**, in `.mcp.json` in the folder you work in:

```json
{
  "mcpServers": {
    "lifesmart-accounts": {
      "type": "http",
      "url": "https://accounts.lifesmartfinance.com/api/mcp",
      "headers": { "Authorization": "Bearer ${LIFESMART_ACCOUNTS_TOKEN}" }
    }
  }
}
```

**Cursor**, in `.cursor/mcp.json`:

```json
{
  "mcpServers": {
    "lifesmart-accounts": {
      "url": "https://accounts.lifesmartfinance.com/api/mcp",
      "headers": { "Authorization": "Bearer ${env:LIFESMART_ACCOUNTS_TOKEN}" }
    }
  }
}
```

**Antigravity, and anything that runs a command.** `apps/accounts/scripts/mcp-stdio.mjs` passes messages between the program and the server. It needs Node 22 and nothing installed.

```json
{
  "mcpServers": {
    "lifesmart-accounts": {
      "command": "node",
      "args": ["/path/to/lifesmart-platform/apps/accounts/scripts/mcp-stdio.mjs"]
    }
  }
}
```

**A terminal**

```bash
curl "https://accounts.lifesmartfinance.com/api/mcp/v1/users?limit=10&fields=id,email" \
  -H "Authorization: Bearer $LIFESMART_ACCOUNTS_TOKEN"
```

### The five tools

There are over two hundred endpoints. Listing them all would fill an assistant's memory before it did anything, so it sees five tools:

| Tool                         | What it is for                                         |
| ---------------------------- | ------------------------------------------------------ |
| `accounts_whoami`            | Which account and token this is, and what it may do    |
| `accounts_health`            | Whether the site and its database are well             |
| `accounts_list_endpoints`    | Names and one-line summaries, by category, kind, words |
| `accounts_describe_endpoint` | Everything about one endpoint                          |
| `accounts_call_endpoint`     | Calls one by name                                      |

Every endpoint can also be called as a tool by its own name. To have them listed, add `?tools=all` to the address, or some categories: `?tools=orgs,billing`. For the script, set `LIFESMART_ACCOUNTS_TOOLS`.

## Tokens

| Scope         | Lets it                                                                                        |
| ------------- | ---------------------------------------------------------------------------------------------- |
| `read`        | Look at things                                                                                 |
| `write`       | Make everyday changes that can be put back                                                     |
| `destructive` | Take things away or change who can get in. Each call also needs `confirm: true` and a `reason` |

- A token lasts 30 days by default. Choose between 1 and 90 days, or set it to never end. You can change its name, scopes and expiration from its page. Ten can work at once.
- Making, replacing or copying one asks you to prove it is you, because a token skips that step later.
- Revoking one works at once, and never asks for anything first.
- The database keeps a hash to check the token and an encrypted copy so you can copy it again. An older token made before copies were kept must be replaced before it can be copied.
- Every request made with a token is kept for 30 days and shown on its page, with daily charts, top endpoints, results, duration, address and a paged history.
- Within each scope category you can limit a token to individual endpoint names. An empty endpoint list for a category allows every endpoint of that kind. An **All permissions** switch grants every category and endpoint. You can change the list from the token's page at any time.
- Meta endpoints used for discovery stay available when a category is limited, so the program can still call \`accounts_list_endpoints\` and \`accounts_whoami\`.
- A token does not work on the site's other routes, and cannot make, list or replace tokens.

## How a call works

```mermaid
flowchart TD
  A[Program] -->|"Authorization: Bearer"| B{Token live?}
  B -->|no| X[401 invalid_token]
  B -->|yes| C{"The developer's account, verified and not disabled, right now?"}
  C -->|no| Y["403 mcp_developer_only, written to the activity log"]
  C -->|yes| D{Within the rate limit?}
  D -->|no| Z[429 with retry-after]
  D -->|yes| E{Scope, input, confirm}
  E -->|no| W[400 or 403]
  E -->|read| F[A narrow query of its own]
  E -->|change| G["The site's own route, as the token's owner"]
  F --> H[Cut to the documented fields]
  G --> H
```

The account is read from the database on every request, by joining the token to its owner. Changing the account's address, disabling it or losing its verified mark stops every token at the next call. Nothing in a request, such as an email address in a header or the body, is ever used to decide who is asking.

**Reads** run their own SQL, naming each column, so a list of people never loads what it does not show. **Changes** go through the same route the site's buttons use. Every rule, email, webhook and activity log entry is therefore the same as if you had pressed the button.

| File in `apps/accounts/src/mcp` | What it holds                                               |
| ------------------------------- | ----------------------------------------------------------- |
| `guard.ts`                      | The lock. The only place that decides who may pass          |
| `tokens.ts`                     | Making, checking, replacing and revoking tokens             |
| `types.ts`, `define.ts`         | What an endpoint is, and builders that enforce the contract |
| `endpoints/`                    | The endpoints                                               |
| `registry.ts`                   | All of them. Tools, routes, OpenAPI and pages come from it  |
| `call.ts`                       | Runs one: scope, input, output, audit                       |
| `requests.ts`                   | Request history and analytics for each token                |
| `routes.ts`, `rpc.ts`           | HTTP, and the MCP protocol                                  |
| `withheld.ts`                   | Every site route not offered, and why                       |

## Reading without waste

- Ask for the `fields` you need. Rows have few to begin with.
- Lists give 25 at a time. Follow `nextCursor` while `hasMore` is true. Do not raise `limit` to look for one thing; use the filters.
- When you check something again and again, send the last `ETag` as `If-None-Match`. The answer is a 304 with no body until something changes. Once a minute is plenty.
- `count=true` counts every matching row, which costs far more than a page. Leave it off.

A token may make 120 calls a minute, and 30 in any five seconds. The site also allows a person 30 staff changes a minute, however they are made.

## Changing things

- Read the thing first, and use the id from that answer.
- For a dangerous call, tell the person what will happen and get a yes before sending `confirm: true`. The `reason` goes in the activity log.
- If a change fails with a 500 or the connection drops, read before trying again. Endpoints marked idempotent are safe to repeat.
- Some organisation endpoints act as a member of the organisation. They answer 403 or 404 until the account is one.

The activity log has an entry named `mcp.call` for each change, each call refused for its scope and each look at anything but your own account, with the token's id, beside the change's own entry. Refused accounts are `mcp.denied`.

## What is not offered

`withheld.ts` lists each route and its reason. In short: anything whose answer is a new secret (making or replacing API keys, app secrets and webhook secrets), links that work for whoever holds them, whole-file exports, pictures, and signing in. An assistant keeps a transcript, and these must not be in one. Revoking a key, or changing its limits, is offered.

## Add an endpoint

1. Add it to a file in `endpoints/`, using `list`, `one`, `change` or `via` from `define.ts`. The types ask for every piece of documentation.
2. Put the site routes it replaces in `covers`.
3. Run the tests. They fail if anything is missing: a description, an error, an example, the cost.
4. Update the OpenAPI copy: `npx vitest run test/mcp-registry.test.ts -u`, in `apps/accounts`. Read the difference.

A new route on the site also fails the tests until an endpoint covers it or `withheld.ts` says why not.

## Rules that must stay true

- `assertHumzaDeveloperAccess` runs on every request, against the account as it is in the database. Never cache its answer.
- The address is fixed in code. Do not make it a setting.
- Never select `*`, and never return a secret, a hash, a private key or a webhook secret.
- Never log a token, or put one in an error.
- The encrypted copy of a developer token is readable only by the developer on the site. A token cannot read it through the API.
- Changes go through the site's own route. Do not write to a table from an endpoint.
- A refused account is told only that it is refused.

## When something goes wrong

| You see                       | Why, and what to do                                                                                                        |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------- |
| 401 `invalid_token`           | It is missing, mistyped, revoked or past its date. Check the variable is set where the program runs, then make a new token |
| 403 `mcp_developer_only`      | The account is not the developer's, is unverified or is disabled. A new token will not help                                |
| 403 `missing_scope`           | `need` names the scope. Make a token that has it                                                                           |
| 403 `endpoint_not_allowed`    | `allowed` lists the endpoints that category may call. Edit the token's permissions or replace it                           |
| 403 `forbidden_origin`        | A web page made the call. Use a program                                                                                    |
| 400 `unknown_field`           | `allowed` lists the fields there are                                                                                       |
| 400 `confirm_required`        | Get a yes from the person, then send `confirm: true` and a `reason`                                                        |
| 429 `rate_limited`            | Wait for the seconds in `retry-after`                                                                                      |
| 503 `unavailable`             | The database could not be reached. Nothing was done. Try in a minute                                                       |
| 500 `internal`                | Our fault, and reported. Quote the `x-request-id` header                                                                   |
| `STEP_UP_REQUIRED` on a token | Confirm it is you on the page, then try again                                                                              |
| The page is a 404             | You are signed in as somebody else, or the address is not verified                                                         |
| No tools in the program       | Restart it. For the script, run it in a terminal: it says if the token is missing                                          |
