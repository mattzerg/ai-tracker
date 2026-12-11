import type { Model } from "../../../schemas/index.ts";
import type { Source, SourceContext, SourceResult } from "../types.ts";

const DOCS_URL = "https://api-docs.deepseek.com/quick_start/pricing";
const HOMEPAGE = "https://deepseek.com";

interface DeepSeekRow {
  apiId: string;
  name: string;
  released: string | null;
  contextWindow: number;
  outputWindow: number | null;
  modalities?: Model["modalities"];
  license?: Model["license"];
  inputPerMtok: number;
  outputPerMtok: number;
  cachedInputPerMtok?: number;
  tags: string[];
  status: Model["status"];
}

// Pricing as published on api-docs.deepseek.com/quick_start/pricing (standard/peak rates).
// DeepSeek V4.1 Flash (deepseek-flash) and V4 Pro 0813 (deepseek-v4-pro) are current GA;
// earlier deepseek-v4-flash and deepseek-v4-flash-vision-exp snapshots are retired.
const KNOWN: DeepSeekRow[] = [
  {
    apiId: "deepseek-v4.1-flash-1017",
    name: "DeepSeek V4.1 Flash 1017",
    released: "2026-10-17",
    contextWindow: 1_048_576,
    outputWindow: 384_000,
    modalities: ["text", "vision"],
    license: "mit",
    inputPerMtok: 0.3,
    outputPerMtok: 1.2,
    cachedInputPerMtok: 0.006,
    tags: ["fast", "long-context", "budget"],
    status: "ga",
  },
  {
    apiId: "deepseek-v4-pro-0813",
    name: "DeepSeek V4 Pro 0813",
    released: "2026-08-12",
    contextWindow: 1_048_576,
    outputWindow: 384_000,
    license: "mit",
    inputPerMtok: 1.32,
    outputPerMtok: 3.96,
    cachedInputPerMtok: 0.044,
    tags: ["frontier", "long-context", "budget"],
    status: "ga",
  },
  {
    apiId: "deepseek-v4-pro",
    name: "DeepSeek V4 Pro",
    released: "2026-04-24",
    contextWindow: 1_048_576,
    outputWindow: 384_000,
    inputPerMtok: 0.435,
    outputPerMtok: 0.87,
    tags: ["reasoning", "thinking", "long-context", "discounted"],
    status: "deprecated",
  },
  {
    apiId: "deepseek-v4-flash",
    name: "DeepSeek V4 Flash",
    released: "2026-04-24",
    contextWindow: 1_048_576,
    outputWindow: 384_000,
    inputPerMtok: 0.14,
    outputPerMtok: 0.28,
    tags: ["fast", "cheap", "long-context"],
    status: "retired",
  },
  {
    apiId: "deepseek-v3.2-exp",
    name: "DeepSeek V3.2 Exp",
    released: "2025-09-29",
    contextWindow: 163_840,
    outputWindow: 65_536,
    inputPerMtok: 0.27,
    outputPerMtok: 0.41,
    tags: ["experimental", "long-context"],
    status: "ga",
  },
  {
    apiId: "deepseek-r1-0528",
    name: "DeepSeek R1 0528",
    released: "2025-05-28",
    contextWindow: 163_840,
    outputWindow: 32_768,
    inputPerMtok: 0.5,
    outputPerMtok: 2.15,
    tags: ["reasoning"],
    status: "ga",
  },
  {
    apiId: "deepseek-r1",
    name: "DeepSeek R1",
    released: "2025-01-20",
    contextWindow: 64_000,
    outputWindow: 16_000,
    inputPerMtok: 0.7,
    outputPerMtok: 2.5,
    tags: ["reasoning"],
    status: "ga",
  },
];

function toModel(row: DeepSeekRow, now: Date): Model {
  return {
    kind: "model",
    id: `deepseek__${row.apiId}`,
    name: row.name,
    provider: "deepseek",
    released: row.released,
    context_window: row.contextWindow,
    output_window: row.outputWindow,
    modalities: row.modalities ?? ["text"],
    license: row.license ?? "proprietary",
    pricing: {
      input_per_mtok: row.inputPerMtok,
      output_per_mtok: row.outputPerMtok,
      as_of: now.toISOString().slice(0, 10),
      ...(row.cachedInputPerMtok != null ? { cached_input_per_mtok: row.cachedInputPerMtok } : {}),
    },
    links: { homepage: HOMEPAGE, docs: DOCS_URL },
    tags: row.tags,
    sources: [DOCS_URL],
    status: row.status,
  };
}

export const deepseekModels: Source = {
  id: "deepseek-models",
  description: "DeepSeek api-docs pricing — authoritative pricing + context for V3/V4/R1 family.",
  trust: "authoritative",
  async run(ctx: SourceContext): Promise<SourceResult> {
    const warnings: string[] = [];
    try {
      const res = await fetch(DOCS_URL, { method: "HEAD", headers: { "user-agent": "ai-tracker-ingest/0.1" } });
      if (!res.ok && res.status !== 401 && res.status !== 403 && res.status !== 405) {
        warnings.push(`reachability HEAD ${res.status} — KNOWN map may be stale`);
      }
    } catch (err) {
      warnings.push(`reachability fetch failed: ${(err as Error).message}`);
    }
    return { source: "deepseek-models", models: KNOWN.map((r) => toModel(r, ctx.now)), warnings, estimatedCostUsd: 0 };
  },
};
