import { describe, expect, it } from "vitest";
import { defaultState, executeSearch, type SearchIndex } from "./search-engine.ts";

const INDEX: SearchIndex = {
  schema_version: 1,
  generated_at: "2026-12-14T00:00:00Z",
  models: [
    {
      kind: "model",
      id: "meta__llama-test",
      name: "Llama Test",
      provider: "meta",
      license: "mit",
      context: 128_000,
      input_price: 0.2,
      output_price: 0.4,
      released: "2026-10-01",
      tags: ["open-weights"],
    },
    {
      kind: "model",
      id: "openai__gpt-test",
      name: "GPT Test",
      provider: "openai",
      license: "proprietary",
      context: 200_000,
      input_price: 2,
      output_price: 10,
      released: "2026-10-01",
      tags: ["frontier"],
    },
  ],
  tools: [
    {
      kind: "tool",
      id: "helper",
      name: "Helper Tool",
      vendor: "Acme",
      category: "ide",
      oss: true,
      free_tier: true,
      tags: ["code"],
      built_on: [],
    },
  ],
  repos: [
    {
      kind: "repo",
      id: "github__acme_mit-repo",
      name: "mit-repo",
      full_name: "acme/mit-repo",
      owner: "acme",
      category: "mcp",
      language: "TypeScript",
      license: "MIT",
      stars: 1200,
      archived: false,
      tags: [],
      pushed_at: "2026-12-01",
    },
  ],
  events: [
    {
      slug: "2026-12-14__meta__llama-test__released",
      date: "2026-12-14",
      entity: "meta__llama-test",
      entity_name: "Llama Test",
      type: "released",
      summary: "Released Llama Test",
    },
  ],
};

describe("search-engine operator regressions (E1)", () => {
  it("E1: license:mit matches only MIT models and repos, excluding tools and events", () => {
    const res = executeSearch(INDEX, { ...defaultState(), q: "license:mit" });
    expect.soft(res.models.map((m) => m.item.id)).toEqual(["meta__llama-test"]);
    expect.soft(res.repos.map((r) => r.item.id)).toEqual(["github__acme_mit-repo"]);
    expect.soft(res.tools.map((t) => t.item.id)).toEqual([]);
    expect.soft(res.events).toEqual([]);
  });
});
