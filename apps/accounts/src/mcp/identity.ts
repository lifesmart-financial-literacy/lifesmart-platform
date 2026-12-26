/**
 * Who a request made by the MCP server is acting as.
 *
 * Changes made through MCP run through the same routes a person's browser uses, in process, so
 * every rule, protection and audit entry on those routes applies to them too. Those routes ask
 * Better Auth who is signed in. For a request the dispatcher built itself, the answer comes from
 * here instead.
 *
 * The mark is on the `Headers` object in memory. It is not a header, so nothing sent over the
 * network can create one, whatever it says.
 */
import type { Auth } from "../auth";

export interface McpCaller {
  tokenId: string;
  user: {
    id: string;
    email: string;
    emailVerified: boolean;
    name: string;
    image: string | null;
    role: string | null;
    banned: boolean;
    twoFactorEnabled: boolean;
    createdAt: Date;
    updatedAt: Date;
  };
  /** When the token stops working. Null when it never ends. */
  expiresAt: Date | null;
}

const callers = new WeakMap<Headers, McpCaller>();

/** Only the dispatcher calls this, after the owner lock has said yes. */
export const actAs = (headers: Headers, caller: McpCaller) => void callers.set(headers, caller);

export const mcpCaller = (headers: Headers): McpCaller | undefined => callers.get(headers);

/** Bulk actions call other routes in process. They stay the same person when they do. */
export function carryCaller(from: Headers, to: Headers) {
  const caller = callers.get(from);
  if (caller) callers.set(to, caller);
}

const PREFIX = "mcp:";
export const mcpSessionId = (tokenId: string) => `${PREFIX}${tokenId}`;
/** Real session ids are random letters and numbers, so none can start like this. */
export const isMcpSession = (sessionId: string) => sessionId.startsWith(PREFIX);

/**
 * What the routes see as the session. `createdAt` is now, which counts as a recent proof of
 * identity: making a token asks for that proof, and the calls that need one also need the
 * `destructive` scope, `confirm: true` and a reason.
 */
function standIn(caller: McpCaller) {
  const now = new Date();
  return {
    user: caller.user,
    session: {
      id: mcpSessionId(caller.tokenId),
      userId: caller.user.id,
      token: "",
      createdAt: now,
      updatedAt: now,
      expiresAt: caller.expiresAt ?? new Date("9999-12-31T23:59:59.000Z"),
      ipAddress: null,
      userAgent: null,
      impersonatedBy: null,
    },
  };
}

/** Better Auth, except that a request the dispatcher marked is signed in as the token's owner. */
export function withMcpCaller(auth: Auth): Auth {
  const real = auth.api.getSession.bind(auth.api);
  const getSession = (input: { headers: Headers }) => {
    const caller = mcpCaller(input.headers);
    return caller ? Promise.resolve(standIn(caller)) : real(input as Parameters<typeof real>[0]);
  };
  const api = Object.create(auth.api as object, { getSession: { value: getSession } });
  return Object.create(auth as object, { api: { value: api } }) as Auth;
}
