// Zero-auth agent skills ecosystem ingest source (GitHub topic:agent-skills).
// Discovers widely starred public agent skill repositories with real repo metadata (supplementary trust).

import type { Repo, Tool } from "../../../schemas/index.ts";
import type { Source, SourceContext, SourceResult } from "../types.ts";

const GH_AGENT_SKILLS_URL =
  "https://api.github.com/search/repositories?q=topic:agent-skills+archived:false+fork:false&sort=stars&order=desc&per_page=15";

interface GhSearchItem {
  full_name?: string;
  name?: string;
  owner?: { login?: string };
  description?: string | null;
  language?: string | null;
  license?: { spdx_id?: string | null } | null;
  stargazers_count?: number;
  forks_count?: number;
  topics?: string[];
  homepage?: string | null;
  html_url?: string;
  created_at?: string | null;
  pushed_at?: string | null;
  archived?: boolean;
}

export const skillsEcosystem: Source = {
  id: "skills-ecosystem",
  description: "Public agent skills ecosystem repositories (GitHub topic:agent-skills zero-auth)",
  trust: "supplementary",
  async run(_ctx: SourceContext): Promise<SourceResult> {
    const warnings: string[] = [];
    const repos: Repo[] = [];
    const tools: Tool[] = [];
    const seen = new Set<string>();

    try {
      const resp = await fetch(GH_AGENT_SKILLS_URL, {
        headers: {
          "User-Agent": "ai-tracker/1.0 (+https://ai-tracker-dxu.pages.dev)",
          Accept: "application/vnd.github+json",
        },
        signal: AbortSignal.timeout(15000),
      });
      if (!resp.ok) {
        return { source: "skills-ecosystem", warnings: [`HTTP ${resp.status} from GitHub topic:agent-skills`] };
      }
      const payload = (await resp.json()) as { items?: GhSearchItem[] };
      for (const item of payload.items ?? []) {
        const owner = item.owner?.login?.trim() ?? "";
        const name = item.name?.trim() ?? "";
        const fullName = item.full_name?.trim() ?? (owner && name ? `${owner}/${name}` : "");
        const repoUrl = item.html_url?.trim() ?? "";
        const desc = (item.description ?? "").trim();
        if (!owner || !name || !fullName || !repoUrl.startsWith("https://github.com/")) continue;
        if (item.archived) continue;
        if (/\binstagram\b/i.test(desc) || (Array.isArray(item.topics) && item.topics.some((t) => /\binstagram\b/i.test(t)))) continue;
        const key = fullName.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);

        const id = `github__${owner.toLowerCase()}_${name.toLowerCase()}`.replace(/[^a-z0-9_-]+/g, "-");
        const license = item.license?.spdx_id && item.license.spdx_id !== "NOASSERTION" ? item.license.spdx_id : null;
        const rawHomepage = (item.homepage ?? "").trim();
        const homepage = /^https?:\/\//i.test(rawHomepage) ? rawHomepage : null;
        const topics = Array.isArray(item.topics) ? item.topics.slice(0, 12) : ["agent-skills"];

        repos.push({
          kind: "repo",
          id,
          owner,
          name,
          full_name: fullName,
          description: desc || `Agent skill repository (${fullName})`,
          category: "skill",
          language: item.language ?? null,
          license,
          stars: typeof item.stargazers_count === "number" ? item.stargazers_count : null,
          forks: typeof item.forks_count === "number" ? item.forks_count : null,
          topics,
          homepage,
          repo_url: repoUrl,
          package_urls: [],
          created_at: item.created_at ? item.created_at.slice(0, 10) : null,
          pushed_at: item.pushed_at ? item.pushed_at.slice(0, 10) : null,
          archived: false,
          tags: ["skill", "agent-skills"],
          sources: [repoUrl],
        });
      }
    } catch (err) {
      warnings.push(`skills-ecosystem fetch failed: ${String(err)}`);
    }

    return { source: "skills-ecosystem", repos, tools, warnings, estimatedCostUsd: 0 };
  },
};
