// Zero-auth OSS Insight trending AI/agent repositories source.
// Pulls https://api.ossinsight.io/v1/trends/repos (past_week) and filters to
// AI, LLM, agent, MCP, evaluation, and developer-workflow repositories.

import type { Repo } from "../../../schemas/index.ts";
import type { Source, SourceContext, SourceResult } from "../types.ts";

const OSS_INSIGHT_URL = "https://api.ossinsight.io/v1/trends/repos?period=past_week";
const AI_FILTER_RE =
  /\b(ai|llm|agent|agentic|mcp|model context protocol|claude|codex|openai|anthropic|gemini|deepseek|qwen|ollama|rag|embedding|vector|whisper|vlm|prompt|eval|benchmark|skill|copilot|browser[- ]?use|scraper|crawl|workflow|automation)\b/i;

interface OssInsightRow {
  repo_name?: string;
  primary_language?: string | null;
  description?: string | null;
  stars?: string | number | null;
  forks?: string | number | null;
}

function inferCategory(blob: string): Repo["category"] {
  const low = blob.toLowerCase();
  if (low.includes("mcp")) return "mcp";
  if (low.includes("skill")) return "skill";
  if (low.includes("browser") || low.includes("playwright") || low.includes("crawl")) return "browser-automation";
  if (low.includes("eval") || low.includes("benchmark")) return "eval";
  if (low.includes("rag") || low.includes("retrieval")) return "rag";
  if (low.includes("vector")) return "vector-db";
  if (low.includes("coding") || low.includes("claude") || low.includes("codex") || low.includes("copilot")) return "coding-agent";
  if (low.includes("ollama") || low.includes("local") || low.includes("llama")) return "local-models";
  if (low.includes("workflow") || low.includes("automation")) return "workflow-automation";
  return "agent-framework";
}

export const ossInsight: Source = {
  id: "oss-insight",
  description: "OSS Insight weekly trending AI/agent GitHub repos (zero-auth)",
  trust: "supplementary",
  async run(_ctx: SourceContext): Promise<SourceResult> {
    const warnings: string[] = [];
    const repos: Repo[] = [];

    let rows: OssInsightRow[] = [];
    try {
      const resp = await fetch(OSS_INSIGHT_URL, {
        headers: { "User-Agent": "ai-tracker/1.0 (+https://ai-tracker-dxu.pages.dev)", Accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });
      if (!resp.ok) {
        return { source: "oss-insight", warnings: [`HTTP ${resp.status} from OSS Insight`] };
      }
      const parsed = (await resp.json()) as { data?: { rows?: OssInsightRow[] } };
      rows = parsed.data?.rows ?? [];
    } catch (err) {
      return { source: "oss-insight", warnings: [`OSS Insight fetch failed: ${String(err)}`] };
    }

    for (const row of rows) {
      const fullName = (row.repo_name ?? "").trim();
      if (!fullName.includes("/")) continue;
      const desc = (row.description ?? "").trim();
      const blob = `${fullName} ${desc}`;
      if (!AI_FILTER_RE.test(blob)) continue;

      const [owner, name] = fullName.split("/", 2);
      const repoUrl = `https://github.com/${owner}/${name}`;
      const id = `github__${owner.toLowerCase()}_${name.toLowerCase()}`.replace(/[^a-z0-9_-]+/g, "-");
      const starsNum = row.stars != null ? Number.parseInt(String(row.stars), 10) : null;
      const forksNum = row.forks != null ? Number.parseInt(String(row.forks), 10) : null;

      repos.push({
        kind: "repo",
        id,
        owner,
        name,
        full_name: fullName,
        description: desc || null,
        category: inferCategory(blob),
        language: row.primary_language ?? null,
        license: null,
        stars: Number.isFinite(starsNum) && (starsNum ?? 0) >= 0 ? starsNum : null,
        forks: Number.isFinite(forksNum) && (forksNum ?? 0) >= 0 ? forksNum : null,
        topics: ["oss-insight-trending"],
        homepage: null,
        repo_url: repoUrl,
        package_urls: [],
        created_at: null,
        pushed_at: null,
        archived: false,
        tags: ["trending", "oss-insight"],
        sources: [repoUrl, "https://ossinsight.io"],
      });
    }

    return { source: "oss-insight", repos, warnings, estimatedCostUsd: 0 };
  },
};
