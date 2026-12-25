import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { messagesIn, saidEarly } from "../scripts/lib/messages.mjs";
import { inLanguage, language, plural, t } from "../src/i18n";
import type { Messages } from "../src/i18n/core";
import cy from "../src/i18n/cy.json";
import { dataMessages } from "../src/pages/account/data";
import { ukDate } from "../src/ui/format";

const app = path.join(import.meta.dirname, "..");
const codeIn = (folder: string) =>
  readdirSync(path.join(app, folder), { recursive: true, encoding: "utf8" })
    .filter((name) => /\.tsx?$/.test(name) && !name.startsWith("generated"))
    // Forward slashes on Windows too, so the check for pages/admin below works there.
    .map((name) => path.join(folder, name).replaceAll("\\", "/"));
const said = new Set<string>(dataMessages());
for (const file of [...codeIn("src"), ...codeIn("client")]) {
  for (const key of messagesIn(path.join(app, file))) {
    // The staff console is in English, so only what it shares with other pages counts.
    if (file.includes("pages/admin") && key.includes("|")) continue;
    said.add(key);
  }
}
const holes = (message: string) => (message.match(/\{\d+\}/g) ?? []).sort();

describe("the Welsh file", () => {
  const messages = cy as Messages;

  it("has every message, and nothing the code no longer says", () => {
    expect([...said].filter((key) => !(key in messages))).toEqual([]);
    expect(Object.keys(messages).filter((key) => !said.has(key))).toEqual([]);
  });
  it("keeps every hole, and every way of counting", () => {
    for (const [key, message] of Object.entries(messages)) {
      if (typeof message === "string") {
        expect(holes(message), key).toEqual(holes(key));
        // Spaces at the ends join a message to what is beside it.
        expect([/^\s*/, /\s*$/].map((ends) => ends.exec(message)![0].length)).toEqual(
          [/^\s*/, /\s*$/].map((ends) => ends.exec(key)![0].length),
        );
      } else {
        for (const form of Object.values(message)) expect(form, key).toContain("{n}");
      }
      expect(key.includes("|"), key).toBe(typeof message !== "string");
    }
  });
});

it("says nothing before it knows who is reading", () => {
  // Words worked out as a file loads would be English for everyone. Mark them with m() instead.
  const early = codeIn("src").flatMap((file) => saidEarly(path.join(app, file)));
  expect(early).toEqual([]);
});

it("counts, dates and falls back as each language does", () => {
  expect(language()).toBe("en");
  expect([1, 2, 3].map((n) => plural(n, "day"))).toEqual(["1 day", "2 days", "3 days"]);
  expect(ukDate("2027-02-03T12:00:00Z")).toBe("3 February 2027");
  inLanguage("cy", () => {
    expect([1, 2, 3].map((n) => plural(n, "code"))).toEqual(["1 cod", "2 god", "3 chod"]);
    expect(ukDate("2027-02-03T12:00:00Z")).toBe("3 Chwefror 2027");
    expect(t`Hello, ${"Ada"}`).toBe("Helo, Ada");
    expect(t("Words nobody has translated")).toBe("Words nobody has translated");
  });
});
