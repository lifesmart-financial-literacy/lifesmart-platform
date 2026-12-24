// Scripts, styles, fonts, logos and the web manifest.
import { ANALYTICS_BOOT_JS } from "../analytics-boot";
import type { App, Ctx, Shared } from "./context";
import { CLIENT_ASSETS } from "../generated/client";
import { LIFESMART_ANALYTICS_JS } from "../analytics-vendor";
import { brandAsset, webManifest } from "../brand-assets";
import { fontBytes } from "../fonts";
import { readLogo, themeCss } from "../orgs/brand";

export function registerAssets(app: App, { deps }: Shared) {
  const script = (body: string) => (c: Ctx) => {
    c.header("content-type", "text/javascript; charset=utf-8");
    c.header("cache-control", "public, max-age=300");
    return c.body(body);
  };
  // The address changes with the content, so a browser never needs to ask twice.
  for (const [name, asset] of Object.entries(CLIENT_ASSETS)) {
    app.get(`/assets/${name}`, (c) => {
      const current = c.req.query("v") === asset.hash;
      c.header("content-type", asset.type);
      c.header(
        "cache-control",
        current ? "public, max-age=31536000, immutable" : "public, max-age=300",
      );
      return c.body(asset.body);
    });
  }
  app.get("/assets/analytics-boot.js", script(ANALYTICS_BOOT_JS));
  app.get("/assets/lifesmart-analytics.js", script(LIFESMART_ANALYTICS_JS));
  app.get("/assets/fonts/:name", (c) => {
    const bytes = fontBytes(c.req.param("name"));
    if (!bytes) return c.notFound();
    c.header("content-type", "font/woff2");
    c.header("cache-control", "public, max-age=31536000, immutable");
    return c.body(bytes as unknown as ArrayBuffer);
  });
  const brand = (name: string) => (c: Ctx) => {
    const asset = brandAsset(name);
    if (!asset) return c.notFound();
    c.header("content-type", asset.type);
    c.header("cache-control", "public, max-age=86400");
    return c.body(asset.bytes as unknown as ArrayBuffer);
  };
  app.get("/favicon.ico", brand("favicon.ico"));
  app.get("/apple-touch-icon.png", brand("apple-touch-icon.png"));
  // An organisation's own logo and colour. Both change address when they change.
  app.get("/brand/org/:id/:version", async (c) => {
    const logo = await readLogo(deps.sql(c.env), c.req.param("id"));
    if (!logo) return c.notFound();
    c.header("content-type", logo.type);
    c.header("cache-control", "public, max-age=31536000, immutable");
    return c.body(logo.bytes as unknown as ArrayBuffer);
  });
  app.get("/brand/theme/:colour{[0-9a-f]{6}\\.css}", (c) => {
    c.header("content-type", "text/css; charset=utf-8");
    c.header("cache-control", "public, max-age=31536000, immutable");
    return c.body(themeCss(`#${c.req.param("colour").slice(0, 6)}`));
  });
  app.get("/brand/:name", (c) => {
    const name = c.req.param("name");
    const asset = brandAsset(name);
    if (!asset) return c.notFound();
    c.header("content-type", asset.type);
    c.header("cache-control", "public, max-age=86400");
    return c.body(asset.bytes as unknown as ArrayBuffer);
  });
  app.get("/manifest.webmanifest", (c) => {
    c.header("content-type", "application/manifest+json; charset=utf-8");
    c.header("cache-control", "public, max-age=3600");
    return c.body(webManifest(c.env.ACCOUNTS_URL || "https://accounts.lifesmartfinance.com"));
  });
}
