/** Written by scripts/write-app-version.mjs at dev/build time. */
export const APP_VERSION = "0.1.0";
export const APP_GIT_SHA = "bfee22d";
export const APP_VERSION_LABEL = `v${APP_VERSION}`;
export const APP_VERSION_TITLE = APP_GIT_SHA
  ? `${APP_VERSION_LABEL} (${APP_GIT_SHA})`
  : APP_VERSION_LABEL;
