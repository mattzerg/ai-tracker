import { afterEach, describe, expect, it, vi } from "vitest";
import { openrouter } from "./openrouter.ts";

describe("openrouter", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("skips :batch/:tee suffix variants and treats 0/0 per-unit endpoints as null pricing", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        data: [
          {
            id: "openai/gpt-6.3-astra",
            name: "OpenAI: GPT-6.3 Astra",
            created: 1796947200,
            context_length: 1050000,
            pricing: { prompt: "0.000008", completion: "0.00004" },
          },
          {
            id: "openai/gpt-6.3-astra:batch",
            name: "OpenAI: GPT-6.3 Astra (Batch)",
            created: 1796947200,
            context_length: 1050000,
            pricing: { prompt: "0.000004", completion: "0.00002" },
          },
          {
            id: "deepseek/deepseek-v4.1-flash-1017:tee",
            name: "DeepSeek V4.1 Flash 1017 (TEE)",
            created: 1792195200,
            context_length: 1048576,
            pricing: { prompt: "0.0000003", completion: "0.0000012" },
          },
          {
            id: "google/lyria-3-clip-preview",
            name: "Google: Lyria 3 Clip Preview",
            created: 1774828800,
            context_length: 1048576,
            pricing: { prompt: "0", completion: "0" },
          },
          {
            id: "openai/gpt-embedding-preview-customtools",
            name: "OpenAI: Embedding Preview",
            created: 1774828800,
            context_length: 8192,
            pricing: { prompt: "0.0000001" },
          },
          {
            id: "x-ai/grok-dynamic-sentinel",
            name: "xAI: Grok Dynamic",
            created: 1774828800,
            context_length: 131072,
            pricing: { prompt: "-1", completion: "-1" },
          },
        ],
      }),
    }));

    const result = await openrouter.run({ now: new Date("2026-12-11T00:00:00Z"), dryRun: true });
    const ids = result.models?.map((m) => m.id) ?? [];

    expect(ids).toEqual([
      "openai__gpt-6.3-astra",
      "google__lyria-3-clip-preview",
      "openai__gpt-embedding-preview-customtools",
      "xai__grok-dynamic-sentinel",
    ]);
    const astra = result.models?.find((m) => m.id === "openai__gpt-6.3-astra");
    expect(astra?.pricing).toEqual({ input_per_mtok: 8, output_per_mtok: 40, as_of: "2026-12-11" });
    const lyria = result.models?.find((m) => m.id === "google__lyria-3-clip-preview");
    expect(lyria?.pricing).toBeNull();
    expect(lyria?.status).toBe("preview");
    const embed = result.models?.find((m) => m.id === "openai__gpt-embedding-preview-customtools");
    expect(embed?.pricing).toEqual({ input_per_mtok: 0.1, output_per_mtok: null, as_of: "2026-12-11" });
    expect(embed?.status).toBe("preview");
    const dynamic = result.models?.find((m) => m.id === "xai__grok-dynamic-sentinel");
    expect(dynamic?.pricing).toBeNull();
  });
});
