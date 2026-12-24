import { labelsRuntimeJs } from "../labels";
import { sheetRuntimeJs } from "../sheet";
import { ADMIN_CORE_JS } from "./core";
import { ADMIN_SHELL_BODY } from "./shell";

export function wrapAdminPage(pageJs: string): string {
  return (
    `"use strict";
(function () {
` +
    labelsRuntimeJs() +
    sheetRuntimeJs() +
    ADMIN_CORE_JS +
    ADMIN_SHELL_BODY +
    pageJs +
    `
})();
`
  );
}
