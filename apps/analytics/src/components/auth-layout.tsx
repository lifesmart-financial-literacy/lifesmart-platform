import type { ReactNode } from "react";

import { ThemeToggle } from "@/components/theme-toggle";
import { Wordmark } from "@/components/wordmark";
import type { MeResponse } from "@/lib/api";

/** Signed-out frame: one task, one glass column, matching the accounts sign-in pages. */
export function AuthLayout({
  me,
  children,
  version = true,
}: {
  me?: MeResponse;
  children: ReactNode;
  version?: boolean;
}) {
  return (
    <div className="auth-shell">
      <header className="auth-bar">
        <Wordmark />
        <ThemeToggle />
      </header>
      <main className="auth-main">
        {children}
        {version && me && (
          <p className="auth-foot">
            {me.version} · {me.env}
          </p>
        )}
      </main>
    </div>
  );
}
