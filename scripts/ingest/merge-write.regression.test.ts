import { mkdtempSync, readdirSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { modelSchema, type Event, type Model } from "../../schemas/index.ts";
import { diffEvents, diffModels } from "./diff.ts";
import { mergeModel } from "./merge.ts";
import { eventSlug, writeDiff } from "./writer.ts";

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function baseModel(overrides: Partial<Model> = {}): Model {
  return modelSchema.parse({
    kind: "model",
    id: "anthropic__claude-test",
    name: "Claude Test",
    provider: "anthropic",
    released: "2026-10-01",
    context_window: 200_000,
    modalities: ["text"],
    license: "proprietary",
    pricing: { input_per_mtok: 2, output_per_mtok: 10, cached_input_per_mtok: 0.5, as_of: "2026-10-01" },
    links: {},
    tags: [],
    sources: ["https://platform.claude.com/docs/en/models/overview"],
    status: "ga",
    ...overrides,
  });
}

describe("mergeModel + writeDiff regressions (A1, A3, A4, A5, F10)", () => {
  it("A3: authoritative cached_input_per_mtok change propagates", () => {
    const existing = baseModel();
    const proposed = baseModel({
      pricing: { input_per_mtok: 2, output_per_mtok: 10, cached_input_per_mtok: 0.1, as_of: "2026-12-14" },
    });
    const merged = mergeModel(existing, proposed, { trust: "authoritative" });
    expect(merged.pricing?.cached_input_per_mtok).toBe(0.1);
    expect(merged.pricing?.as_of).toBe("2026-12-14");
  });

  it("A4: authoritative pricing_tiers update propagates and diffs", () => {
    const existing = baseModel({
      pricing: null,
      pricing_tiers: [
        { max_prompt_tokens_inclusive: 200_000, input_per_mtok: 0.1, output_per_mtok: 0.5 },
        { min_prompt_tokens_exclusive: 200_000, input_per_mtok: 0.2, output_per_mtok: 1.0 },
      ],
      pricing_tiers_as_of: "2026-10-07",
    });
    const proposed = baseModel({
      pricing: null,
      pricing_tiers: [
        { max_prompt_tokens_inclusive: 200_000, input_per_mtok: 0.2, output_per_mtok: 0.8 },
        { min_prompt_tokens_exclusive: 200_000, input_per_mtok: 0.4, output_per_mtok: 1.6 },
      ],
      pricing_tiers_as_of: "2026-12-14",
    });
    const merged = mergeModel(existing, proposed, { trust: "authoritative" });
    expect(merged.pricing_tiers?.[0]?.input_per_mtok).toBe(0.2);
    expect(merged.pricing_tiers_as_of).toBe("2026-12-14");
    const d = diffModels([existing], [merged]);
    expect(d.updated).toHaveLength(1);
    expect(d.updated[0]?.fields).toContain("pricing_tiers");
  });

  it("A5: supplementary flat pricing never corrupts a tiered model", () => {
    const tiered = baseModel({
      pricing: null,
      pricing_tiers: [
        { max_prompt_tokens_inclusive: 200_000, input_per_mtok: 0.1, output_per_mtok: 0.5 },
        { min_prompt_tokens_exclusive: 200_000, input_per_mtok: 0.2, output_per_mtok: 1.0 },
      ],
      pricing_tiers_as_of: "2026-10-07",
    });
    const flatSupp = baseModel({
      pricing: { input_per_mtok: 0.1, output_per_mtok: 0.5, as_of: "2026-12-14" },
    });
    const merged = mergeModel(tiered, flatSupp, { trust: "supplementary" });
    expect(modelSchema.safeParse(merged).success).toBe(true);
    expect(merged.pricing).toBeNull();
    expect(merged.pricing_tiers).toHaveLength(2);
  });

  it("A1: same-day input and output price_change events are both persisted cleanly", () => {
    const dir = mkdtempSync(join(tmpdir(), "aitr-w0-"));
    tmpDirs.push(dir);
    const evIn: Event = {
      date: "2026-12-14",
      entity: "anthropic__claude-test",
      type: "price_change",
      summary: "Input dropped",
      delta: { field: "pricing.input_per_mtok", from: 4, to: 3 },
      source: "https://platform.claude.com/docs/en/models/overview",
      submitted_by: "ingest-bot",
    };
    const evOut: Event = {
      date: "2026-12-14",
      entity: "anthropic__claude-test",
      type: "price_change",
      summary: "Output dropped",
      delta: { field: "pricing.output_per_mtok", from: 20, to: 15 },
      source: "https://platform.claude.com/docs/en/models/overview",
      submitted_by: "ingest-bot",
    };
    const eDiff = diffEvents([], [evIn, evOut]);
    expect(eDiff.added).toHaveLength(2);
    expect(eventSlug(evIn)).not.toBe(eventSlug(evOut));
    writeDiff(
      { added: [], updated: [], unchanged: 0 },
      { added: [], updated: [], unchanged: 0 },
      { added: [], updated: [], unchanged: 0 },
      eDiff,
      [],
      [],
      [],
      { dataRoot: dir },
    );
    const files = readdirSync(join(dir, "events")).filter((f) => f.endsWith(".json")).sort();
    expect(files).toHaveLength(2);
    const fields = files.map((f) => JSON.parse(readFileSync(join(dir, "events", f), "utf8")).delta.field).sort();
    expect(fields).toEqual(["pricing.input_per_mtok", "pricing.output_per_mtok"]);
  });
});
