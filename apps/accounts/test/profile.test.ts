import { describe, expect, it } from "vitest";
import { ACCOUNTS, cookieFrom, json, makeApp, makeEnv } from "./helpers";
import { applyProfilePatch, parseProfilePatch, profileImageValue } from "../src/profile";
import { page } from "../src/old-pages";
import {
  EMPTY_STAFF_PROFILE,
  FALLBACK_TIMEZONES,
  initialsFromName,
  listTimeZones,
  pictureForUser,
  toLifeSmartProfileClaim,
} from "../src/staff";

const env = makeEnv({ OIDC_PROVIDER_ENABLED: "true" });

async function signUp(app: ReturnType<typeof makeApp>["app"], email = "staff@example.com") {
  const res = await app.request(
    "/api/auth/sign-up/email",
    json({ email, password: "correct horse", name: "Staff Person" }),
    env,
  );
  expect(res.status).toBe(200);
  return cookieFrom(res);
}

describe("staff profile helpers", () => {
  it("builds initials and a picture fallback", () => {
    expect(initialsFromName("Ada Lovelace")).toBe("AL");
    const picture = pictureForUser({ image: null, name: "Ada Lovelace", email: "ada@example.com" });
    expect(picture.startsWith("data:image/svg+xml")).toBe(true);
    expect(picture).toContain("AL");
  });

  it("packs the lifesmart_profile claim", () => {
    const claim = toLifeSmartProfileClaim({
      name: "Ada",
      email: "ada@example.com",
      image: null,
      profile: {
        ...EMPTY_STAFF_PROFILE,
        jobTitle: "Engineer",
        organisation: "LifeSmart",
        timezone: "Europe/London",
        themePreference: "dark",
      },
    });
    expect(claim.display_name).toBe("Ada");
    expect(claim.job_title).toBe("Engineer");
    expect(claim.timezone).toBe("Europe/London");
    expect(claim.theme).toBe("dark");
    expect(claim.picture.startsWith("data:image/svg+xml")).toBe(true);
  });

  it("parses and merges patches", () => {
    const parsed = parseProfilePatch({
      name: "Ada",
      organisation: "LifeSmart Academy",
      timezone: "Europe/London",
      theme: "light",
      notify_email: { product: false, security: true },
    });
    expect("error" in parsed).toBe(false);
    if ("error" in parsed) return;
    const next = applyProfilePatch(EMPTY_STAFF_PROFILE, parsed);
    expect(next.organisation).toBe("LifeSmart Academy");
    expect(next.themePreference).toBe("light");
    expect(next.notifyEmailProduct).toBe(false);
    expect(parseProfilePatch({ timezone: "Not/AZone" })).toMatchObject({
      error: "INVALID_TIMEZONE",
    });
  });

  it("keeps a real photo address and refuses a cut-off one", () => {
    const photo = "data:image/png;base64," + "A".repeat(1200);
    expect(profileImageValue("https://cdn.example/face.png?size=large")).toBe(
      "https://cdn.example/face.png?size=large",
    );
    expect(profileImageValue(photo)).toBe(photo);
    expect(profileImageValue("")).toBeNull();
    expect(profileImageValue("data:image/png;base64," + "A".repeat(200))).toBeUndefined();
    expect(profileImageValue("notaurl")).toBeUndefined();
    expect(parseProfilePatch({ image: "data:image/png;base64," + "AA" })).toMatchObject({
      error: "INVALID_IMAGE",
      field: "image",
    });
  });
});

describe("GET/PATCH /api/profile/me", () => {
  it("requires auth", async () => {
    const { app } = makeApp();
    expect((await app.request("/api/profile/me", {}, env)).status).toBe(401);
  });

  it("returns and updates the signed-in staff profile", async () => {
    const { app, access } = makeApp();
    const cookie = await signUp(app);
    const get = await app.request("/api/profile/me", { headers: { cookie } }, env);
    expect(get.status).toBe(200);
    const before = (await get.json()) as { profile: { display_name: string; picture: string } };
    expect(before.profile.display_name).toBe("Staff Person");
    expect(before.profile.picture).toContain("data:image/svg+xml");

    const patch = await app.request(
      "/api/profile/me",
      {
        method: "PATCH",
        headers: {
          cookie,
          origin: ACCOUNTS,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          name: "Staff Person",
          jobTitle: "Product",
          organisation: "LifeSmart",
          timezone: "Europe/London",
          themePreference: "dark",
          notifyEmailProduct: false,
        }),
      },
      env,
    );
    expect(patch.status).toBe(200);
    const after = (await patch.json()) as {
      profile: {
        job_title: string;
        organisation: string;
        timezone: string;
        theme: string;
        notify_email: { product: boolean };
      };
    };
    expect(after.profile).toMatchObject({
      job_title: "Product",
      organisation: "LifeSmart",
      timezone: "Europe/London",
      theme: "dark",
      notify_email: { product: false },
    });

    const stored = [...access.staff.values()][0];
    expect(stored?.jobTitle).toBe("Product");
    expect(stored?.timezone).toBe("Europe/London");
  });

  it("leaves an existing photo in place when a cut-off image is sent", async () => {
    const { app } = makeApp();
    const cookie = await signUp(app, "photo@example.com");
    const headers = {
      cookie,
      origin: ACCOUNTS,
      "content-type": "application/json",
    };
    const set = await app.request(
      "/api/profile/me",
      {
        method: "PATCH",
        headers,
        body: JSON.stringify({ image: "https://cdn.example/face.png" }),
      },
      env,
    );
    expect(set.status).toBe(200);

    const bad = await app.request(
      "/api/profile/me",
      {
        method: "PATCH",
        headers,
        body: JSON.stringify({
          name: "Photo Person",
          image: "data:image/png;base64," + "A".repeat(200),
        }),
      },
      env,
    );
    expect(bad.status).toBe(400);

    const get = await app.request("/api/profile/me", { headers: { cookie } }, env);
    const body = (await get.json()) as { profile: { picture: string; display_name: string } };
    expect(body.profile.picture).toBe("https://cdn.example/face.png");
    expect(body.profile.display_name).toBe("Staff Person");
  });
});

