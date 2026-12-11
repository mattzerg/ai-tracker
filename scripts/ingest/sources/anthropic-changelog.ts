import type { Model } from "../../../schemas/index.ts";
import type { Source, SourceContext, SourceResult } from "../types.ts";

const CHANGELOG_URL = "https://platform.claude.com/docs/en/models/overview";

// Hand-curated extraction map. Official model pages and pricing supply the canonical
// rows for current and active legacy models. A release requires a reviewed entry below.
// HEAD checks availability only; it does not discover models or verify these rates.
interface AnthropicRow {
  apiId: string;          // "claude-opus-4-7"
  name: string;           // "Claude Opus 4.7"
  contextWindow: number;
  outputWindow: number;
  inputPerMtok?: number;
  outputPerMtok?: number;
  released: string | null;
  verifiedOn?: string;
  cachedInputPerMtok?: number;
  pricingTiers?: Array<{
    max_prompt_tokens_inclusive?: number;
    min_prompt_tokens_exclusive?: number;
    input_per_mtok: number;
    output_per_mtok: number;
    cached_input_per_mtok?: number;
  }>;
  pricingTiersAsOf?: string;
  tokenMultiplier?: number;
  refusalRisk?: string[];
  tags?: string[];
  docsUrl?: string;
  sources?: string[];
}

