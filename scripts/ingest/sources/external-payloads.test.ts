import { afterEach, describe, expect, it, vi } from "vitest";
import { modelSchema } from "../../../schemas/index.ts";
import { benchmarkAggregator } from "./benchmark-aggregator.ts";
import { openrouter } from "./openrouter.ts";

afterEach(() => {
  vi.restoreAllMocks();
});

describe("external payload hardening (A6, C1, C2, C3)", () => {
  it("A6: openrouter handles 200 response missing data array without throwing", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "upstream degraded" })));
    const res = await openrouter.run({ now: new Date("2026-12-14T00:00:00Z"), dryRun: true });
    expect(res.models ?? []).toEqual([]);
    expect(res.warnings?.some((w) => w.includes("missing data array"))).toBe(true);
  });

  it("C1 & C2: openrouter drops negative sentinel and NaN prices while emitting valid control row", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        Response.json({
          data: [
            { id: "openai/gpt-neg", name: "OpenAI: GPT Neg", pricing: { prompt: "-1", completion: "-1" } },
            { id: "openai/gpt-nan", name: "OpenAI: GPT NaN", pricing: { prompt: "free", completion: "NaN" } },
            { id: "openai/gpt-ok", name: "OpenAI: GPT OK", pricing: { prompt: "0.000002", completion: "0.000008" } },
          ],
        }),
      ),
    );
    const res = await openrouter.run({ now: new Date("2026-12-14T00:00:00Z"), dryRun: true });
    expect(res.models).toHaveLength(3);
    for (const m of res.models ?? []) {
      expect(modelSchema.safeParse(m).success).toBe(true);
    }
    const ok = res.models?.find((m) => m.id === "openai__gpt-ok");
    expect(ok?.pricing?.input_per_mtok).toBe(2);
    expect(ok?.pricing?.output_per_mtok).toBe(8);
    expect(res.models?.find((m) => m.id === "openai__gpt-neg")?.pricing).toBeNull();
    expect(res.models?.find((m) => m.id === "openai__gpt-nan")?.pricing).toBeNull();
  });

  it("C3: benchmark-aggregator skips rows missing modelId without crashing", async () => {
    const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
      props: {
        pageProps: {
          models: [
            { name: "Broken Row" },
            { modelId: "openai/gpt-5.5", slug: "gpt-5.5", name: "GPT-5.5", provider: "openai", benchmarks: { mmlu: 92.1 } },
          ],
        },
      },
    })}</script>`;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(html, { status: 200 })));
    const res = await benchmarkAggregator.run({ now: new Date("2026-12-14T00:00:00Z"), dryRun: true });
    expect(res.warnings?.some((w) => w.includes("missing modelId"))).toBe(true);
  });
});
