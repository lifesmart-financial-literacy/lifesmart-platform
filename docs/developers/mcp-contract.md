# The contract for developer endpoints

Every endpoint of the [developer MCP server](mcp.md) keeps to these rules. The builders in `apps/accounts/src/mcp/define.ts` apply them and `test/mcp-registry.test.ts` checks them, so an endpoint that breaks one does not merge.

## Reading

| Rule         | What it means                                                                                                                        |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------------ |
| Columns      | Each is named in the SQL. No `SELECT *`                                                                                              |
| Lists        | Few fields, enough to choose a row. The endpoint for one thing has the detail                                                        |
| `fields`     | Names separated by commas, or a list. Only those columns are read. An unknown one is a 400 that says which are allowed               |
| Pages        | `{ items, nextCursor, hasMore }`. 25 rows, and at most 100. Anything else is a 400, not a quiet change                               |
| Cursors      | They mark the last row, so a page costs the same however deep it is and a new row does not shift the next. Treat them as opaque      |
| Counting     | Only with `count=true`, which adds `total`                                                                                           |
| Dates        | ISO 8601. Logs and analytics read 30 days unless told otherwise, and each has a longest range. A wider one is a 400 `range_too_wide` |
| Not modified | A GET has an `ETag`. Send it as `If-None-Match` for a 304 with no body                                                               |
| Cost         | The documentation says which tables it reads, which columns and how many rows                                                        |
| Left out     | The documentation says what is missing from the answer and why. Secrets, hashes and keys are never there                             |

## Changing

| Kind          | Scope         | Also needs                                             |
| ------------- | ------------- | ------------------------------------------------------ |
| `write`       | `write`       | Nothing                                                |
| `destructive` | `destructive` | `confirm: true` and a `reason` of at least a few words |

- `destructive` is anything that removes something, or changes who can get in or what they can do.
- It runs the site's own route as the token's owner, so the site's rules, emails and activity log entries apply.
- `mcp.call` is written for each one, and for reads of anything but your own account, with the token, the endpoint, the status and the reason. It never holds what was sent.

## Errors

`{ "error": "a_code", "message": "What went wrong and what to do" }`. The code does not change, so branch on that. The documentation of each endpoint lists every code it can give.

| Status | Means                                                |
| ------ | ---------------------------------------------------- |
| 400    | The input is wrong. Fix it before trying again       |
| 401    | No live token                                        |
| 403    | The account, or the token's scope, does not allow it |
| 404    | Nothing has that id                                  |
| 409    | It clashes with how things are now. Read again       |
| 429    | Too many calls. `retry-after` says how long to wait  |
| 500    | Our fault. Read before repeating a change            |
| 503    | The database could not be reached. Nothing was done  |

## Limits

| Limit                        | Per     | Amount             |
| ---------------------------- | ------- | ------------------ |
| Calls                        | Token   | 120 a minute       |
| Burst                        | Token   | 30 in five seconds |
| Staff changes, from anywhere | Person  | 30 a minute        |
| The body of a request        | Call    | 100 KB             |
| Entries for refused accounts | Account | 20 an hour         |

The limits are in `apps/accounts/src/rate-limit.ts`.

## Documentation

Each endpoint must have a summary, a description, when to use it and when not, a description of every input and output, its cost, what it leaves out, its errors, its effects, its activity log entries and an example that fits its own schema. OpenAPI, the MCP tools and the pages at `/admin/mcp` are all made from that, so there is nowhere else to write it.
