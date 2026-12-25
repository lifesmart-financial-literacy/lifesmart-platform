import { initAnalytics, pageView, track } from "../src/lib/lifesmart-analytics";

// Only on pages of a deployment with an id. The helper asks before it counts anybody.
const { ga4, cfBeacon, privacyUrl, consentDomain } = document.documentElement.dataset;
initAnalytics({
  app: "accounts",
  audience: "teacher",
  ga4MeasurementId: ga4 || undefined,
  cloudflareBeaconToken: cfBeacon || undefined,
  privacyUrl: privacyUrl || "https://lifesmartfinance.com/privacy",
  consentCookieDomain: consentDomain || undefined,
});
// The other scripts ask for it by name, and do without when it is not here.
Object.assign(window, { lsAnalytics: { track, pageView } });
