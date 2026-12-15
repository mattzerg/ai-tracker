import { afterEach, describe, expect, it, vi } from "vitest";
import { modelSchema } from "../../../schemas/index.ts";
import { anthropicChangelog } from "./anthropic-changelog.ts";

describe("anthropicChangelog", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("emits Haiku 5.5 with schema-valid tiered prices and official provenance", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, status: 200 }));
    const result = await anthropicChangelog.run({ now: new Date("2026-10-11T00:00:00Z"), dryRun: true });
    const haiku = result.models?.find((m) => m.id === "anthropic__claude-haiku-5-5");

    expect(haiku).toBeDefined();
    expect(modelSchema.parse(haiku).pricing).toBeNull();
    expect(haiku?.pricing_tiers).toHaveLength(2);
    expect(haiku?.sources).toContain("https://platform.claude.com/docs/en/about-claude/pricing");
    expect(haiku?.pricing_tiers?.[0].max_prompt_tokens_inclusive).toBe(100000);
    expect(haiku?.pricing_tiers?.[1].min_prompt_tokens_exclusive).toBe(100000);
  });
});
