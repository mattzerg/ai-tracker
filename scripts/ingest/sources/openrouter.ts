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
  const slash = orId.indexOf("/");
  if (slash <= 0) return null;
  const prefix = orId.slice(0, slash);
  const rest = orId.slice(slash + 1);
  const provider = PROVIDER_PREFIX_TO_PROVIDER[prefix];
  // Skip routing/billing variant suffixes (`:batch`, `:tee`, `:free`, `:exacto`, etc.)
  // so OpenRouter tier aliases never masquerade as distinct models.
  if (!provider || !rest || rest.includes(":")) return null;
  const cleanRest = rest.replace(/[^a-z0-9._-]/gi, "-").toLowerCase();
  const canonical = canonicalizeId(provider, cleanRest);
  return { provider, id: `${provider}__${canonical}` };
}

function stripProviderPrefix(name: string): string {
  // OR names look like "OpenAI: GPT-5.5 Pro" — strip the leading "<Vendor>: " prefix.
  const m = name.match(/^[A-Z][\w.&-]*:\s+(.+)$/);
  return m ? m[1] : name;
}

function parsePerMtok(raw: string | undefined): { value: number | null; valid: boolean } {
  if (raw == null || raw === "") return { value: null, valid: true };
  const n = Number(raw) * 1_000_000;
  if (!Number.isFinite(n) || n < 0) return { value: null, valid: false };
  return { value: Math.round(n * 1e6) / 1e6, valid: true };
}

function toModel(or: OpenRouterModel, now: Date): Model | null {
  const ent = toEntityId(or.id);
  if (!ent) return null;
  const released = or.created ? new Date(or.created * 1000).toISOString().slice(0, 10) : null;
  const ctx = or.context_length ?? or.top_provider?.context_length ?? null;
  const out = or.top_provider?.max_completion_tokens ?? null;
  const inP = parsePerMtok(or.pricing?.prompt);
  const outP = parsePerMtok(or.pricing?.completion);
  // OpenRouter reports 0/0 for non-token-billed models (e.g., per-song audio preview) and negative sentinels (-1)
  // for dynamic pricing; keep pricing null unless at least one valid side has a positive rate.
  const hasTokenPricing =
    inP.valid && outP.valid && ((inP.value ?? 0) > 0 || (outP.value ?? 0) > 0);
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
    pricing: hasTokenPricing
      ? { input_per_mtok: inP.value, output_per_mtok: outP.value, as_of: now.toISOString().slice(0, 10) }
      : null,
    links: {},
    tags: [],
    sources: [ENDPOINT],
    status: /(?:^|-)preview(?:$|-)/i.test(ent.id) ? "preview" : "ga",
  };
}

export const openrouter: Source = {
  id: "openrouter",
  description: "OpenRouter /api/v1/models — aggregator catalog covering most frontier providers.",
  trust: "supplementary",
  async run(ctx: SourceContext): Promise<SourceResult> {
    const warnings: string[] = [];
    let raw: { data: OpenRouterModel[] } | undefined;
    try {
      const res = await fetch(ENDPOINT, { headers: { "user-agent": "ai-tracker-ingest/0.1" } });
      if (!res.ok) {
        warnings.push(`HTTP ${res.status}`);
        return { source: "openrouter", warnings, estimatedCostUsd: 0 };
      }
      raw = (await res.json()) as { data: OpenRouterModel[] };
    } catch (err) {
      warnings.push(`fetch failed: ${(err as Error).message}`);
      return { source: "openrouter", warnings, estimatedCostUsd: 0 };
    }
    const models: Model[] = [];
    for (const or of raw.data) {
      const m = toModel(or, ctx.now);
      if (m) models.push(m);
    }
    return { source: "openrouter", models, warnings, estimatedCostUsd: 0 };
  },
};
