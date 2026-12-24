/** ES module that boots the vendored suite analytics helper when GA/CF ids are present. */
export const ANALYTICS_BOOT_JS = String.raw`"use strict";
import { initAnalytics, track, pageView } from "/assets/lifesmart-analytics.js";
var root = document.documentElement;
var ga4 = root.getAttribute("data-ga4") || "";
var cf = root.getAttribute("data-cf-beacon") || "";
var privacy = root.getAttribute("data-privacy-url") || "https://lifesmartfinance.com/privacy";
var domain = root.getAttribute("data-consent-domain") || "";
if (ga4 || cf) {
  initAnalytics({
    app: "accounts",
    audience: "teacher",
    ga4MeasurementId: ga4 || undefined,
    cloudflareBeaconToken: cf || undefined,
    privacyUrl: privacy,
    consentCookieDomain: domain || undefined,
  });
}
window.lsAnalytics = { track: track, pageView: pageView };
`;
