import { describe, expect, it } from "vitest";
import { canonicalizeBenchmarkKey, lookupBenchmark, normalizeBenchmarkMap } from "./benchmarks.ts";

describe("benchmark canonicalization and alias resolution", () => {
  it("normalizes aliased benchmark keys to canonical keys", () => {
    expect(canonicalizeBenchmarkKey("hle")).toBe("hle_no_tools");
    expect(canonicalizeBenchmarkKey("humanitys_last_exam_no_tools")).toBe("hle_no_tools");
    expect(canonicalizeBenchmarkKey("terminal_bench_4_0")).toBe("terminal_bench");
    expect(canonicalizeBenchmarkKey("osworld_2_1_offline_subset")).toBe("osworld");
    expect(canonicalizeBenchmarkKey("chatbot_arena_elo")).toBe("arena_elo");
  });

  it("lookupBenchmark resolves both canonical and legacy aliased keys", () => {
    const bm = { humanitys_last_exam_no_tools: 0.42, terminal_bench_4_0: 0.61 };
    expect(lookupBenchmark(bm, "hle")).toBe(0.42);
    expect(lookupBenchmark(bm, "hle_no_tools")).toBe(0.42);
    expect(lookupBenchmark(bm, "terminal_bench")).toBe(0.61);
  });

  it("normalizeBenchmarkMap collapses aliases and drops non-finite values", () => {
    const out = normalizeBenchmarkMap({
      humanitys_last_exam_no_tools: 0.41,
      hle_no_tools: 0.45,
      terminal_bench_4_0: 0.62,
      broken: Number.NaN,
    });
    expect(out).toEqual({ hle_no_tools: 0.45, terminal_bench: 0.62 });
  });
});
