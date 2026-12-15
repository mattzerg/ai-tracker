// Zero-auth OpenRouter live performance & capability enrichment source.
// Pulls public /api/v1/models metadata to enrich capability_flags (structured_outputs,
// tool_use, reasoning_effort, prompt_caching), optional throughput/TTFT metrics when
// exposed, and last_verified timestamps on existing catalog models.

import type { Model } from "../../../schemas/index.ts";
import { loadModels } from "../../../src/lib/data.ts";
import { canonicalizeId } from "../canonicalize.ts";
import type { Source, SourceContext, SourceResult } from "../types.ts";

const ENDPOINT = "https://openrouter.ai/api/v1/models";

const PREFIX_MAP: Record<string, string> = {
  openai: "openai",
  anthropic: "anthropic",
  google: "google",
  "x-ai": "xai",
  deepseek: "deepseek",
  "meta-llama": "meta",
  mistralai: "mistral",
  qwen: "alibaba",
  cohere: "cohere",
};

interface OrPerfModel {
  id?: string;
  supported_parameters?: string[];
  pricing?: { input_cache_read?: string };
  top_provider?: {
    is_moderated?: boolean;
    latency?: number;
    throughput?: number;
  };
}

function toTrackerId(orId: string): string | null {
  const [prefix, rest] = orId.split("/");
  const provider = PREFIX_MAP[prefix];
  if (!provider || !rest) return null;
  const cleanRest = rest.replace(/[^a-z0-9._-]/gi, "-").toLowerCase();
  return `${provider}__${canonicalizeId(provider, cleanRest)}`;
}

export const openrouterPerfSource: Source = {
  id: "openrouter-perf",
  description: "OpenRouter capability flags and latency/throughput enrichment (zero-auth)",
  trust: "supplementary",
  async run(ctx: SourceContext): Promise<SourceResult> {
    const warnings: string[] = [];
    let rows: OrPerfModel[] = [];
    try {
      const res = await fetch(ENDPOINT, {
        headers: { "user-agent": "ai-tracker-ingest/0.2 (+https://ai-tracker-dxu.pages.dev)" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        warnings.push(`openrouter-perf HTTP ${res.status}`);
        return { source: "openrouter-perf", models: [], warnings, estimatedCostUsd: 0 };
      }
      const body = (await res.json()) as { data?: unknown };
      if (!Array.isArray(body?.data)) {
        warnings.push("openrouter-perf payload missing data array");
        return { source: "openrouter-perf", models: [], warnings, estimatedCostUsd: 0 };
      }
      rows = body.data as OrPerfModel[];
    } catch (err) {
      warnings.push(`openrouter-perf fetch failed: ${err instanceof Error ? err.message : String(err)}`);
      return { source: "openrouter-perf", models: [], warnings, estimatedCostUsd: 0 };
    }

    const byId = new Map<string, OrPerfModel>();
    for (const r of rows) {
      if (!r?.id) continue;
      const tid = toTrackerId(r.id);
      if (tid) byId.set(tid, r);
    }

    const today = ctx.now.toISOString().slice(0, 10);
    const models: Model[] = [];
    for (const m of loadModels()) {
      const hit = byId.get(m.id);
      if (!hit) continue;
      const params = new Set(hit.supported_parameters ?? []);
      const flags = {
        ...(m.capability_flags ?? {}),
        ...(params.has("structured_outputs") || params.has("response_format") ? { structured_outputs: true } : {}),
        ...(params.has("tools") ? { tool_use: true } : {}),
        ...(params.has("reasoning") || params.has("include_reasoning") ? { reasoning_effort: true } : {}),
        ...(hit.pricing?.input_cache_read ? { prompt_caching: true } : {}),
      };
      const ttft = typeof hit.top_provider?.latency === "number" && Number.isFinite(hit.top_provider.latency) && hit.top_provider.latency >= 0
        ? Math.round(hit.top_provider.latency * 1000)
        : m.performance?.ttft_ms ?? null;
      const tps = typeof hit.top_provider?.throughput === "number" && Number.isFinite(hit.top_provider.throughput) && hit.top_provider.throughput > 0
        ? Math.round(hit.top_provider.throughput * 10) / 10
        : m.performance?.throughput_tps ?? null;
      const performance =
        ttft != null || tps != null
          ? {
              ttft_ms: ttft,
              throughput_tps: tps,
              measured_at: today,
              provider_endpoint: "openrouter",
              source: ENDPOINT,
            }
          : m.performance;

      models.push({
        ...m,
        ...(Object.keys(flags).length > 0 ? { capability_flags: flags } : {}),
        ...(performance ? { performance } : {}),
        last_verified: today,
      });
    }
    return { source: "openrouter-perf", models, warnings, estimatedCostUsd: 0 };
  },
};
