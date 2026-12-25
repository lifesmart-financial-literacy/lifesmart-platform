import { request } from "@playwright/test";
import { LOCAL_PASSWORD } from "../local/password";
import { baseURL } from "../playwright.visual.config";

export const signedIn = (who: "owner" | "priya") => `test-results/visual-${who}.json`;

/** Signs each person in once. Every sign-in shows in lists of devices and activity. */
export default async function setup() {
  for (const [who, email] of [
    ["owner", "owner@staff.example"],
    ["priya", "priya@oakfield.example"],
  ] as const) {
    const context = await request.newContext({ baseURL, extraHTTPHeaders: { origin: baseURL } });
    const res = await context.post("/api/auth/sign-in/email", {
      data: { email, password: LOCAL_PASSWORD },
    });
    if (!res.ok()) throw new Error(await res.text());
    await context.storageState({ path: signedIn(who) });
    await context.dispose();
  }
}
