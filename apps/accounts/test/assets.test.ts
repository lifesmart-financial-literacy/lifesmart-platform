import { gzipSync } from "node:zlib";
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { makeApp, makeEnv } from "./helpers";

const env = makeEnv({ GA_MEASUREMENT_ID: "G-TEST123456" });
const kb = (text: string) => gzipSync(text).length / 1024;

describe("what a phone has to download", () => {
  it("is small, and kept for a year", async () => {
    const { app } = makeApp();
    const html = await (await app.request("/sign-in", {}, env)).text();
    const files = [...html.matchAll(/(?:src|href)="(\/assets\/[^"]+\.(?:js|css)[^"]*)"/g)];
    expect(files.length).toBe(3);
    let scripts = 0;
    for (const [, path] of files) {
      const res = await app.request(path!, {}, env);
      expect(res.headers.get("cache-control"), path).toBe("public, max-age=31536000, immutable");
      if (path!.includes(".js")) scripts += kb(await res.text());
    }
    // The page itself is all a second visit asks for.
    expect(kb(html)).toBeLessThan(5);
    expect(scripts).toBeLessThan(20);
  });

  it("does not keep an old copy under a new address", async () => {
    const { app } = makeApp();
    const res = await app.request("/assets/auth.js?v=somethingelse", {}, env);
    expect(res.headers.get("cache-control")).toBe("public, max-age=300");
  });

  it("only moves and fades, so cheap phones keep up", () => {
    const files = readdirSync("client/styles", { recursive: true })
      .map(String)
      .filter((name) => name.endsWith(".css"));
    const css = files.map((name) => readFileSync(`client/styles/${name}`, "utf8")).join("\n");
    expect(css).not.toMatch(/backdrop-filter/);
    const steps = [...css.matchAll(/@keyframes [\w-]+ \{([\s\S]*?)\n\}/g)].map((x) => x[1]!);
    expect(steps.length).toBeGreaterThan(0);
    for (const body of steps) expect(body).not.toMatch(/filter:|clip-path:|width:|height:/);
  });
});
