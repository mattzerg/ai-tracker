// Zero-auth SWE-bench Verified leaderboard ingest source.
// Pulls public leaderboard JSON from swe-bench/swe-bench.github.io and fills
// benchmarks.swe_bench_verified (0-1 fraction) on matched catalog models.

import type { Model } from "../../../schemas/index.ts";
import { loadModels } from "../../../src/lib/data.ts";
import type { Source, SourceContext, SourceResult } from "../types.ts";

const SWEBENCH_URL =
  "https://raw.githubusercontent.com/swe-bench/swe-bench.github.io/master/data/leaderboards.json";

function canonKey(s: string): string {
  return s.toLowerCase().replace(/^[a-z0-9-]+[/_]+/, "").replace(/[^a-z0-9]/g, "");
}

interface SweEntry {
  name?: string;
  resolved?: number;
  tags?: string[];
}

export const swebenchSource: Source = {
  id: "swebench",
  description: "SWE-bench Verified official leaderboard JSON (zero-auth GitHub raw)",
  trust: "supplementary",
  async run(ctx: SourceContext): Promise<SourceResult> {
    const warnings: string[] = [];
    let entries: SweEntry[] = [];
    try {
      const res = await fetch(SWEBENCH_URL, {
        headers: { "user-agent": "ai-tracker-ingest/0.2 (+https://ai-tracker-dxu.pages.dev)" },
        signal: AbortSignal.timeout(15_000),
      });
      if (!res.ok) {
        warnings.push(`swebench HTTP ${res.status} — skipped`);
        return { source: "swebench", models: [], warnings, estimatedCostUsd: 0 };
      }
      const body = (await res.json()) as { leaderboards?: Array<{ name?: string; results?: SweEntry[] }> };
      const verified = body?.leaderboards?.find((lb) => /verified/i.test(lb.name ?? ""));
      entries = Array.isArray(verified?.results) ? verified.results : [];
    } catch (err) {
      warnings.push(`swebench fetch failed: ${err instanceof Error ? err.message : String(err)}`);
      return { source: "swebench", models: [], warnings, estimatedCostUsd: 0 };
    }

    // Track best verified score per canonical model mention
    const bestByCanon = new Map<string, number>();
    for (const row of entries) {
      if (!row?.name || typeof row.resolved !== "number" || !Number.isFinite(row.resolved)) continue;
      const frac = row.resolved > 1 ? Math.round((row.resolved / 100) * 1000) / 1000 : Math.round(row.resolved * 1000) / 1000;
      if (frac <= 0 || frac > 1) continue;
      const keys = [canonKey(row.name), ...(row.tags ?? []).map((t) => canonKey(t))];
      for (const k of keys) {
        if (!k) continue;
        const prev = bestByCanon.get(k) ?? 0;
        if (frac > prev) bestByCanon.set(k, frac);
      }
    }

    const models: Model[] = [];
    const today = ctx.now.toISOString().slice(0, 10);
    for (const m of loadModels()) {
      const tail = m.id.includes("__") ? m.id.split("__").pop()! : m.id;
      const score = bestByCanon.get(canonKey(tail)) ?? bestByCanon.get(canonKey(m.name));
      if (score === undefined) continue;
      models.push({
        ...m,
        benchmarks: { ...(m.benchmarks ?? {}), swe_bench_verified: score },
        last_verified: today,
        sources: Array.from(new Set([...m.sources, "https://www.swebench.com"])),
      });
    }
    return { source: "swebench", models, warnings, estimatedCostUsd: 0 };
  },
};
