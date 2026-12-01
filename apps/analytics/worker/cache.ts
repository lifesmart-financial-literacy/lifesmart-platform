/**
 * Edge cache for upstream API results so a dashboard refresh does not hit GA4, GraphQL or D1
 * every time. Uses the colo's Cache API (only on custom domains; workers.dev skips it) plus a
 * small per-isolate memory layer. Keys never include who asked: every allowed viewer sees the
 * same aggregate numbers, and the permission check happens before the cache is read.
 */
const memory = new Map<string, { expires: number; value: unknown }>();
const ORIGIN = "https://analytics-cache.lifesmart.internal";

export interface CacheOptions {
  ttlSeconds: number;
  ctx?: Pick<ExecutionContext, "waitUntil">;
  /** Bypass reading (still writes). */
  refresh?: boolean;
}

function cacheApi(): Cache | null {
  try {
    return typeof caches !== "undefined" ? (caches as unknown as { default: Cache }).default : null;
  } catch {
    return null;
  }
}

export async function cached<T>(
  key: string,
  opts: CacheOptions,
  load: () => Promise<T>,
): Promise<T> {
  const now = Date.now();
  const url = `${ORIGIN}/${encodeURIComponent(key)}`;
  if (!opts.refresh) {
    const hit = memory.get(key);
    if (hit && hit.expires > now) return hit.value as T;
    const edge = cacheApi();
    if (edge) {
      const res = await edge.match(url).catch(() => undefined);
      if (res) {
        const value = (await res.json()) as T;
        memory.set(key, { expires: now + opts.ttlSeconds * 1000, value });
        return value;
      }
    }
  }
  const value = await load();
  memory.set(key, { expires: now + opts.ttlSeconds * 1000, value });
  if (memory.size > 200) memory.delete(memory.keys().next().value as string);
  const edge = cacheApi();
  if (edge) {
    const put = edge.put(
      url,
      new Response(JSON.stringify(value), {
        headers: {
          "content-type": "application/json",
          "cache-control": `public, max-age=${opts.ttlSeconds}`,
        },
      }),
    );
    if (opts.ctx) opts.ctx.waitUntil(put.catch(() => undefined));
    else await put.catch(() => undefined);
  }
  return value;
}

export function clearMemoryCache(): void {
  memory.clear();
}
