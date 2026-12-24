/** Consent-gated analytics, when the suite helper loaded. Never blocks anything. */
export function track(name: string, params: Record<string, string> = {}) {
  try {
    const w = window as { lsAnalytics?: { track?: (n: string, p: object) => void } };
    w.lsAnalytics?.track?.(name, params);
  } catch {
    // Analytics must not break sign-in.
  }
}
