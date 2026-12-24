import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Every query to Neon is its own HTTP request, and a page asks the same questions many times over:
 * who is this, what may they do, which organisation. While one page is being read, each question
 * goes to the database once. Any write forgets the answers, and nothing outlives the request, so a
 * change of access still counts from the next one.
 */
const answers = new AsyncLocalStorage<Map<string, Promise<unknown>>>();

/** Admin and organisation pages read our own API as they are drawn, and share the same answers. */
export const readOnce = <T>(run: () => T): T =>
  answers.getStore() ? run() : answers.run(new Map(), run);

const READ = /^\s*(select|with)\b/i;
/** A word that writes, or that must run each time. Found inside a string too, which is only slower. */
const FRESH =
  /\b(insert|update|delete|merge|nextval|setval|random|gen_random_uuid|pg_\w+|clock_timestamp)\b/i;
/** Notes made while showing a page. They change no other table, so the other answers still hold. */
const NOTE = /^\s*INSERT INTO (admin_presence|mfa_grace)\b/;

interface Result {
  rows?: unknown[];
}
const copy = (row: unknown) =>
  Array.isArray(row) ? [...row] : row && typeof row === "object" ? { ...row } : row;

/** Callers may change the rows they are given, so each gets their own. */
const own = <T>(result: T): T =>
  (Array.isArray(result)
    ? result.map(copy)
    : { ...result, rows: (result as Result).rows?.map(copy) }) as T;

/** Wraps a driver's `query(text, params, options)`. */
export function remembering<R>(
  query: (text: string, params?: unknown[], options?: { arrayMode?: boolean }) => Promise<R>,
): typeof query {
  return async (text, params = [], options) => {
    const known = answers.getStore();
    if (!known) return query(text, params, options);
    if (!READ.test(text) || FRESH.test(text)) {
      try {
        return await query(text, params, options);
      } finally {
        const table = NOTE.exec(text)?.[1];
        for (const key of known.keys()) if (!table || key.includes(table)) known.delete(key);
      }
    }
    const key = JSON.stringify([text, params, options ?? null]);
    let answer = known.get(key) as Promise<R> | undefined;
    if (!answer) {
      answer = query(text, params, options);
      known.set(key, answer);
      answer.catch(() => known.delete(key));
    }
    return own(await answer);
  };
}

/** The same for a whole database client, which is what Drizzle takes. */
export function rememberingClient<C extends object>(client: C): C {
  type Query = Parameters<typeof remembering>[0];
  const query = remembering((...args) =>
    (Reflect.get(client, "query") as Query).apply(client, args),
  );
  return new Proxy(client, {
    get(target, name) {
      if (name === "query") return query;
      const value = Reflect.get(target, name) as unknown;
      return typeof value === "function" ? value.bind(target) : value;
    },
  });
}

/** For writes that do not go through `remembering`. */
export const forgetReads = () => answers.getStore()?.clear();
