import type { Account, AccountsServer, Need } from "./index.js";
import { refusal } from "./index.js";

/** The parts of Hono's context we use, so this package does not depend on Hono. */
interface Context {
  req: { raw: Request; url: string };
  set: (key: "account", value: Account) => void;
  json: (body: unknown, status: 401 | 403) => Response;
  redirect: (url: string) => Response;
}

/**
 * Lets a request through when the person is signed in and has what `need` asks for, and puts them
 * in `c.get("account")`. Pages are sent to sign in. API calls get a 401 or 403.
 */
export function requireAccount(accounts: AccountsServer, need: Need = {}) {
  return async (c: Context, next: () => Promise<void>): Promise<Response | void> => {
    const account = await accounts.getAccount(c.req.raw);
    const no = refusal(account, need);
    if (no) {
      const page = c.req.raw.headers.get("accept")?.includes("text/html");
      return no.status === 401 && page && c.req.raw.method === "GET"
        ? c.redirect(accounts.signInUrl(c.req.url))
        : c.json({ error: no.code, message: no.message }, no.status as 401 | 403);
    }
    c.set("account", account!);
    await next();
  };
}
