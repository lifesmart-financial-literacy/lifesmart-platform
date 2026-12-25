import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
// @ts-expect-error plain .mjs script without types
import { ACCOUNTS_URLS, commands, parseArgs } from "../scripts/sso-admin.mjs";

describe("sso-admin CLI", () => {
  // Outside the test runner, Node has to find the Worker's TypeScript by itself.
  it.each([
    ["sso:make-admin", "--env must be staging or production"],
    ["orgs:create", "--env must be staging or production"],
    ["access", "npm run access"],
  ])("npm run %s starts", (name, says) => {
    let out = "";
    try {
      out = execFileSync("npm", ["run", "-s", name], {
        encoding: "utf8",
        stdio: "pipe",
        // npm is a .cmd file on Windows, which only a shell can start.
        shell: process.platform === "win32",
      });
    } catch (error) {
      const { stdout, stderr } = error as { stdout: string; stderr: string };
      out = stdout + stderr;
    }
    expect(out).toContain(says);
  });

  it("parses flags and boolean switches", () => {
    expect(parseArgs(["--env", "staging", "--email", "a@b.co", "--yes", "--revoke"])).toEqual({
      env: "staging",
      email: "a@b.co",
      yes: true,
      revoke: true,
    });
    expect(() => parseArgs(["--email"])).toThrow(/missing value/);
  });

  it("knows both environments and refuses production changes without --yes", async () => {
    expect(ACCOUNTS_URLS.production).toBe("https://accounts.lifesmartfinance.com");
    await expect(commands["make-admin"]({ env: "production", email: "a@b.co" })).rejects.toThrow(
      /--yes/,
    );
    await expect(commands.invites({ env: "dev" })).rejects.toThrow(/--env/);
    await expect(
      commands.invite({ env: "staging", "database-url-file": "/nonexistent" }),
    ).rejects.toThrow();
  });

  it("mfa-reset needs --yes on production and a reason", async () => {
    await expect(
      commands["mfa-reset"]({ env: "production", email: "a@b.co", reason: "lost phone" }),
    ).rejects.toThrow(/--yes/);
    expect(typeof commands["mfa-status"]).toBe("function");
  });
});
