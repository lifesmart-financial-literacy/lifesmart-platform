#!/usr/bin/env node
/**
 * The packages share one lockfile and each app has its own (docs/adr/0004). This fails when a
 * dependency that more than one of them asks for by name is on different major versions, so
 * they do not drift apart unnoticed.
 *
 *   node scripts/check-versions.mjs
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const major = (version) => version.split(".")[0];

/** `projects`: [{ name, manifests: [package.json], lock: package-lock.json }]. */
export function differences(projects) {
  const seen = new Map();
  for (const { name, manifests, lock } of projects) {
    for (const manifest of manifests) {
      for (const [dep, range] of Object.entries({
        ...manifest.dependencies,
        ...manifest.devDependencies,
      })) {
        const version = lock.packages?.[`node_modules/${dep}`]?.version;
        if (!version || range.startsWith("*") || range.startsWith("workspace:")) continue;
        const uses = seen.get(dep) ?? [];
        uses.push({ name, range, version });
        seen.set(dep, uses);
      }
    }
  }
  const out = [];
  for (const [dep, uses] of [...seen].sort(([a], [b]) => a.localeCompare(b))) {
    const versions = new Map(uses.map((use) => [use.name, use.version]));
    if (versions.size > 1 && new Set([...versions.values()].map(major)).size > 1) {
      out.push(`${dep}: ${[...versions].map(([name, v]) => `${name} has ${v}`).join(", ")}`);
    }
  }
  return out;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const root = join(dirname(fileURLToPath(import.meta.url)), "..");
  const read = (...path) => JSON.parse(readFileSync(join(root, ...path), "utf8"));
  const project = (name, manifests, ...lock) => ({ name, manifests, lock: read(...lock) });
  const found = differences([
    project(
      "root",
      [
        read("package.json"),
        ...readdirSync(join(root, "packages")).map((dir) => read("packages", dir, "package.json")),
      ],
      "package-lock.json",
    ),
    ...readdirSync(join(root, "apps")).map((dir) =>
      project(`apps/${dir}`, [read("apps", dir, "package.json")], "apps", dir, "package-lock.json"),
    ),
  ]);
  if (found.length) {
    console.error("These are on different major versions in different places:\n");
    for (const line of found) console.error(`  ${line}`);
    console.error(
      "\nMove them to the same one. docs/adr/0004-apps-outside-workspaces.md says why.",
    );
    process.exit(1);
  }
  console.log("Shared dependencies agree.");
}
