// Cloudflare Pages Functions edge metering middleware (Wave 3, Track 7).
// Zero-PII, zero-cookie observability for both human and agent surfaces
// (JSON twins, Markdown twins, /llms.txt, /api/search.json, /dump/all.json, RSS).
// Never logs IP addresses, query strings, cookies, or raw User-Agent strings.

export type RouteBucket =
  | "llms_txt"
  | "search_index"
  | "dump_all"
  | "entity_json"
  | "entity_md"
  | "rss_feed"
  | "mcp_page"
  | "skills_page"
  | "html_page"
  | "static_asset"
  | "other";

export type UserAgentClass =
  | "ai_tracker_mcp"
  | "aitr_cli"
  | "claude_agent"
  | "openai_agent"
  | "google_agent"
  | "perplexity_agent"
  | "generic_bot"
  | "cli_client"
  | "browser"
  | "unknown";

export interface AnalyticsEngineDataset {
  writeDataPoint(event: {
    blobs?: string[];
    doubles?: number[];
    indexes?: string[];
  }): void;
}

export interface EdgeEnv {
  AGENT_METRICS?: AnalyticsEngineDataset;
}

export interface PagesContext {
  request: Request;
  env: EdgeEnv;
  next: () => Promise<Response>;
  waitUntil?: (promise: Promise<unknown>) => void;
}

export function classifyRouteBucket(pathname: string): RouteBucket {
  const p = pathname.toLowerCase();
  if (p === "/llms.txt" || p === "/llms-full.txt") return "llms_txt";
  if (p === "/api/search.json") return "search_index";
  if (p === "/dump/all.json") return "dump_all";
  if (p.endsWith(".rss") || p.endsWith(".xml") || p === "/changes.rss") return "rss_feed";
  if (/^\/(models|tools|repos|mcp|skills)\/[^/]+\.json$/.test(p)) return "entity_json";
  if (/^\/(models|tools|repos|mcp|skills)\/[^/]+\.md$/.test(p)) return "entity_md";
  if (p === "/mcp" || p.startsWith("/mcp/")) return "mcp_page";
  if (p === "/skills" || p.startsWith("/skills/")) return "skills_page";
  if (/\.(css|js|mjs|png|svg|ico|webp|woff2?|map)$/.test(p) || p.startsWith("/_astro/")) return "static_asset";
  if (!p.includes(".") || p.endsWith(".html") || p.endsWith("/")) return "html_page";
  return "other";
}

export function classifyUserAgent(ua: string | null | undefined): UserAgentClass {
  if (!ua || !ua.trim()) return "unknown";
  const lower = ua.toLowerCase();
  if (lower.includes("ai-tracker-mcp")) return "ai_tracker_mcp";
  if (lower.includes("aitr/") || lower.includes("aitr-cli")) return "aitr_cli";
  if (lower.includes("claudebot") || lower.includes("anthropic-ai") || lower.includes("claude-web")) return "claude_agent";
  if (lower.includes("gptbot") || lower.includes("oai-searchbot") || lower.includes("chatgpt-user")) return "openai_agent";
  if (lower.includes("google-extended") || lower.includes("googlebot") || lower.includes("gemini")) return "google_agent";
  if (lower.includes("perplexitybot") || lower.includes("perplexity-user")) return "perplexity_agent";
  if (/\b(curl|wget|httpie|python-requests|python-urllib|undici|node-fetch|go-http-client)\b/.test(lower)) return "cli_client";
  if (/\b(bot|crawler|spider|slurp|bingpreview|duckduckbot)\b/.test(lower)) return "generic_bot";
  if (lower.includes("mozilla/5.0") && (lower.includes("safari") || lower.includes("firefox") || lower.includes("chrome"))) {
    return "browser";
  }
  return "unknown";
}

export async function onRequest(context: PagesContext): Promise<Response> {
  const t0 = Date.now();
  const response = await context.next();
  const ms = Math.max(0, Date.now() - t0);

  if (context.env?.AGENT_METRICS) {
    try {
      const url = new URL(context.request.url);
      const bucket = classifyRouteBucket(url.pathname);
      if (bucket !== "static_asset") {
        const uaClass = classifyUserAgent(context.request.headers.get("user-agent"));
        const statusClass = `${Math.floor(response.status / 100)}xx`;
        const method = context.request.method.toUpperCase().slice(0, 8);
        context.env.AGENT_METRICS.writeDataPoint({
          blobs: [bucket, uaClass, statusClass, method],
          doubles: [1, ms],
          indexes: [bucket],
        });
      }
    } catch {
      // Edge metering is strictly non-blocking and fail-open.
    }
  }
  return response;
}
