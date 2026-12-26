/** Every endpoint there is. Adding one here adds its tool, its route, its documents and its tests. */
import { accountEndpoints } from "./endpoints/account";
import { peopleEndpoints } from "./endpoints/people";
import { orgEndpoints } from "./endpoints/orgs";
import { portalEndpoints } from "./endpoints/portal";
import { inviteEndpoints } from "./endpoints/invites";
import { roleEndpoints } from "./endpoints/roles";
import { billingEndpoints } from "./endpoints/billing";
import { governanceEndpoints } from "./endpoints/governance";
import { siteEndpoints } from "./endpoints/site";
import { logEndpoints } from "./endpoints/logs";
import { analyticsEndpoints } from "./endpoints/analytics";
import { developerEndpoints } from "./endpoints/developer";
import { metaEndpoints } from "./endpoints/meta";
import type { Endpoint } from "./types";

export const REGISTRY: readonly Endpoint[] = [
  ...metaEndpoints(() => REGISTRY),
  ...accountEndpoints,
  ...peopleEndpoints,
  ...roleEndpoints,
  ...orgEndpoints,
  ...portalEndpoints,
  ...inviteEndpoints,
  ...billingEndpoints,
  ...governanceEndpoints,
  ...siteEndpoints,
  ...analyticsEndpoints,
  ...logEndpoints,
  ...developerEndpoints,
];

const byName = new Map(REGISTRY.map((e) => [e.name, e]));
export const findEndpoint = (name: string) => byName.get(name);

/** Fixed words win over `:parts`, so /users/export can never be read as a person's id. */
const routes = REGISTRY.map((endpoint) => ({ endpoint, parts: endpoint.path.split("/") })).sort(
  (a, b) => a.endpoint.path.split(":").length - b.endpoint.path.split(":").length,
);

export function matchEndpoint(method: string, path: string) {
  const parts = path.split("/");
  for (const route of routes) {
    if (route.endpoint.method !== method || route.parts.length !== parts.length) continue;
    const params: Record<string, string> = {};
    const same = route.parts.every((part, i) => {
      if (!part.startsWith(":")) return part === parts[i];
      if (!parts[i]) return false;
      try {
        params[part.slice(1)] = decodeURIComponent(parts[i]!);
      } catch {
        return false;
      }
      return true;
    });
    if (same) return { endpoint: route.endpoint, params };
  }
  return null;
}
