import { describe, expect, it } from "vitest";

type Script = {
  parseArgs: (argv: string[]) => Record<string, unknown>;
  planClient: (args: Record<string, unknown>) => {
    clientId: string;
    name: string;
    redirects: string[];
    issuer: string;
    launcher: boolean;
    url?: string;
    stagingUrl?: string;
    description?: string;
    toolId?: string;
    icon?: string;
  };
  appInstructions: (plan: unknown, outFile: string, env: string) => string;
  mergeServiceAccounts: (keys: unknown[]) => Record<string, unknown>;
};
const load = async () =>
  // @ts-expect-error plain .mjs script without types
  (await import("../scripts/sso-clients.mjs")) as unknown as Script;

describe("scripts/sso-clients.mjs", () => {
  it("derives a staging client id, name and the genericOAuth callback from --origin", async () => {
    const s = await load();
    const plan = s.planClient(
      s.parseArgs([
        "--env",
        "staging",
        "--app",
        "myapp",
        "--name",
        "My App",
        "--origin",
        "https://myapp-staging.lifesmartfinance.com/some/page",
      ]),
    );
    expect(plan).toMatchObject({
      clientId: "myapp-staging",
      name: "My App (staging)",
      redirects: ["https://myapp-staging.lifesmartfinance.com/api/auth/callback/lifesmart"],
      issuer: "https://staging-accounts.lifesmartfinance.com/api/auth",
      launcher: true,
      url: "https://myapp-staging.lifesmartfinance.com",
      stagingUrl: "https://myapp-staging.lifesmartfinance.com",
    });
  });

  it("uses the bare slug in production and keeps explicit redirects, without duplicates", async () => {
    const s = await load();
    const plan = s.planClient(
      s.parseArgs([
        "--env",
        "production",
        "--app",
        "myapp",
        "--origin",
        "https://myapp.lifesmartfinance.com",
        "--redirect",
        "https://myapp.lifesmartfinance.com/api/auth/callback/lifesmart",
        "--redirect",
        "https://www.myapp.com/api/auth/callback/lifesmart",
        "--yes",
      ]),
    );
    expect(plan.clientId).toBe("myapp");
    expect(plan.issuer).toBe("https://accounts.lifesmartfinance.com/api/auth");
    expect(plan.redirects).toHaveLength(2);
    expect(plan.launcher).toBe(true);
    expect(plan.url).toBe("https://myapp.lifesmartfinance.com");
  });

  it("stores launcher metadata flags from optional args", async () => {
    const s = await load();
    const plan = s.planClient(
      s.parseArgs([
        "--env",
        "production",
        "--app",
        "ledger",
        "--name",
        "Ledger",
        "--origin",
        "https://ledger.lifesmartfinance.com",
        "--description",
        "School ledgers",
        "--tool",
        "home",
        "--icon",
        "L",
        "--yes",
      ]),
    );
    expect(plan.launcher).toBe(true);
    expect(plan.description).toBe("School ledgers");
    expect(plan.toolId).toBe("home");
    expect(plan.icon).toBe("L");
    const hidden = s.planClient(
      s.parseArgs([
        "--env",
        "production",
        "--app",
        "hidden",
        "--origin",
        "https://hidden.lifesmartfinance.com",
        "--no-launcher",
        "--yes",
      ]),
    );
    expect(hidden.launcher).toBe(false);
  });

  it("rejects bad input", async () => {
    const s = await load();
    expect(() =>
      s.planClient(s.parseArgs(["--env", "dev", "--app", "x1", "--origin", "https://a.b"])),
    ).toThrow(/--env/);
    expect(() =>
      s.planClient(s.parseArgs(["--env", "staging", "--app", "My App", "--origin", "https://a.b"])),
    ).toThrow(/slug/);
    expect(() => s.planClient(s.parseArgs(["--env", "staging", "--app", "myapp"]))).toThrow(
      /--origin/,
    );
    expect(() =>
      s.planClient(
        s.parseArgs(["--env", "staging", "--app", "myapp", "--redirect", "http://evil.example/cb"]),
      ),
    ).toThrow(/https/);
    expect(() => s.parseArgs(["--app"])).toThrow(/missing value/);
  });

  it("prints the flag, issuer and secret names but never a secret", async () => {
    const s = await load();
    const plan = s.planClient(
      s.parseArgs([
        "--env",
        "staging",
        "--app",
        "myapp",
        "--origin",
        "https://m.lifesmartfinance.com",
      ]),
    );
    const text = s.appInstructions(plan, "myapp-staging-client.json", "staging");
    expect(text).toContain('LIFESMART_SSO_ENABLED = "true"');
    expect(text).toContain("LIFESMART_SSO_ISSUER");
    expect(text).toContain("LIFESMART_SSO_CLIENT_SECRET");
    expect(text).toContain("--env staging");
    expect(text).not.toMatch(/client_secret"\s*:/);
  });

  it("builds FIREBASE_SERVICE_ACCOUNTS keyed by project id", async () => {
    const s = await load();
    const key = (p: string) => ({
      type: "service_account",
      project_id: p,
      private_key: "k",
      client_email: `a@${p}.iam.gserviceaccount.com`,
    });
    expect(Object.keys(s.mergeServiceAccounts([key("a"), key("b")]))).toEqual(["a", "b"]);
    expect(() => s.mergeServiceAccounts([{ project_id: "x" }])).toThrow(/service-account/);
    expect(() => s.mergeServiceAccounts([])).toThrow(/at least one/);
  });
});
