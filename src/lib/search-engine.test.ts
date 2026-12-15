import { describe, expect, it } from "vitest";
import {
  classifyContextTier,
  classifyLicense,
  classifyPriceTier,
  defaultState,
  executeSearch,
  formatContextCompact,
  formatPriceCompact,
  formatStarsCompact,
  highlightTokens,
  parseQuery,
  searchParamsToState,
  stateToSearchParams,
  type SearchIndex,
} from "./search-engine.ts";

const FIXTURE: SearchIndex = {
  generated_at: "2026-12-01T18:00:00Z",
  schema_version: 1,
  models: [
    {
      kind: "model",
      id: "anthropic__claude-fable-5-2",
      name: "Claude Fable 5.2",
      provider: "anthropic",
      context: 1_000_000,
      tags: ["frontier", "coding", "reasoning"],
      license: "proprietary",
      input_price: 8,
      output_price: 40,
      released: "2026-11-09",
    },
    {
      kind: "model",
      id: "anthropic__claude-haiku-4-5",
      name: "Claude Haiku 4.5",
      provider: "anthropic",
      context: 200_000,
      tags: ["fast", "coding"],
      license: "proprietary",
      input_price: 0.8,
      output_price: 4,
      released: "2026-08-15",
    },
    {
      kind: "model",
      id: "deepseek__deepseek-r2",
      name: "DeepSeek R2",
      provider: "deepseek",
      context: 128_000,
      tags: ["reasoning", "coding"],
      license: "MIT",
      input_price: 0.55,
      output_price: 2.19,
      released: "2026-10-01",
    },
    {
      kind: "model",
      id: "meta__llama-4-maverick",
      name: "Llama 4 Maverick",
      provider: "meta",
      context: 1_000_000,
      tags: ["open", "multimodal"],
      license: "Llama-4",
      input_price: null,
      output_price: null,
      released: "2026-09-10",
    },
  ],
  tools: [
    {
      kind: "tool",
      id: "tool__claude-code",
      name: "Claude Code",
      vendor: "Anthropic",
      category: "ide",
      oss: false,
      free_tier: false,
      tags: ["coding", "cli", "agent"],
      built_on: ["anthropic__claude-fable-5-2", "anthropic__claude-haiku-4-5"],
    },
    {
      kind: "tool",
      id: "tool__aider",
      name: "Aider",
      vendor: "Aider",
      category: "ide",
      oss: true,
      free_tier: true,
      tags: ["coding", "cli"],
      built_on: ["anthropic__claude-fable-5-2"],
    },
    {
      kind: "tool",
      id: "tool__langgraph",
      name: "LangGraph",
      vendor: "LangChain",
      category: "agent-framework",
      oss: true,
      free_tier: true,
      tags: ["agent", "workflows"],
      built_on: ["anthropic__claude-fable-5-2", "deepseek__deepseek-r2"],
    },
  ],
  repos: [
    {
      kind: "repo",
      id: "github__anthropics-claude-sdk",
      name: "claude-sdk",
      full_name: "anthropics/claude-sdk",
      owner: "anthropics",
      category: "sdk",
      language: "TypeScript",
      license: "MIT",
      stars: 24_500,
      archived: false,
      tags: ["claude", "agent", "mcp"],
      pushed_at: "2026-11-30",
    },
    {
      kind: "repo",
      id: "github__langchain-langgraph",
      name: "langgraph",
      full_name: "langchain-ai/langgraph",
      owner: "langchain-ai",
      category: "agent-framework",
      language: "Python",
      license: "MIT",
      stars: 82_100,
      archived: false,
      tags: ["agent", "graph"],
      pushed_at: "2026-11-29",
    },
  ],
  events: [
    {
      slug: "2026-11-09__anthropic__claude-fable-5-2__released",
      date: "2026-11-09",
      type: "released",
      entity: "anthropic__claude-fable-5-2",
      entity_name: "Claude Fable 5.2",
      summary: "Claude Fable 5.2 released by anthropic. 1,000,000-token context, $8/$40 per MTok.",
    },
    {
      slug: "2026-10-15__deepseek__deepseek-r2__price_change",
      date: "2026-10-15",
      type: "price_change",
      entity: "deepseek__deepseek-r2",
      entity_name: "DeepSeek R2",
      summary: "Input price dropped to $0.55 per MTok, undercutting Claude Haiku 4.5.",
    },
  ],
};

