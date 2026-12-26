import type { MouseEvent } from "react";

import { href, navigate, type Route } from "@/lib/router";

/** The LifeSmart wordmark, with the Analytics badge, used on every screen. */
export function Wordmark({ route }: { route?: Route }) {
  const to = route ? href({ name: "overview" }, route) : "/";
  return (
    <a
      href={to}
      className="wordmark"
      onClick={(e: MouseEvent<HTMLAnchorElement>) => {
        if (!route) return;
        e.preventDefault();
        navigate(to);
      }}
    >
      <img src="/lifesmart-mark.png" alt="" width={28} height={28} />
      LifeSmart
      <small>Analytics</small>
    </a>
  );
}
