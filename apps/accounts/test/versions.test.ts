import { expect, it } from "vitest";
// @ts-expect-error plain .mjs script without types
import { differences } from "../../../scripts/check-versions.mjs";

const project = (name: string, installed: Record<string, string>) => ({
  name,
  manifests: [{ dependencies: Object.fromEntries(Object.keys(installed).map((d) => [d, "^1"])) }],
  lock: {
    packages: Object.fromEntries(
      Object.entries(installed).map(([dep, version]) => [`node_modules/${dep}`, { version }]),
    ),
  },
});

it("names the dependencies whose major version differs between lockfiles", () => {
  expect(
    differences([
      project("root", { motion: "15.0.3", jose: "6.3.1", only: "1.0.0" }),
      project("apps/analytics", { motion: "12.43.0", jose: "6.2.19" }),
    ]),
  ).toEqual(["motion: root has 15.0.3, apps/analytics has 12.43.0"]);
});