describe("search-engine query parsing & multi-token matching", () => {
  it("matches multi-word queries across name and tags (AND semantics)", () => {
    const state = { ...defaultState(), q: "claude coding" };
    const res = executeSearch(FIXTURE, state);
    expect(res.models.map((x) => x.item.id)).toEqual([
      "anthropic__claude-fable-5-2",
      "anthropic__claude-haiku-4-5",
    ]);
    // Claude Code ranks #1 (title match); Aider matches via coding tag + built_on claude (#2); LangGraph excluded (no coding).
    expect(res.tools.map((x) => x.item.id)).toEqual(["tool__claude-code", "tool__aider"]);
    expect(res.repos).toHaveLength(0);
  });

  it("ranks exact/title matches above summary mentions", () => {
    const state = { ...defaultState(), q: "claude haiku" };
    const res = executeSearch(FIXTURE, state);
    expect(res.models[0].item.id).toBe("anthropic__claude-haiku-4-5");
    expect(res.models).toHaveLength(1);
    expect(res.events[0].item.entity).toBe("deepseek__deepseek-r2");
  });

  it("parses structured operator prefixes and friendly phrases", () => {
    const p1 = parseQuery("provider:anthropic is:1m coding");
    expect(p1.providers).toEqual(["anthropic"]);
    expect(p1.contextTiers).toEqual(["1m"]);
    expect(p1.tokens).toEqual(["coding"]);

    const p2 = parseQuery("open weights");
    expect(p2.licenseClasses).toEqual(["open"]);
    expect(p2.tokens).toEqual([]);

    const res = executeSearch(FIXTURE, { ...defaultState(), q: "open weights" });
    expect(res.models.map((x) => x.item.id)).toEqual([
      "deepseek__deepseek-r2",
      "meta__llama-4-maverick",
    ]);
  });

  it("supports lang: and is:oss operators cleanly", () => {
    const resLang = executeSearch(FIXTURE, { ...defaultState(), q: "lang:python agent" });
    expect(resLang.repos.map((x) => x.item.full_name)).toEqual(["langchain-ai/langgraph"]);
    expect(resLang.models).toHaveLength(0);

    const resOss = executeSearch(FIXTURE, { ...defaultState(), q: "is:oss coding" });
    expect(resOss.tools.map((x) => x.item.id)).toEqual(["tool__aider"]);
  });
});

describe("disjunctive facets & sorting", () => {
  it("computes disjunctive provider counts so selecting one provider keeps siblings selectable", () => {
    const state = defaultState();
    state.tab = "models";
    state.filters.providers = ["anthropic"];
    const res = executeSearch(FIXTURE, state);

    expect(res.models).toHaveLength(2);
    const providerMap = new Map(res.facets.providers.map((o) => [o.value, o]));
    expect(providerMap.get("anthropic")).toMatchObject({ count: 2, active: true });
    expect(providerMap.get("deepseek")).toMatchObject({ count: 1, active: false });
    expect(providerMap.get("meta")).toMatchObject({ count: 1, active: false });
  });

  it("applies objective sorts (lowest price, largest context, most stars)", () => {
    const byPrice = executeSearch(FIXTURE, { ...defaultState(), tab: "models", sort: "price-asc" });
    expect(byPrice.models[0].item.id).toBe("deepseek__deepseek-r2");
    expect(byPrice.models[1].item.id).toBe("anthropic__claude-haiku-4-5");
    expect(byPrice.models[2].item.id).toBe("anthropic__claude-fable-5-2");

    const byStars = executeSearch(FIXTURE, { ...defaultState(), tab: "repos", sort: "stars-desc" });
    expect(byStars.repos[0].item.full_name).toBe("langchain-ai/langgraph");
  });
});

describe("zero-result recovery & URL state", () => {
  it("suggests removing blocking facet or switching to a matching tab on 0 results", () => {
    const state = defaultState();
    state.q = "claude";
    state.tab = "models";
    state.filters.providers = ["deepseek"];
    const res = executeSearch(FIXTURE, state);

    expect(res.visibleTotal).toBe(0);
    expect(res.relaxations.some((r) => r.kind === "remove_facet" && r.facetKey === "providers" && r.count === 2)).toBe(true);
  });

  it("round-trips state to/from URLSearchParams cleanly", () => {
    const state = defaultState();
    state.q = "claude coding";
    state.tab = "models";
    state.sort = "price-asc";
    state.filters.providers = ["anthropic", "deepseek"];
    state.filters.contextTiers = ["1m"];

    const params = stateToSearchParams(state);
    expect(params.get("q")).toBe("claude coding");
    expect(params.get("tab")).toBe("models");
    expect(params.get("sort")).toBe("price-asc");
    expect(params.get("provider")).toBe("anthropic,deepseek");
    expect(params.get("ctx")).toBe("1m");

    expect(searchParamsToState(params)).toEqual(state);
  });
});

describe("formatters & safe multi-token highlighting", () => {
  it("escapes HTML while highlighting multiple matched tokens", () => {
    const out = highlightTokens("<Claude> Fable & Coding", ["claude", "coding"]);
    expect(out).toBe("&lt;<mark>Claude</mark>&gt; Fable &amp; <mark>Coding</mark>");
  });

  it("formats context, price, stars, and classifies tiers accurately", () => {
    expect(formatContextCompact(1_000_000)).toBe("1M ctx");
    expect(formatContextCompact(200_000)).toBe("200K ctx");
    expect(formatPriceCompact(8, 40)).toBe("$8 / $40 MTok");
    expect(formatPriceCompact(0.55, 2.19)).toBe("$0.55 / $2.19 MTok");
    expect(formatStarsCompact(172_510)).toBe("172.5k");
    expect(classifyLicense("MIT")).toBe("open");
    expect(classifyLicense("proprietary")).toBe("proprietary");
    expect(classifyPriceTier(FIXTURE.models[0])).toBe("over-5");
    expect(classifyPriceTier(FIXTURE.models[1])).toBe("under-1");
    expect(classifyPriceTier(FIXTURE.models[3])).toBe("free");
    expect(classifyContextTier(1_000_000)).toBe("1m");
    expect(classifyContextTier(200_000)).toBe("200k");
  });
});
