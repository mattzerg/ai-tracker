// Astro includes the configured mount in BASE_URL, including in development.
export const siteBase = (import.meta.env?.BASE_URL ?? "/").replace(/\/$/, "");

export function requireSite(site: URL | undefined): URL {
  if (!site) throw new Error("Astro.site must be configured for canonical URLs.");
  return site;
}
