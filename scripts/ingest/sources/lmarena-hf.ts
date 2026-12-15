// Zero-auth LMArena Hugging Face leaderboard dataset source.
// Queries Hugging Face Datasets Server rows endpoint for lmarena-ai/leaderboard-dataset
// and emits a benchmark_update event linked to the cataloged #1 model without requiring an API key.

import fs from "node:fs";
import path from "node:path";
import type { Event } from "../../../schemas/index.ts";
import type { Source, SourceContext, SourceResult } from "../types.ts";

const HF_ROWS_URL =
  "https://datasets-server.huggingface.co/rows?dataset=lmarena-ai%2Fleaderboard-dataset&config=text&split=latest&offset=0&length=40";

interface HfRow {
  row?: {
    model?: string;
    model_name?: string;
    rating?: number;
    arena_score?: number;
    elo?: number;
    organization?: string;
  };
}

function normSlug(s: string): string {
  return s
    .replace(/\([^)]*\)/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function resolveCatalogModelId(modelName: string): string | null {
  const modelsDir = path.resolve(import.meta.dirname, "../../../data/models");
  if (!fs.existsSync(modelsDir)) return null;
  const target = normSlug(modelName);
  if (!target) return null;
  const ids = fs
    .readdirSync(modelsDir)
    .filter((f) => f.endsWith(".json"))
    .map((f) => f.slice(0, -5));
  for (const id of ids) {
    const suffix = id.includes("__") ? id.split("__").slice(1).join("__") : id;
    if (normSlug(suffix) === target) return id;
  }
  for (const id of ids) {
    const suffix = normSlug(id.includes("__") ? id.split("__").slice(1).join("__") : id);
    if (suffix && (target.startsWith(suffix) || suffix.startsWith(target))) return id;
  }
  return null;
}

export const lmarenaHf: Source = {
  id: "lmarena-hf",
  description: "LMArena Hugging Face leaderboard dataset (zero-auth Elo scores)",
  trust: "supplementary",
  async run(ctx: SourceContext): Promise<SourceResult> {
    const warnings: string[] = [];
    const events: Event[] = [];
    const dateStr = ctx.now.toISOString().slice(0, 10);

    try {
      const resp = await fetch(HF_ROWS_URL, {
        headers: { "User-Agent": "ai-tracker/1.0 (+https://ai-tracker-dxu.pages.dev)", Accept: "application/json" },
        signal: AbortSignal.timeout(15000),
      });
      if (!resp.ok) {
        return { source: "lmarena-hf", warnings: [`HTTP ${resp.status} from Hugging Face datasets-server (LMArena)`] };
      }
      const data = (await resp.json()) as { rows?: HfRow[] };
      const top = (data.rows ?? [])
        .map((r) => {
          const obj = r.row ?? {};
          const name = obj.model_name ?? obj.model ?? "";
          const score = obj.arena_score ?? obj.rating ?? obj.elo;
          return name && typeof score === "number" ? { name, score: Math.round(score) } : null;
        })
        .filter((x): x is { name: string; score: number } => Boolean(x))
        .slice(0, 10);

      if (top.length > 0) {
        const entityId = top.map((m) => resolveCatalogModelId(m.name)).find((id): id is string => Boolean(id));
        if (entityId) {
          const summary = top.slice(0, 5).map((m, i) => `#${i + 1} ${m.name} (${m.score})`).join(", ");
          events.push({
            date: dateStr,
            entity: entityId,
            type: "benchmark_update",
            summary: `LMArena text leaderboard snapshot (${dateStr}): ${summary}.`.slice(0, 280),
            source: "https://huggingface.co/datasets/lmarena-ai/leaderboard-dataset",
            submitted_by: "ingest-bot",
          });
        } else {
          warnings.push(`LMArena top models did not match any cataloged model ID (${top[0].name})`);
        }
      }
    } catch (err) {
      warnings.push(`LMArena HF fetch failed: ${String(err)}`);
    }

    return { source: "lmarena-hf", events, warnings, estimatedCostUsd: 0 };
  },
};
