import { describe, expect, it } from "vitest";
import cy from "../src/i18n/cy.json";

/** Words from docs/design/README.md that customers should not have to read. */
const JARGON =
  /\b(log ?in|log ?out|sessions?|overrides?|entitlements?|provision(ed|ing)?|offboard(ed)?|SSO|OIDC|OAuth|2FA|MFA|slug|payload|endpoint|authenticated?|credentials?|origin|misconfigured|an invite|new invite|the invite|that invite|tokens?|revoked?)\b/i;
/** For an IT team, in the words their own provider uses. */
const FOR_IT = [
  "Copy your token now",
  "Make a new token",
  "Make a new token?",
  "Wonde token",
  "Directory token made",
];

describe("wording on the pages customers see", () => {
  it("has no developer words", () => {
    const found = Object.keys(cy).filter((key) => JARGON.test(key) && !FOR_IT.includes(key));
    expect(found).toEqual([]);
  });
});
