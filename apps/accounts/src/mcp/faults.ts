/** What can go wrong with any endpoint, and what to do about it. */
import type { Endpoint, Fault } from "./types";

const always = () => true;
const reads = (e: Endpoint) => e.kind === "read";
const takes = (key: string) => (e: Endpoint) => key in e.input.shape;

export const STANDARD_FAULTS: (Fault & { for: (e: Endpoint) => boolean })[] = [
  {
    status: 400,
    code: "invalid_input",
    why: "The input does not fit the schema. issues names each field. Fix those and call again.",
    for: always,
  },
  {
    status: 400,
    code: "unknown_field",
    why: "fields names something the answer does not have. allowed lists what it does.",
    for: takes("fields"),
  },
  {
    status: 400,
    code: "invalid_cursor",
    why: "The cursor was changed or belongs to another list. Start again without one.",
    for: takes("cursor"),
  },
  {
    status: 400,
    code: "range_too_wide",
    why: "from and to are too far apart. Ask for shorter stretches, one after another.",
    for: (e) => Boolean(e.maxDays),
  },
  {
    status: 400,
    code: "confirm_required",
    why: "confirm was not true. Check with the person, then send confirm: true and a reason.",
    for: (e) => e.kind === "destructive",
  },
  {
    status: 401,
    code: "invalid_token",
    why: "The token is missing, unknown, revoked or out of date. Make a new one at /admin/mcp.",
    for: always,
  },
  {
    status: 403,
    code: "mcp_developer_only",
    why: "The account behind the token is not the developer's, or is unverified or disabled. A new token does not help.",
    for: always,
  },
  {
    status: 403,
    code: "missing_scope",
    why: "The token may not do this kind of call. need says which scope. Make a token that has it.",
    for: always,
  },
  {
    status: 403,
    code: "endpoint_not_allowed",
    why: "The token's permissions list limits this kind to other endpoints. allowed names the ones it may call.",
    for: always,
  },
  {
    status: 404,
    code: "not_found",
    why: "Nothing has that id. It may have been removed, so list again.",
    for: (e) => e.path.includes(":"),
  },
  {
    status: 409,
    code: "conflict",
    why: "It changed since you read it, or something with that name exists. Read it again.",
    for: (e) => !reads(e),
  },
  {
    status: 429,
    code: "rate_limited",
    why: "More than 120 calls a minute or 30 in five seconds with this token, or more than 30 staff changes in a minute. Wait for retry-after seconds, or a minute.",
    for: always,
  },
  {
    status: 500,
    code: "internal",
    why: "Our fault, and already reported. Try once more. If it repeats, send the x-request-id header.",
    for: always,
  },
];
