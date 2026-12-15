import type { Model } from "../../../schemas/index.ts";
import { canonicalizeId } from "../canonicalize.ts";
import type { Source, SourceContext, SourceResult } from "../types.ts";

interface OpenRouterModel {
  id: string;
  name: string;
  created?: number;
  context_length?: number;
  pricing?: { prompt?: string; completion?: string };
  top_provider?: { context_length?: number; max_completion_tokens?: number };
}

const ENDPOINT = "https://openrouter.ai/api/v1/models";

const PROVIDER_PREFIX_TO_PROVIDER: Record<string, string> = {
  "openai": "openai",
  "anthropic": "anthropic",
  "google": "google",
  "x-ai": "xai",
  "deepseek": "deepseek",
  "meta-llama": "meta",
  "mistralai": "mistral",
  "qwen": "alibaba",
  "cohere": "cohere",
};

function toLicenseFromProvider(provider: string): Model["license"] {
  if (provider === "meta") return "llama-community";
  if (["openai", "anthropic", "google", "xai", "deepseek", "cohere"].includes(provider)) return "proprietary";
  return "open-weights";
}

function toEntityId(orId: string): { provider: string; id: string } | null {
  const [prefix, rest] = orId.split("/");
  const provider = PROVIDER_PREFIX_TO_PROVIDER[prefix];
  if (!provider || !rest) return null;
  const cleanRest = rest.replace(/[^a-z0-9._-]/gi, "-").toLowerCase();
  const canonical = canonicalizeId(provider, cleanRest);
  return { provider, id: `${provider}__${canonical}` };
}

function stripProviderPrefix(name: string): string {
  // OR names look like "OpenAI: GPT-5.5 Pro" — strip the leading "<Vendor>: " prefix.
  const m = name.match(/^[A-Z][\w.&-]*:\s+(.+)$/);
  return m ? m[1] : name;
}

function parsePricePerMtok(raw: string | undefined, id: string, field: string, warnings: string[]): number | null {
  if (raw == null || raw === "") return null;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed) || parsed < 0) {
    warnings.push(`openrouter: ignored invalid ${field} price "${raw}" for ${id}`);
    return null;
  }
  return Math.round(parsed * 1_000_000 * 1e6) / 1e6;
}

function toModel(or: OpenRouterModel, now: Date, warnings: string[]): Model | null {
  if (!or || typeof or.id !== "string" || typeof or.name !== "string") return null;
  const ent = toEntityId(or.id);
  if (!ent) return null;
  const released = or.created ? new Date(or.created * 1000).toISOString().slice(0, 10) : null;
  const ctx = or.context_length ?? or.top_provider?.context_length ?? null;
  const out = or.top_provider?.max_completion_tokens ?? null;
  const inP = parsePricePerMtok(or.pricing?.prompt, ent.id, "prompt", warnings);
  const outP = parsePricePerMtok(or.pricing?.completion, ent.id, "completion", warnings);
  return {
    kind: "model",
    id: ent.id,
    name: stripProviderPrefix(or.name),
    provider: ent.provider,
    released,
    context_window: ctx && ctx > 0 ? ctx : null,
    output_window: out && out > 0 ? out : null,
    modalities: ["text"],
    license: toLicenseFromProvider(ent.provider),
    pricing:
      inP != null && outP != null
        ? { input_per_mtok: inP, output_per_mtok: outP, as_of: now.toISOString().slice(0, 10) }
        : null,
    links: {},
    tags: [],
    sources: [ENDPOINT],
    status: "ga",
  };
}

export const openrouter: Source = {
  id: "openrouter",
  description: "OpenRouter /api/v1/models — aggregator catalog covering most frontier providers.",
  trust: "supplementary",
  async run(ctx: SourceContext): Promise<SourceResult> {
    const warnings: string[] = [];
    let raw: { data?: unknown } | undefined;
    try {
      const res = await fetch(ENDPOINT, { headers: { "user-agent": "ai-tracker-ingest/0.1" } });
      if (!res.ok) {
        warnings.push(`HTTP ${res.status}`);
        return { source: "openrouter", warnings, estimatedCostUsd: 0 };
      }
      raw = (await res.json()) as { data?: unknown };
    } catch (err) {
      warnings.push(`fetch failed: ${(err as Error).message}`);
      return { source: "openrouter", warnings, estimatedCostUsd: 0 };
    }
    if (!raw || !Array.isArray(raw.data)) {
      warnings.push("invalid payload: missing data array");
      return { source: "openrouter", models: [], warnings, estimatedCostUsd: 0 };
    }
    const models: Model[] = [];
    for (const or of raw.data as OpenRouterModel[]) {
      const m = toModel(or, ctx.now, warnings);
      if (m) models.push(m);
    }
    return { source: "openrouter", models, warnings, estimatedCostUsd: 0 };
  },
};
