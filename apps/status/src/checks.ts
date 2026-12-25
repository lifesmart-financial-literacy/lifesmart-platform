/** What is checked, and how. A check passes when somebody could really use the thing. */

export type Fetch = (url: string, init?: RequestInit) => Promise<Response>;

export interface Service {
  id: string;
  /** Said to anybody. */
  name: string;
  about: string;
  check: (get: (path: string) => Promise<Response>, base: string) => Promise<void>;
}

export interface Result {
  id: string;
  ok: boolean;
  /** Cloudflare turned the check away as a robot, so it says nothing about people. */
  blocked?: boolean;
  /** For staff only. Never shown on the page. */
  error?: string;
}

/** Slower than this is as good as down for somebody trying to sign in. */
export const TIMEOUT_MS = 10_000;

class Blocked extends Error {}

const DISCOVERY = "/api/auth/.well-known/openid-configuration";

async function ok(res: Response, path: string) {
  if (res.status !== 200) throw new Error(`${path} answered ${res.status}`);
  return res;
}

async function json(res: Response, path: string): Promise<unknown> {
  await ok(res, path);
  try {
    return await res.json();
  } catch {
    throw new Error(`${path} did not answer with JSON`);
  }
}

export const SERVICES: Service[] = [
  {
    id: "sign-in",
    name: "Signing in",
    about: "The sign-in page, and the database behind it",
    async check(get) {
      const page = await (await ok(await get("/sign-in"), "/sign-in")).text();
      if (!page.includes("<form")) throw new Error("/sign-in has no form on it");
      // This one also asks the database. The page alone does not need it.
      const path = "/api/health/ready";
      const res = await get(path);
      if (res.status === 200) return;
      const body = (await res.json().catch(() => null)) as {
        checks?: { name: string; ok: boolean }[];
      } | null;
      const failing = body?.checks?.filter((c) => !c.ok).map((c) => c.name) ?? [];
      throw new Error(
        `${path} answered ${res.status}${failing.length ? `: ${failing.join(", ")}` : ""}`,
      );
    },
  },
  {
    id: "session",
    name: "Staying signed in",
    about: "Apps asking who is signed in",
    async check(get) {
      const path = "/api/auth/get-session";
      const body = await json(await get(path), path);
      if (body !== null) throw new Error(`${path} says somebody is signed in when nobody is`);
    },
  },
  {
    id: "apps",
    name: "Opening LifeSmart apps",
    about: "Signing in to an app with a LifeSmart account",
    async check(get, base) {
      const found = (await json(await get(DISCOVERY), DISCOVERY)) as {
        issuer?: string;
        jwks_uri?: string;
      };
      // Apps refuse a sign-in when this is not exactly right.
      if (found.issuer !== `${base}/api/auth`) {
        throw new Error(`${DISCOVERY} gives the wrong issuer: ${found.issuer}`);
      }
      if (!found.jwks_uri?.startsWith(`${base}/`)) {
        throw new Error(`${DISCOVERY} gives the wrong place for keys: ${found.jwks_uri}`);
      }
      const path = found.jwks_uri.slice(base.length);
      const { keys } = (await json(await get(path), path)) as { keys?: unknown[] };
      if (!keys?.length) throw new Error(`${path} has no keys`);
    },
  },
];

export async function runChecks(fetcher: Fetch, accountsUrl: string): Promise<Result[]> {
  const base = accountsUrl.replace(/\/$/, "");
  return Promise.all(
    SERVICES.map(async ({ id, check }) => {
      const signal = AbortSignal.timeout(TIMEOUT_MS);
      const get = async (path: string) => {
        const res = await fetcher(`${base}${path}`, {
          signal,
          redirect: "manual",
          headers: { "user-agent": "LifeSmart-Status", "cache-control": "no-cache" },
        });
        if (res.headers.has("cf-mitigated")) {
          throw new Blocked("Cloudflare's bot protection stopped the check");
        }
        return res;
      };
      try {
        await check(get, base);
        return { id, ok: true };
      } catch (error) {
        const { name, message } = error as Error;
        const late = name === "TimeoutError" || name === "AbortError";
        return {
          id,
          ok: false,
          ...(error instanceof Blocked && { blocked: true }),
          error: late ? `No answer in ${TIMEOUT_MS / 1000} seconds` : message,
        };
      }
    }),
  );
}
