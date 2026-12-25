import { expect, it } from "vitest";
import { ENDPOINTS } from "../src/contracts";
import { openApi } from "../src/openapi";
import { makeApp } from "./helpers";

// After changing a contract: npx vitest run test/openapi.test.ts -u, then, in the repo root,
// npm run generate -w packages/auth-server.
it("matches the copy other teams read", async () => {
  await expect(`${JSON.stringify(openApi(), null, 2)}\n`).toMatchFileSnapshot(
    "../../../docs/developers/openapi.json",
  );
});

it("only refers to things it defines", () => {
  const doc = openApi();
  const refs = [...JSON.stringify(doc).matchAll(/"\$ref":"([^"]+)"/g)].map((m) => m[1]!);
  const known = Object.keys(doc.components.schemas as object);
  expect(refs.length).toBeGreaterThan(10);
  for (const ref of refs) expect(known).toContain(ref.replace("#/components/schemas/", ""));
});

it("describes routes that exist", () => {
  const { app } = makeApp();
  const routes = new Set(app.routes.map((r) => `${r.method} ${r.path}`));
  for (const e of Object.values(ENDPOINTS)) {
    expect(routes).toContain(`${e.method.toUpperCase()} ${e.path}`);
  }
});
