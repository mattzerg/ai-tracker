// Zero-auth LiveBench contamination-free benchmark source.
// Queries HuggingFace Datasets Server for livebench/model_judgment or leaderboard rows
// and populates benchmarks.livebench (0-1 fraction) on matched catalog models.

import type { Model } from "../../../schemas/index.ts";
import { loadModels } from "../../../src/lib/data.ts";
import type { Source, SourceContext, SourceResult } from "../types.ts";

const LIVEBENCH_URL =
  "https://datasets-server.huggingface.co/rows?dataset=livebench%2Fleaderboard&config=default&split=test&offset=0&length=100";

function canonKey(s: string): string {
  return s.toLowerCase().replace(/^[a-z0-9-]+[/_]+/, "").replace(/[^a-z0-9]/g, "");
}

export const livebenchSource: Source = {
  id: "livebench",
  description: "LiveBench contamination-free reasoning/coding benchmark scores (zero-auth HF dataset)",
  trust: "supplementary",
  async run(ctx: SourceContext): Promise<SourceResult> {
    const warnings: string[] = [];
    let rows: Array<{ row?: Record<string, unknown> }> = [];
    try {
      const res = await fetch(LIVEBENCH_URL, {
        headers: { "user-agent": "ai-tracker-ingest/0.2 (+https://ai-tracker-dxu.pages.dev)" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        warnings.push(`livebench HTTP ${res.status} — skipped`);
        return { source: "livebench", models: [], warnings, estimatedCostUsd: 0 };
      }
      const body = (await res.json()) as { rows?: Array<{ row?: Record<string, unknown> }> };
      if (!Array.isArray(body?.rows)) {
        warnings.push("livebench payload missing rows array");
        return { source: "livebench", models: [], warnings, estimatedCostUsd: 0 };
      }
      rows = body.rows;
    } catch (err) {
      warnings.push(`livebench fetch failed: ${err instanceof Error ? err.message : String(err)}`);
      return { source: "livebench", models: [], warnings, estimatedCostUsd: 0 };
    }

    const scoreByCanon = new Map<string, number>();
    for (const item of rows) {
      const r = item?.row;
      if (!r || typeof r !== "object") continue;
      const rawName = String(r.model ?? r.model_name ?? r.Model ?? "").trim();
      const rawScore = Number(r.global_average ?? r["Global Average"] ?? r.average ?? r.score);
      if (!rawName || !Number.isFinite(rawScore) || rawScore <= 0) continue;
      const frac = rawScore > 1 ? Math.round((rawScore / 100) * 1000) / 1000 : Math.round(rawScore * 1000) / 1000;
      if (frac > 0 && frac <= 1) scoreByCanon.set(canonKey(rawName), frac);
    }

    const models: Model[] = [];
    const today = ctx.now.toISOString().slice(0, 10);
    for (const m of loadModels()) {
      const tail = m.id.includes("__") ? m.id.split("__").pop()! : m.id;
      const score = scoreByCanon.get(canonKey(tail)) ?? scoreByCanon.get(canonKey(m.name));
      if (score === undefined) continue;
      models.push({
        ...m,
        benchmarks: { ...(m.benchmarks ?? {}), livebench: score },
        last_verified: today,
        sources: Array.from(new Set([...m.sources, "https://livebench.ai"])),
      });
    }
    return { source: "livebench", models, warnings, estimatedCostUsd: 0 };
  },
};
