import { useEffect, useState } from "react";
import { flushSync } from "react-dom";

/** Tiny history router: "/" and "/apps/:id", with ?range= kept in the URL. */
export interface Route {
  name: "overview" | "app";
  appId?: string;
  range: 7 | 28 | 90;
}

type ViewTransitionDocument = Document & {
  startViewTransition?: (callback: () => void) => { finished?: Promise<unknown> };
};

let inTransition = false;

function prefersReducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Same-document View Transition, with an instant fallback for older browsers and reduced motion. */
function withViewTransition(update: () => void): void {
  const doc = document as ViewTransitionDocument;
  if (inTransition || typeof doc.startViewTransition !== "function" || prefersReducedMotion()) {
    update();
    return;
  }
  inTransition = true;
  const transition = doc.startViewTransition(() => {
    flushSync(update);
  });
  Promise.resolve(transition?.finished).finally(() => {
    inTransition = false;
  });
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
  const currentPath = window.location.pathname;
  const nextPath = new URL(to, window.location.href).pathname;
  window.history.pushState({}, "", to);
  const change = () => window.dispatchEvent(new PopStateEvent("popstate"));
  // Page-to-page moves morph through a view transition; a range switch stays on the same page.
  if (nextPath === currentPath) change();
  else withViewTransition(change);
  window.scrollTo({ top: 0 });
}

export function useRoute(): Route {
  const [route, setRoute] = useState(parse);
  useEffect(() => {
    const on = () => withViewTransition(() => setRoute(parse()));
    window.addEventListener("popstate", on);
    return () => window.removeEventListener("popstate", on);
  }, []);
  return route;
}
