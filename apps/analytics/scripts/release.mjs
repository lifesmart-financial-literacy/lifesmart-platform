#!/usr/bin/env node
/**
 * Release helper for the analytics app (Windows, macOS, Linux). Copied from apps/accounts,
 * but tags are prefixed `analytics-v` so they never collide with other apps in this monorepo.
 *
 *   node scripts/release.mjs --current
 *   node scripts/release.mjs --patch | --minor | --major
 *   node scripts/release.mjs --set-tag v1.2.3
 *
 * Updates the listed package.json files, commits, creates an annotated
 * vX.Y.Z tag, pushes the commit and tag, and opens a GitHub Release with
 * `gh release create --generate-notes`.
 *
 * Does not deploy. After the tag exists, deploy from the desktop and check
 * that the new version is visible on the live site.
 *
 * Extra package.json paths (monorepos) can be passed with --pkg path.
 */
import { execSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, existsSync } from "node:fs";

const PREFIX = "analytics-v";

const usage = `Usage:
  node scripts/release.mjs --current
  node scripts/release.mjs --patch | --minor | --major
  node scripts/release.mjs --set-tag v1.2.3
  node scripts/release.mjs --patch --pkg website/package.json
`;

function run(cmd, opts = {}) {
  return execSync(cmd, { encoding: "utf8", stdio: opts.stdio ?? "pipe", ...opts }).trim();
}

function sh(cmd) {
  const result = spawnSync(cmd, {
    shell: true,
    stdio: "inherit",
    env: process.env,
  });
  if (result.status !== 0) {
    process.exit(result.status ?? 1);
  }
}

function parseArgs(argv) {
  let bump = null;
  let setTag = null;
  let showCurrent = false;
  let force = false;
  const pkgPaths = [];
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--help" || a === "-h") {
      console.log(usage);
      process.exit(0);
    } else if (a === "--current") showCurrent = true;
    else if (a === "--patch" || a === "--minor" || a === "--major") bump = a.slice(2);
    else if (a === "--set-tag") {
      setTag = argv[++i];
      if (!setTag) {
        console.error("Missing tag for --set-tag");
        process.exit(1);
      }
    } else if (a === "--pkg") {
      const p = argv[++i];
      if (!p) {
        console.error("Missing path for --pkg");
        process.exit(1);
      }
      pkgPaths.push(p);
    } else if (a === "--force") force = true;
    else {
      console.error(`Unknown option: ${a}\n${usage}`);
      process.exit(1);
    }
  }
  if (!pkgPaths.length) pkgPaths.push("package.json");
  return { bump, setTag, showCurrent, force, pkgPaths };
}

function latestTag() {
  try {
    run("git fetch --tags --force", { stdio: "inherit" });
  } catch {
    // offline is fine; use local tags
  }
  try {
    return (
      run(`git tag --list "${PREFIX}[0-9]*" --sort=-v:refname`).split(/\r?\n/).filter(Boolean)[0] ||
      ""
    );
  } catch {
    return "";
  }
}

function bumpVersion(current, kind) {
  const [maj, min, pat] = current.split(".").map((n) => parseInt(n, 10));
  if ([maj, min, pat].some((n) => Number.isNaN(n))) {
    throw new Error(`Cannot bump non-semver version: ${current}`);
  }
  if (kind === "major") return `${maj + 1}.0.0`;
  if (kind === "minor") return `${maj}.${min + 1}.0`;
  return `${maj}.${min}.${pat + 1}`;
}

function writePkgVersion(file, version) {
  if (!existsSync(file)) {
    console.error(`Missing ${file}`);
    process.exit(1);
  }
  const pkg = JSON.parse(readFileSync(file, "utf8"));
  pkg.version = version;
  writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const tag = latestTag();
  const current = tag ? tag.slice(PREFIX.length) : null;

  if (args.showCurrent) {
    const head = run("git rev-parse HEAD");
    if (!tag) {
      console.log(`No ${PREFIX}* tags found`);
      console.log(`Current commit: ${head}`);
      process.exit(0);
    }
    let tagCommit = "";
    try {
      tagCommit = run(`git rev-list -n 1 ${tag}`);
    } catch {
      tagCommit = "";
    }
    console.log(`Latest release tag: ${tag}`);
    console.log(`Tag points to: ${tagCommit || "(unknown)"}`);
    console.log(`Current commit: ${head}`);
    console.log(
      `Status: ${tagCommit === head ? "Current commit is tagged" : "Current commit is not tagged"}`,
    );
    return;
  }

  if (!args.bump && !args.setTag) {
    console.error(usage);
    process.exit(1);
  }

  let next;
  if (args.setTag) {
    if (!/^v\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$/.test(args.setTag)) {
      console.error("Tag must be vX.Y.Z (optionally with a suffix)");
      process.exit(1);
    }
    next = args.setTag.replace(/^v/, "");
  } else {
    next = bumpVersion(current || "0.0.0", args.bump);
  }
  const newTag = `${PREFIX}${next}`;

  const dirty = run("git status --porcelain");
  if (dirty) {
    console.error("Working tree is not clean. Commit or stash first.");
    process.exit(1);
  }

  if (tag) {
    const tagCommit = run(`git rev-list -n 1 ${tag}`);
    const head = run("git rev-parse HEAD");
    if (tagCommit === head && !args.force) {
      console.error(`Current commit is already tagged as ${tag}. Use --force to tag it again.`);
      process.exit(1);
    }
  }

  console.log(`Releasing ${newTag} (was ${tag || "untagged"})`);
  for (const file of args.pkgPaths) {
    writePkgVersion(file, next);
    console.log(`Updated ${file} -> ${next}`);
  }

  sh(`git add ${args.pkgPaths.map((p) => JSON.stringify(p)).join(" ")}`);
  const staged = run("git diff --cached --name-only");
  if (staged) {
    sh(`git commit -m ${JSON.stringify(`chore(analytics): release ${newTag} [skip ci]`)}`);
  }

  sh(`git tag -a ${JSON.stringify(newTag)} -m ${JSON.stringify(`Release ${newTag}`)}`);
  sh("git push origin HEAD");
  sh(`git push origin ${JSON.stringify(newTag)}`);

  const gh = spawnSync(
    "gh",
    ["release", "create", newTag, "--generate-notes", "--title", `Release ${newTag}`],
    {
      stdio: "inherit",
      env: process.env,
      shell: process.platform === "win32",
    },
  );
  if (gh.status !== 0) {
    console.error(
      "Tag was pushed, but creating the GitHub Release failed. Run: gh release create " +
        newTag +
        " --generate-notes",
    );
    process.exit(gh.status ?? 1);
  }

  console.log(
    `\n${newTag} tagged and published. Deploy from the desktop, then check the version is visible on the live site.`,
  );
}

main();
