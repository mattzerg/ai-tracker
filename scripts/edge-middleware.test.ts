import { describe, expect, it, vi } from "vitest";
import { classifyRouteBucket, classifyUserAgent, onRequest } from "../functions/_middleware.ts";

describe("CF Pages edge metering middleware", () => {
  it("classifies human and agent routes accurately", () => {
    expect(classifyRouteBucket("/llms.txt")).toBe("llms_txt");
    expect(classifyRouteBucket("/api/search.json")).toBe("search_index");
    expect(classifyRouteBucket("/dump/all.json")).toBe("dump_all");
    expect(classifyRouteBucket("/models/anthropic__claude-opus-5-5.json")).toBe("entity_json");
    expect(classifyRouteBucket("/mcp/mcp__context7.md")).toBe("entity_md");
    expect(classifyRouteBucket("/skills/skill__obsidian-markdown.json")).toBe("entity_json");
    expect(classifyRouteBucket("/changes.rss")).toBe("rss_feed");
    expect(classifyRouteBucket("/mcp/")).toBe("mcp_page");
    expect(classifyRouteBucket("/skills")).toBe("skills_page");
    expect(classifyRouteBucket("/picker")).toBe("html_page");
    expect(classifyRouteBucket("/_astro/chunk.js")).toBe("static_asset");
  });

  it("classifies agent vs browser UAs without retaining raw UA strings", () => {
    expect(classifyUserAgent("ai-tracker-mcp/0.2.0")).toBe("ai_tracker_mcp");
    expect(classifyUserAgent("aitr/1.0")).toBe("aitr_cli");
    expect(classifyUserAgent("ClaudeBot/1.0")).toBe("claude_agent");
    expect(classifyUserAgent("GPTBot/1.2")).toBe("openai_agent");
    expect(classifyUserAgent("PerplexityBot/1.0")).toBe("perplexity_agent");
    expect(classifyUserAgent("curl/8.7.1")).toBe("cli_client");
    expect(classifyUserAgent("Mozilla/5.0 (Macintosh) AppleWebKit/537.36 Chrome/130.0 Safari/537.36")).toBe("browser");
    expect(classifyUserAgent(null)).toBe("unknown");
  });

  it("emits zero-PII Analytics Engine datapoint for non-static routes", async () => {
    const writeDataPoint = vi.fn();
    const res = await onRequest({
      request: new Request("https://ai-tracker-dxu.pages.dev/api/search.json?secret=do-not-log", {
        headers: { "user-agent": "ai-tracker-mcp/0.2.0" },
      }),
      env: { AGENT_METRICS: { writeDataPoint } },
      next: async () => new Response("{}", { status: 200 }),
    });
    expect(res.status).toBe(200);
    expect(writeDataPoint).toHaveBeenCalledTimes(1);
    const arg = writeDataPoint.mock.calls[0][0];
    expect(arg.blobs).toEqual(["search_index", "ai_tracker_mcp", "2xx", "GET"]);
    expect(JSON.stringify(arg)).not.toContain("secret");
  });

  it("skips metering for static assets and passes through cleanly when bindings absent", async () => {
    const writeDataPoint = vi.fn();
    await onRequest({
      request: new Request("https://ai-tracker-dxu.pages.dev/_astro/app.js"),
      env: { AGENT_METRICS: { writeDataPoint } },
      next: async () => new Response("", { status: 200 }),
    });
    expect(writeDataPoint).not.toHaveBeenCalled();

    const plain = await onRequest({
      request: new Request("https://ai-tracker-dxu.pages.dev/"),
      env: {},
      next: async () => new Response("ok", { status: 200 }),
    });
    expect(await plain.text()).toBe("ok");
  });
});
