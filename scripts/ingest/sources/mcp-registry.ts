// Zero-auth Official MCP Registry ingest source.
// Pulls documented MCP servers with public GitHub repositories from
// https://registry.modelcontextprotocol.io/v0.1/servers (supplementary trust).

import type { Repo, Tool } from "../../../schemas/index.ts";
import type { Source, SourceContext, SourceResult } from "../types.ts";

const MCP_REGISTRY_URL = "https://registry.modelcontextprotocol.io/v0.1/servers?limit=50";
const GH_RE = /^https?:\/\/(?:www\.)?github\.com\/([A-Za-z0-9_.-]+)\/([A-Za-z0-9_.-]+)/i;

interface RegistryServerEntry {
  server?: {
    name?: string;
    description?: string;
    repository?: { url?: string };
    websiteUrl?: string;
    version?: string;
    packages?: Array<{ registryType?: string; transport?: { type?: string } }>;
    remotes?: Array<{ type?: string }>;
  };
  _meta?: Record<string, unknown>;
}

function toSlug(raw: string): string {
  const s = raw.toLowerCase().replace(/[^a-z0-9_-]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  return /^[a-z0-9]/.test(s) ? s.slice(0, 64) : `mcp-${s.slice(0, 60)}`;
}

export const mcpRegistry: Source = {
  id: "mcp-registry",
  description: "Official MCP Registry (zero-auth public server catalog)",
  trust: "supplementary",
  async run(_ctx: SourceContext): Promise<SourceResult> {
    const warnings: string[] = [];
    const tools: Tool[] = [];
    const repos: Repo[] = [];
    const seenRepo = new Set<string>();

    let payload: { servers?: RegistryServerEntry[] };
    try {
      const resp = await fetch(MCP_REGISTRY_URL, {
        headers: { "User-Agent": "ai-tracker/1.0 (+https://ai-tracker-dxu.pages.dev)", Accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });
      if (!resp.ok) {
        return { source: "mcp-registry", warnings: [`HTTP ${resp.status} from MCP Registry`] };
      }
      payload = (await resp.json()) as { servers?: RegistryServerEntry[] };
    } catch (err) {
      return { source: "mcp-registry", warnings: [`MCP Registry fetch failed: ${String(err)}`] };
    }

    for (const entry of payload.servers ?? []) {
      const srv = entry.server;
      if (!srv?.name) continue;
      const repoUrlRaw = srv.repository?.url?.trim() ?? "";
      const m = GH_RE.exec(repoUrlRaw);
      if (!m) continue;
      const owner = m[1];
      const repoName = m[2].replace(/\.git$/i, "");
      const fullName = `${owner}/${repoName}`;
      const normKey = fullName.toLowerCase();
      if (seenRepo.has(normKey)) continue;
      seenRepo.add(normKey);

      const cleanRepoUrl = `https://github.com/${owner}/${repoName}`;
      const homepage = srv.websiteUrl?.startsWith("http") ? srv.websiteUrl : cleanRepoUrl;
      const id = `github__${owner.toLowerCase()}_${repoName.toLowerCase()}`.replace(/[^a-z0-9_-]+/g, "-");

      repos.push({
        kind: "repo",
        id,
        owner,
        name: repoName,
        full_name: fullName,
        description: srv.description?.trim() || null,
        category: "mcp",
        language: null,
        license: null,
        stars: null,
        forks: null,
        topics: ["mcp", "mcp-server"],
        homepage,
        repo_url: cleanRepoUrl,
        package_urls: [],
        created_at: null,
        pushed_at: null,
        archived: false,
        tags: ["mcp", "mcp-registry"],
        sources: [cleanRepoUrl, "https://registry.modelcontextprotocol.io"],
      });

      tools.push({
        kind: "tool",
        id: toSlug(`mcp-${owner}-${repoName}`),
        name: srv.name,
        vendor: owner,
        category: "mcp",
        released: null,
        built_on_models: [],
        oss: true,
        oss_repo: cleanRepoUrl,
        pricing_tiers: [{ name: "Free", monthly_usd: 0, per_seat: false, notes: "Open-source MCP server" }],
        free_tier: true,
        modalities: ["text", "code"],
        links: { homepage, ...(homepage !== cleanRepoUrl ? { docs: cleanRepoUrl } : {}) },
        tags: ["mcp", "mcp-server", "mcp-registry"],
        sources: [cleanRepoUrl, "https://registry.modelcontextprotocol.io"],
        status: "ga",
      });
    }

    return { source: "mcp-registry", repos, tools, warnings, estimatedCostUsd: 0 };
  },
};
