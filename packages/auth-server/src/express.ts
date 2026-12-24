import type { Account, AccountsServer, Need } from "./index.js";
import { refusal } from "./index.js";

/** The parts of Express's request and response we use, so this package does not depend on it. */
interface Req {
  headers: { cookie?: string | undefined };
  account?: Account;
}
interface Res {
  status: (code: number) => { json: (body: unknown) => unknown };
}

/** Lets a request through when the person has what `need` asks for, and sets `req.account`. */
export function requireAccount(accounts: AccountsServer, need: Need = {}) {
  return async (req: Req, res: Res, next: (error?: unknown) => void): Promise<void> => {
    try {
      const account = await accounts.getAccount(req.headers.cookie ?? "");
      const no = refusal(account, need);
      if (no) {
        res.status(no.status).json({ error: no.code, message: no.message });
        return;
      }
      req.account = account!;
      next();
    } catch (error) {
      next(error);
    }
  };
}
