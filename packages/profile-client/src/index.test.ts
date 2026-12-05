/** @vitest-environment jsdom */
import { describe, expect, it, vi } from "vitest";
import {
  ACCOUNTS_URLS,
  fetchProfile,
  initialsFromName,
  profileFromClaims,
  renderProfileChip,
  resolveAccountsUrl,
} from "./index.js";

describe("resolveAccountsUrl", () => {
  it("defaults and maps environments", () => {
    expect(resolveAccountsUrl(undefined)).toBe(ACCOUNTS_URLS.production);
    expect(resolveAccountsUrl("staging")).toBe(ACCOUNTS_URLS.staging);
  });
});

describe("profileFromClaims", () => {
  it("reads the lifesmart_profile claim", () => {
    const profile = profileFromClaims({
      name: "Fallback",
      lifesmart_profile: {
        display_name: "Ada Lovelace",
        picture: "https://example.com/a.png",
        job_title: "Engineer",
        employee_type: "full-time",
        organisation: "LifeSmart",
        timezone: "Europe/London",
        theme: "dark",
      },
    });
    expect(profile?.display_name).toBe("Ada Lovelace");
    expect(profile?.timezone).toBe("Europe/London");
    expect(profile?.job_title).toBe("Engineer");
  });

  it("copies organisation identity when the claim includes it", () => {
    const profile = profileFromClaims({
      lifesmart_profile: {
        display_name: "Ms Teacher",
        picture: "",
        job_title: null,
        employee_type: null,
        organisation: "North School",
        timezone: null,
        theme: "system",
        principal: "external",
        org_id: "org_north",
        org_role: "member",
        entitlements: ["live"],
      },
    });
    expect(profile).toMatchObject({
      principal: "external",
      org_id: "org_north",
      org_role: "member",
      entitlements: ["live"],
      organisation: "North School",
    });
  });

  it("falls back to standard claims", () => {
    const profile = profileFromClaims({
      name: "Ms Teacher",
      picture: "https://example.com/t.png",
      zoneinfo: "Europe/London",
      job_title: "Teacher",
    });
    expect(profile).toMatchObject({
      display_name: "Ms Teacher",
      picture: "https://example.com/t.png",
      timezone: "Europe/London",
      job_title: "Teacher",
    });
  });
});

describe("fetchProfile", () => {
  it("loads from userinfo", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({
        name: "Ada",
        picture: "https://example.com/a.png",
        lifesmart_profile: {
          display_name: "Ada",
          picture: "https://example.com/a.png",
          job_title: null,
          employee_type: null,
          organisation: null,
          timezone: null,
          theme: "system",
        },
      }),
    );
    const profile = await fetchProfile(
      { kind: "userinfo", accessToken: "tok", userinfoUrl: "https://accounts.test/userinfo" },
      fetchImpl,
    );
    expect(profile?.display_name).toBe("Ada");
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://accounts.test/userinfo",
      expect.objectContaining({
        headers: expect.objectContaining({ authorization: "Bearer tok" }),
      }),
    );
  });

  it("loads from session /api/profile/me", async () => {
    const fetchImpl = vi.fn(async () =>
      Response.json({
        profile: {
          display_name: "Ada",
          picture: "data:image/svg+xml;utf8,x",
          job_title: "Lead",
          employee_type: null,
          organisation: null,
          timezone: "Europe/London",
          theme: "light",
        },
      }),
    );
    const profile = await fetchProfile({ kind: "session", accountsUrl: "staging" }, fetchImpl);
    expect(profile?.job_title).toBe("Lead");
    expect(fetchImpl).toHaveBeenCalledWith(
      "https://staging-accounts.lifesmartfinance.com/api/profile/me",
      expect.objectContaining({ credentials: "include" }),
    );
  });
});

describe("render helpers", () => {
  it("builds initials and a chip", () => {
    expect(initialsFromName("Ada Lovelace")).toBe("AL");
    const chip = renderProfileChip(
      {
        display_name: "Ada Lovelace",
        picture: "",
        job_title: "Engineer",
        employee_type: null,
        organisation: null,
        timezone: null,
        theme: "system",
      },
      { href: "https://accounts.lifesmartfinance.com/profile" },
    );
    expect(chip.tagName).toBe("A");
    expect(chip.querySelector(".ls-profile-name")?.textContent).toBe("Ada Lovelace");
    expect(chip.querySelector(".ls-profile-title")?.textContent).toBe("Engineer");
    expect(chip.querySelector(".ls-profile-avatar")?.textContent).toBe("AL");
  });
});
