import { initAnalytics, pageView, track } from "../src/lib/lifesmart-analytics";

// Only on pages of a deployment with an id. The helper asks before it counts anybody.
const { ga4, cfBeacon, privacyUrl, consentDomain } = document.documentElement.dataset;
const { consent } = initAnalytics({
  app: "accounts",
  audience: "teacher",
  ga4MeasurementId: ga4 || undefined,
  cloudflareBeaconToken: cfBeacon || undefined,
  privacyUrl: privacyUrl || "https://lifesmartfinance.com/privacy",
  consentCookieDomain: consentDomain || undefined,
});
// Signed in, the answer goes in their own list of what they agreed to.
if (document.querySelector(".shell")) {
  let last = consent.get().analytics;
  consent.onChange(({ analytics }) => {
    if (analytics === null || analytics === last) return;
    last = analytics;
    void fetch("/api/me/analytics-choice", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ allowed: analytics }),
    }).catch(() => undefined);
  });
}
// The other scripts ask for it by name, and do without when it is not here.
Object.assign(window, { lsAnalytics: { track, pageView } });
