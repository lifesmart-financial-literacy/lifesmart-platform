import { describe, expect, it } from "vitest";

import { isSafePageKey, pagePathFilter, redactPath } from "../worker/data";
import { safePath } from "../worker/enquiries";
import { streamHostFilter } from "../worker/ga4";

describe("redactPath", () => {
  it("strips query strings and replaces identifier-like segments", () => {
    expect(redactPath("/lessons/abc123def4567890?x=1")).toBe("/lessons/:id");
    expect(redactPath("software/schools")).toBe("/software/schools");
    expect(redactPath("/users/user@example.com")).toBe("/users/:id");
  });
});

describe("pagePathFilter", () => {
  it("matches a public path exactly and a redacted segment with a regex", () => {
    expect(pagePathFilter("/schools")).toEqual({
      filter: { fieldName: "pagePath", stringFilter: { value: "/schools", matchType: "EXACT" } },
    });
    expect(pagePathFilter("/lessons/:id")).toEqual({
      filter: {
        fieldName: "pagePath",
        stringFilter: { value: "^/lessons/[^/]+$", matchType: "FULL_REGEXP" },
      },
    });
    expect(isSafePageKey("/users/:id")).toBe(true);
    expect(isSafePageKey("/users/user@example.com")).toBe(false);
    expect(isSafePageKey("https://lifesmartfinance.com/enquire")).toBe(false);
  });
});

describe("safePath", () => {
  it("keeps site paths and collapses everything else", () => {
    expect(safePath("/enquire")).toBe("/enquire");
    expect(safePath("(direct)")).toBe("(direct)");
    expect(safePath("https://lifesmartfinance.com/enquire")).toBe("(other)");
    expect(safePath("someone@school.edu")).toBe("(other)");
  });
});

describe("streamHostFilter", () => {
  it("filters by stream id and production hostnames", () => {
    const filter = streamHostFilter(["16440256048"], ["budget.lifesmartfinance.com"]);
    expect(filter.andGroup?.expressions).toHaveLength(2);
    expect(filter.andGroup?.expressions[0]).toEqual({
      filter: { fieldName: "streamId", stringFilter: { value: "16440256048", matchType: "EXACT" } },
    });
    expect(filter.andGroup?.expressions[1]).toEqual({
      filter: { fieldName: "hostName", inListFilter: { values: ["budget.lifesmartfinance.com"] } },
    });
  });
});