const KNOWN: AnthropicRow[] = [
  // Verified against platform.claude.com/docs/en/about-claude/pricing and models/overview on 2026-12-11.
  // Haiku 5.5 uses explicit prompt-length tiers; never flatten to a misleading rate.
  {"apiId": "claude-fable-5-2", "name": "Claude Fable 5.2", "contextWindow": 1000000, "outputWindow": 128000, "inputPerMtok": 8, "outputPerMtok": 40, "released": "2026-11-09", "verifiedOn": "2026-12-11", "cachedInputPerMtok": 0.2, "tokenMultiplier": 1.3, "tags": ["frontier", "long-context", "reasoning", "agentic-coding"], "docsUrl": "https://platform.claude.com/docs/en/models/fable-5-2/overview", "sources": ["https://platform.claude.com/docs/en/models/fable-5-2/overview", "https://platform.claude.com/docs/en/about-claude/pricing", "https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback"], "refusalRisk": ["cyber", "bio", "frontier_llm", "reasoning_extraction", "general_harms"]},
  {"apiId": "claude-opus-5-5", "name": "Claude Opus 5.5", "contextWindow": 1000000, "outputWindow": 128000, "inputPerMtok": 4, "outputPerMtok": 20, "released": "2026-09-22", "verifiedOn": "2026-12-11", "cachedInputPerMtok": 0.2, "tokenMultiplier": 1.3, "tags": ["frontier", "long-context", "reasoning", "agentic-coding"], "docsUrl": "https://platform.claude.com/docs/en/models/opus-5-5/overview", "sources": ["https://platform.claude.com/docs/en/models/opus-5-5/overview", "https://platform.claude.com/docs/en/about-claude/pricing", "https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback"], "refusalRisk": ["cyber", "bio", "frontier_llm", "reasoning_extraction", "general_harms"]},
  {"apiId": "claude-sonnet-5-5", "name": "Claude Sonnet 5.5", "contextWindow": 1000000, "outputWindow": 128000, "inputPerMtok": 2, "outputPerMtok": 10, "released": "2026-09-28", "verifiedOn": "2026-12-11", "cachedInputPerMtok": 0.1, "tokenMultiplier": 1.3, "tags": ["balanced", "long-context", "extended-thinking"], "docsUrl": "https://platform.claude.com/docs/en/models/sonnet-5-5/overview", "sources": ["https://platform.claude.com/docs/en/models/sonnet-5-5/overview", "https://platform.claude.com/docs/en/about-claude/pricing", "https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback"], "refusalRisk": ["cyber", "bio", "frontier_llm", "reasoning_extraction", "general_harms"]},
  {"apiId": "claude-haiku-5-5", "name": "Claude Haiku 5.5", "contextWindow": 1000000, "outputWindow": 128000, "released": "2026-10-07", "verifiedOn": "2026-12-11", "pricingTiersAsOf": "2026-12-11", "pricingTiers": [{"max_prompt_tokens_inclusive": 100000, "input_per_mtok": 0.1, "output_per_mtok": 0.5, "cached_input_per_mtok": 0.01}, {"min_prompt_tokens_exclusive": 100000, "input_per_mtok": 0.5, "output_per_mtok": 2.5, "cached_input_per_mtok": 0.05}], "tokenMultiplier": 1.3, "tags": ["high-volume", "fast", "small-model"], "docsUrl": "https://platform.claude.com/docs/en/models/haiku-5-5/overview", "sources": ["https://www.anthropic.com/claude-haiku-5-5", "https://platform.claude.com/docs/en/models/haiku-5-5/overview", "https://platform.claude.com/docs/en/about-claude/pricing"]},
  {"apiId": "claude-fable-5-1", "name": "Claude Fable 5.1", "contextWindow": 1000000, "outputWindow": 128000, "inputPerMtok": 10, "outputPerMtok": 50, "released": "2026-09-01", "verifiedOn": "2026-12-11", "cachedInputPerMtok": 0.25, "tokenMultiplier": 1.3, "tags": ["frontier", "long-context", "reasoning", "agentic-coding"], "docsUrl": "https://platform.claude.com/docs/en/models/fable-5-1/overview", "sources": ["https://platform.claude.com/docs/en/models/fable-5-1/overview", "https://platform.claude.com/docs/en/about-claude/pricing", "https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback"], "refusalRisk": ["cyber", "bio", "frontier_llm", "reasoning_extraction", "general_harms"]},
  {"apiId": "claude-fable-5", "name": "Claude Fable 5", "contextWindow": 1000000, "outputWindow": 128000, "inputPerMtok": 10, "outputPerMtok": 50, "released": "2026-06-09", "verifiedOn": "2026-12-11", "cachedInputPerMtok": 1.0, "tokenMultiplier": 1.3, "tags": ["frontier", "long-context", "reasoning", "agentic-coding"], "docsUrl": "https://platform.claude.com/docs/en/about-claude/models/introducing-claude-fable-5", "sources": ["https://platform.claude.com/docs/en/about-claude/models/introducing-claude-fable-5", "https://platform.claude.com/docs/en/about-claude/pricing"], "refusalRisk": ["cyber", "bio"]},
  {"apiId": "claude-opus-5", "name": "Claude Opus 5", "contextWindow": 1000000, "outputWindow": 128000, "inputPerMtok": 5, "outputPerMtok": 25, "released": "2026-07-24", "verifiedOn": "2026-12-11", "cachedInputPerMtok": 0.5, "tokenMultiplier": 1.3, "tags": ["frontier", "long-context", "reasoning", "agentic-coding", "legacy"], "docsUrl": "https://platform.claude.com/docs/en/models/opus-5/overview", "sources": ["https://platform.claude.com/docs/en/models/opus-5/overview", "https://platform.claude.com/docs/en/about-claude/pricing", "https://platform.claude.com/docs/en/build-with-claude/refusals-and-fallback"], "refusalRisk": ["cyber", "bio", "frontier_llm", "reasoning_extraction", "general_harms"]},
  {"apiId": "claude-sonnet-5", "name": "Claude Sonnet 5", "contextWindow": 1000000, "outputWindow": 128000, "inputPerMtok": 2, "outputPerMtok": 10, "released": "2026-06-30", "verifiedOn": "2026-12-11", "cachedInputPerMtok": 0.2, "tokenMultiplier": 1.3, "tags": ["balanced", "long-context", "extended-thinking", "legacy"], "docsUrl": "https://platform.claude.com/docs/en/models/sonnet-5/overview", "sources": ["https://platform.claude.com/docs/en/models/sonnet-5/overview", "https://platform.claude.com/docs/en/about-claude/pricing"]},
  { apiId: "claude-opus-4-8",   name: "Claude Opus 4.8",   contextWindow: 1_000_000, outputWindow: 128_000, inputPerMtok: 5, outputPerMtok: 25, cachedInputPerMtok: 0.5, released: "2026-05-28", verifiedOn: "2026-12-11" },
  { apiId: "claude-opus-4-7",   name: "Claude Opus 4.7",   contextWindow: 1_000_000, outputWindow: 128_000, inputPerMtok: 5, outputPerMtok: 25, cachedInputPerMtok: 0.5, released: "2026-04-16", verifiedOn: "2026-12-11" },
  { apiId: "claude-opus-4-6",   name: "Claude Opus 4.6",   contextWindow: 1_000_000, outputWindow: 128_000, inputPerMtok: 5, outputPerMtok: 25, cachedInputPerMtok: 0.5, released: "2026-02-04", verifiedOn: "2026-12-11" },
  { apiId: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", contextWindow: 1_000_000, outputWindow: 128_000, inputPerMtok: 3, outputPerMtok: 15, cachedInputPerMtok: 0.3, released: "2026-02-17", verifiedOn: "2026-12-11" },
  { apiId: "claude-haiku-4-5",  name: "Claude Haiku 4.5",  contextWindow: 200_000,   outputWindow: 64_000,  inputPerMtok: 1, outputPerMtok: 5,  cachedInputPerMtok: 0.1, released: "2025-10-15", verifiedOn: "2026-12-11" },
];

function toModel(row: AnthropicRow, now: Date): Model {
  return {
    kind: "model",
    id: `anthropic__${row.apiId}`,
    name: row.name,
    provider: "anthropic",
    released: row.released,
    context_window: row.contextWindow,
    output_window: row.outputWindow,
    modalities: ["text", "vision"],
    license: "proprietary",
    pricing: row.pricingTiers
      ? null
      : { input_per_mtok: row.inputPerMtok ?? null, output_per_mtok: row.outputPerMtok ?? null, as_of: row.verifiedOn ?? now.toISOString().slice(0, 10), ...(row.cachedInputPerMtok != null ? { cached_input_per_mtok: row.cachedInputPerMtok } : {}) },
    ...(row.pricingTiers ? { pricing_tiers: row.pricingTiers, pricing_tiers_as_of: row.pricingTiersAsOf ?? row.verifiedOn ?? now.toISOString().slice(0, 10) } : {}),
    links: { homepage: "https://www.anthropic.com/claude", docs: row.docsUrl ?? CHANGELOG_URL },
    tags: row.tags ?? [],
    sources: row.sources ?? [CHANGELOG_URL],
    status: "ga",
    ...(row.tokenMultiplier != null ? { token_multiplier: row.tokenMultiplier } : {}),
    ...(row.refusalRisk?.length ? { refusal_risk: row.refusalRisk } : {}),
  };
}

export const anthropicChangelog: Source = {
  id: "anthropic-changelog",
  description: "Anthropic platform.claude.com models overview — authoritative pricing, context, output window.",
  trust: "authoritative",
  async run(ctx: SourceContext): Promise<SourceResult> {
    const warnings: string[] = [];
    // Reachability gate: we don't try to parse the markdown live (page is JS-rendered docs),
    // we use the curated KNOWN map and confirm the canonical URL still 200s. If the gate
    // fails, we still emit but flag warnings so the PR catches it.
    try {
      const res = await fetch(CHANGELOG_URL, {
        method: "HEAD",
        headers: { "user-agent": "ai-tracker-ingest/0.1" },
      });
      if (!res.ok) warnings.push(`reachability HEAD ${res.status} — KNOWN map may be stale`);
    } catch (err) {
      warnings.push(`reachability fetch failed: ${(err as Error).message}`);
    }
    const models = KNOWN.map((r) => toModel(r, ctx.now));
    return { source: "anthropic-changelog", models, warnings, estimatedCostUsd: 0 };
  },
};
