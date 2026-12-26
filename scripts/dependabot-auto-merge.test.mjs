/**
 * Runs the real script inside .github/workflows/dependabot-auto-merge.yml against a pretend gh.
 *
 * It once asked gh for a field that does not exist, hid the error, took that to mean "no checks"
 * and merged updates whose checks were failing. The pretend gh refuses unknown fields too.
 */
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const workflow = readFileSync(
  new URL("../.github/workflows/dependabot-auto-merge.yml", import.meta.url),
  "utf8",
).replaceAll("\r\n", "\n");

const script = workflow
  .slice(workflow.lastIndexOf("        run: |\n") + "        run: |\n".length)
  .split("\n")
  .map((line) => line.replace(/^ {10}/, ""))
  .join("\n");

// GitHub's runners always have jq. A Windows PC usually does not.
const hasJq = spawnSync("jq", ["--version"]).status === 0;

/** sleep moves bash's own clock on, so the waits take no time. */
const pretend = `
sleep() { SECONDS=$((SECONDS + $1)); }
gh() {
  case "$1 $2" in
    "pr checks")
      case "$*" in *conclusion*) echo 'Unknown JSON field: "conclusion"' >&2; return 1 ;; esac
      n=$(cat "$DIR/turn"); [ -f "$DIR/$((n + 1))" ] && echo $((n + 1)) >"$DIR/turn"
      if grep -q '^\\[' "$DIR/$n"; then cat "$DIR/$n"; else cat "$DIR/$n" >&2; return 1; fi ;;
    "pr merge") echo "MERGED" ;;
    "pr edit" | "pr comment" | "label create") echo "$1 $2" ;;
    *) return 1 ;;
  esac
}
`;

const check = (bucket, state, name = "test") => ({ bucket, state, name, workflow: "CI" });
const own = {
  bucket: "pending",
  state: "IN_PROGRESS",
  name: "dependabot / Auto-merge or hold",
  workflow: "Dependabot auto-merge",
};

let dir;
afterEach(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** Each turn is what gh says the next time it is asked. The last one repeats. */
function run(turns, env = {}) {
  dir = mkdtempSync(join(tmpdir(), "auto-merge-"));
  writeFileSync(join(dir, "turn"), "0");
  turns.forEach((turn, i) =>
    writeFileSync(join(dir, String(i)), typeof turn === "string" ? turn : JSON.stringify(turn)),
  );
  const done = spawnSync("bash", ["-c", pretend + script], {
    encoding: "utf8",
    env: {
      ...process.env,
      DIR: dir,
      PR_URL: "https://example.test/pull/1",
      REPOSITORY: "owner/repo",
      BASE_REF: "main",
      MERGE_METHOD: "squash",
      IGNORE_CHECKS: "",
      EVENT_ACTION: "opened",
      UPDATE_TYPE: "version-update:semver-minor",
      PACKAGE_ECOSYSTEM: "npm_and_yarn",
      UPDATED_DEPS: "[]",
      MAJOR_COMMENT: "Held",
      ...env,
    },
  });
  return { merged: done.stdout.includes("MERGED"), code: done.status, out: done.stdout };
}

it("finds the script", () => {
  expect(script).toMatch(/^set -euo pipefail/);
  if (process.env.CI) expect(hasJq).toBe(true);
});

describe.runIf(hasJq)("dependabot auto-merge", () => {
  it("merges once every check has passed", () => {
    const { merged, code } = run([
      "no checks reported on the 'x' branch",
      [own, check("pending", "IN_PROGRESS")],
      [own, check("pass", "SUCCESS"), check("skipping", "SKIPPED", "deploy")],
    ]);
    expect({ merged, code }).toEqual({ merged: true, code: 0 });
  });

  it.each([
    ["fail", "FAILURE"],
    ["cancel", "CANCELLED"],
    ["pending", "STARTUP_FAILURE"],
  ])("leaves it open when a check ends as %s %s", (bucket, state) => {
    const { merged, code } = run([[check("pass", "SUCCESS", "lint"), check(bucket, state)]]);
    expect({ merged, code }).toEqual({ merged: false, code: 1 });
  });

  it("leaves it open when the checks cannot be read", () => {
    const { merged, code } = run(["Resource not accessible by integration"]);
    expect({ merged, code }).toEqual({ merged: false, code: 1 });
  });

  it("leaves it open when no checks appear", () => {
    const { merged, code } = run(["no checks reported on the 'x' branch"]);
    expect({ merged, code }).toEqual({ merged: false, code: 0 });
  });

  it("leaves it open when every check was skipped", () => {
    expect(run([[check("skipping", "SKIPPED")]]).merged).toBe(false);
  });

  it("waits for a slower workflow that starts after a quick one has passed", () => {
    const quick = check("pass", "SUCCESS", "quick");
    expect(run([[quick], [quick, check("fail", "FAILURE", "slow")]]).merged).toBe(false);
  });

  it("holds a major update without waiting", () => {
    const { merged, out } = run([[check("pass", "SUCCESS")]], {
      UPDATE_TYPE: "version-update:semver-major",
    });
    expect(merged).toBe(false);
    expect(out).toContain("pr comment");
  });
});
