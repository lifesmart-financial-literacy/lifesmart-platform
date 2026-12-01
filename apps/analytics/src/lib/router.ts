import { useEffect, useState } from "react";

/** Tiny history router: "/" and "/apps/:id", with ?range= kept in the URL. */
export interface Route {
  name: "overview" | "app";
  appId?: string;
  range: 7 | 28 | 90;
}

function parse(): Route {
  const url = new URL(window.location.href);
  const r = Number(url.searchParams.get("range"));
  const range = (r === 7 || r === 90 ? r : 28) as Route["range"];
  const m = url.pathname.match(/^\/apps\/([a-z0-9-]+)\/?$/);
  return m ? { name: "app", appId: m[1], range } : { name: "overview", range };
}

export function href(route: Partial<Route>, current: Route): string {
  const next = { ...current, ...route };
  const path = next.name === "app" && next.appId ? `/apps/${next.appId}` : "/";
  return next.range === 28 ? path : `${path}?range=${next.range}`;
}

export function navigate(to: string) {
  window.history.pushState({}, "", to);
  window.dispatchEvent(new PopStateEvent("popstate"));
  window.scrollTo({ top: 0 });
}

export function useRoute(): Route {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => setRoute(parse());
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  return route;
}
