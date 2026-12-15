export interface BenchmarkMeta {
  key: string;
  label: string;
  unit: "fraction" | "elo" | "index" | "score";
  higherIsBetter: boolean;
  range: [number, number];
  category: "general" | "coding" | "reasoning" | "agentic" | "contamination-free" | "computer-use";
  saturated?: boolean;
}

export const BENCHMARK_CANONICAL: Record<string, BenchmarkMeta> = {
  arena_elo: { key: "arena_elo", label: "LMArena Elo", unit: "elo", higherIsBetter: true, range: [900, 1600], category: "general" },
  quality_index: { key: "quality_index", label: "Intelligence Index", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "general" },
  swe_bench_verified: { key: "swe_bench_verified", label: "SWE-bench Verified", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "coding" },
  swe_bench_pro: { key: "swe_bench_pro", label: "SWE-bench Pro", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "coding" },
  terminal_bench: { key: "terminal_bench", label: "Terminal-Bench", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "agentic" },
  gpqa_diamond: { key: "gpqa_diamond", label: "GPQA Diamond", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "reasoning" },
  hle_no_tools: { key: "hle_no_tools", label: "Humanity's Last Exam (No Tools)", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "reasoning" },
  hle_with_tools: { key: "hle_with_tools", label: "Humanity's Last Exam (Tools)", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "agentic" },
  livebench: { key: "livebench", label: "LiveBench Global", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "contamination-free" },
  osworld: { key: "osworld", label: "OSWorld", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "computer-use" },
  aime_2025: { key: "aime_2025", label: "AIME 2025", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "reasoning" },
  arc_agi_2: { key: "arc_agi_2", label: "ARC-AGI 2", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "reasoning" },
  mmlu_pro: { key: "mmlu_pro", label: "MMLU-Pro", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "general" },
  mmlu: { key: "mmlu", label: "MMLU", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "general", saturated: true },
  humaneval: { key: "humaneval", label: "HumanEval", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "coding", saturated: true },
  math: { key: "math", label: "MATH", unit: "fraction", higherIsBetter: true, range: [0, 1], category: "reasoning", saturated: true },
};

export const BENCHMARK_ALIASES: Record<string, string> = {
  hle: "hle_no_tools",
  humanitys_last_exam_no_tools: "hle_no_tools",
  humanitys_last_exam_with_tools: "hle_with_tools",
  terminal_bench_4_0: "terminal_bench",
  osworld_2_1_offline_subset: "osworld",
  chatbot_arena_elo: "arena_elo",
};

export function canonicalizeBenchmarkKey(key: string): string {
  const norm = key.trim().toLowerCase();
  return BENCHMARK_ALIASES[norm] ?? norm;
}

export function normalizeBenchmarkMap(raw: Record<string, number> | undefined): Record<string, number> {
  if (!raw) return {};
  const out: Record<string, number> = {};
  for (const [k, v] of Object.entries(raw)) {
    if (typeof v !== "number" || !Number.isFinite(v)) continue;
    const canon = canonicalizeBenchmarkKey(k);
    // Prefer exact canonical key if already present; otherwise fill from alias.
    if (out[canon] === undefined || k === canon) {
      out[canon] = v;
    }
  }
  return out;
}

export function lookupBenchmark(benchmarks: Record<string, number> | undefined, requestedKey: string): number | undefined {
  if (!benchmarks) return undefined;
  if (benchmarks[requestedKey] !== undefined) return benchmarks[requestedKey];
  const canon = canonicalizeBenchmarkKey(requestedKey);
  if (benchmarks[canon] !== undefined) return benchmarks[canon];
  for (const [k, v] of Object.entries(benchmarks)) {
    if (canonicalizeBenchmarkKey(k) === canon) return v;
  }
  return undefined;
}
