import { copyFileSync, mkdirSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "astro/config";
import sitemap from "@astrojs/sitemap";

function withHttpsScheme(value) {
  return /^https?:\/\//i.test(value) ? value : `https://${value}`;
}

const rawSite =
  process.env.SITE_URL ||
  (process.env.CF_PAGES_URL ? withHttpsScheme(process.env.CF_PAGES_URL) : "http://localhost:4321");

function normalizeSite(value) {
  let url;
  try {
    url = new URL(value);
  } catch {
    throw new Error("[astro.config] SITE_URL must be an absolute http(s) URL.");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error("[astro.config] SITE_URL must use http or https.");
  }
  if (url.pathname !== "/" || url.search || url.hash) {
    throw new Error("[astro.config] SITE_URL must be an origin without a path, query, or hash.");
  }
  return url.origin;
}

// Optional mount point, e.g. SITE_BASE_PATH=/ai-tracker for zergai.com/ai-tracker.
// Unset (the default) keeps the site at the origin root, exactly as before.
// SITE_URL stays an origin; the path lives here so canonical URLs, links and
// assets all take it from one place (import.meta.env.BASE_URL, see src/lib/site.ts).
const base = (process.env.SITE_BASE_PATH || "/").replace(/\/+$/, "") || "/";
if (base !== "/" && !/^\/(?:[a-zA-Z0-9_-]+)(?:\/[a-zA-Z0-9_-]+)*$/.test(base)) {
  throw new Error("[astro.config] SITE_BASE_PATH must be a root-relative path of simple segments.");
}

// Stage only explicitly public assets. Astro otherwise copies every file in
// public/ into the bundle, so a stray file dropped there would be published.
const PUBLIC_ASSETS = ["favicon.svg", "_headers"];
const root = fileURLToPath(new URL(".", import.meta.url));
const publicAssets = join(root, ".astro", "public-assets");
mkdirSync(publicAssets, { recursive: true });
for (const name of PUBLIC_ASSETS) {
  copyFileSync(join(root, "public", name), join(publicAssets, name));
}
const staged = readdirSync(publicAssets).sort();
if (staged.join() !== [...PUBLIC_ASSETS].sort().join()) {
  throw new Error(`[astro.config] unexpected file in .astro/public-assets: ${staged.join(", ")}`);
}

export default defineConfig({
  base,
  publicDir: publicAssets,
  vite: { define: { __TRACKER_PUBLIC_BUILD__: "true" } },
  site: normalizeSite(rawSite),
  output: "static",
  trailingSlash: "never",
  build: {
    format: "file",
  },
  integrations: [sitemap()],
});