describe("/profile page", () => {
  it("redirects anonymous users to sign-in", async () => {
    const { app } = makeApp();
    const res = await app.request("/profile", {}, env);
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("/sign-in");
  });

  it("renders the profile editor for a signed-in user", async () => {
    const { app } = makeApp();
    const cookie = await signUp(app, "editor@example.com");
    const res = await app.request("/profile", { headers: { cookie } }, env);
    expect(res.status).toBe(200);
    const html = await res.text();
    expect(html).toContain('data-page="profile"');
    expect(html).toContain("profile-form");
    expect(html).toContain("How you appear");
    expect(html).toContain("Photo and name");
    expect(html).toContain("Work details");
    expect(html).toContain("Appearance");
    expect(html).toContain("Notifications");
    expect(html).toContain('id="profile-save-bar"');
    expect(html).toContain('id="tz-search"');
    expect(html).toContain("Use this device's timezone");
    expect(html).toContain('capture="user"');
    expect(html).toContain("Take a photo");
    expect(html).not.toContain("Upload photo");
    expect(html).toContain("Advanced");
    expect(html).toContain("Photo URL");
    expect(html.includes(String.fromCharCode(0x2014))).toBe(false);
  });

  it("locks organisation and job title for pupils with a short note", () => {
    const html = page("profile", {
      redirect: "/",
      google: false,
      name: "Sam",
      email: "sam@school.org",
      jobTitle: "Year 10",
      organisation: "North School",
      jobTitleLocked: true,
      organisationLocked: true,
      workLockReason:
        "Your school sets organisation and job title. Ask a teacher if something looks wrong.",
    });
    expect(html).toContain("Your school sets organisation and job title");
    expect(html).toMatch(/name="jobTitle"[^>]*readonly/);
    expect(html).toMatch(/name="organisation"[^>]*readonly/);
  });

  it("lists IANA timezones in the searchable picker", () => {
    const zones = listTimeZones();
    expect(zones.length).toBeGreaterThan(1);
    expect(zones.includes("Europe/London")).toBe(true);
    expect(FALLBACK_TIMEZONES.every((zone) => typeof zone === "string")).toBe(true);
    const html = page("profile", {
      redirect: "/",
      google: false,
      name: "Ada",
      email: "ada@example.com",
      timezone: "Europe/London",
    });
    expect(html).toContain('name="timezone"');
    expect(html).toContain('value="Europe/London"');
    expect(html).not.toContain("IANA name, e.g.");
  });

  it("does not put an uploaded photo into the URL field", () => {
    const photo = "data:image/png;base64," + "A".repeat(1200);
    const html = page("profile", {
      redirect: "/",
      google: false,
      name: "Ada",
      email: "ada@example.com",
      image: photo,
    });
    const input = html.match(/id="f-image"[^>]*>/)?.[0] ?? "";
    expect(input).not.toContain("data:image");
    expect(html).toContain(photo);
    expect(html).toContain("uploaded photo stays");
    const linked = page("profile", {
      redirect: "/",
      google: false,
      name: "Ada",
      email: "ada@example.com",
      image: "https://cdn.example/face.png",
    });
    expect(linked).toContain('value="https://cdn.example/face.png"');
  });
});

describe("lifesmart_profile claim packing", () => {
  it("stays aligned with the staff store", async () => {
    const { access } = makeApp();
    const userId = "u-claim";
    await access.setStaffProfile(userId, {
      ...EMPTY_STAFF_PROFILE,
      jobTitle: "Lead",
      timezone: "Europe/London",
      organisation: "LifeSmart",
    });
    const profile = await access.getStaffProfile(userId);
    const claim = toLifeSmartProfileClaim({
      name: "Lead Dev",
      email: "lead@example.com",
      image: "https://cdn.example/a.png",
      profile,
    });
    expect(claim).toMatchObject({
      display_name: "Lead Dev",
      picture: "https://cdn.example/a.png",
      job_title: "Lead",
      organisation: "LifeSmart",
      timezone: "Europe/London",
    });
  });
});
