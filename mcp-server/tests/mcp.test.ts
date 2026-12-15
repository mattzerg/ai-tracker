// Tests for ai-tracker MCP server v0.2.0.
// Runs deterministic offline fixture tests (both direct handler + spawned stdio JSON-RPC)
// on every `pnpm test`, plus optional live-site tests behind RUN_MCP_TESTS=1.

import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { clearCaches, handleToolCall, TOOLS } from "../src/index.js";

function parseTextResult(resp: { content: Array<{ text: string }> }): any {
  return JSON.parse(resp.content[0].text);
}

function buildOfflineFixture(): string {
  const dir = mkdtempSync(join(tmpdir(), "ai-tracker-mcp-test-"));
  for (const sub of ["api", "models", "tools", "repos", "mcp", "skills"]) {
    mkdirSync(join(dir, sub), { recursive: true });
  }
  writeFileSync(
    join(dir, "api", "search.json"),
    JSON.stringify({
      generated_at: "2026-12-15T00:00:00Z",
      schema_version: 2,
      models: [
        {
          kind: "model",
          id: "anthropic__claude-opus-5-5",
          name: "Claude Opus 5.5",
          provider: "anthropic",
          context: 1000000,
          tags: ["frontier", "coding", "reasoning"],
          license: "proprietary",
          input_price: 4,
          output_price: 20,
          released: "2026-09-22",
          last_verified: "2026-12-15",
          performance: { ttft_ms: 420, throughput_tps: 85 },
        },
        {
          kind: "model",
          id: "google__gemini-4-neon",
          name: "Gemini 4 Neon",
          provider: "google",
          context: 1048576,
          tags: ["frontier", "fast", "cheap", "coding"],
          license: "proprietary",
          input_price: 0.5,
          output_price: 2,
          released: "2026-11-18",
          last_verified: "2026-12-15",
          performance: { ttft_ms: 210, throughput_tps: 160 },
        },
      ],
      tools: [
        {
          kind: "tool",
          id: "claude-code",
          name: "Claude Code",
          vendor: "Anthropic",
          category: "agent-framework",
          oss: true,
          free_tier: true,
          tags: ["cli", "coding"],
          built_on: ["anthropic__claude-opus-5-5"],
        },
      ],
      repos: [
        {
          kind: "repo",
          id: "github__anthropics_claude-code",
          name: "claude-code",
          full_name: "anthropics/claude-code",
          owner: "anthropics",
          category: "agent-framework",
          language: "TypeScript",
          license: "MIT",
          stars: 42000,
          archived: false,
          tags: ["cli"],
          pushed_at: "2026-12-14",
        },
      ],
      mcp_servers: [
        {
          kind: "mcp-server",
          id: "mcp__context7",
          name: "Context7 MCP",
          registry_name: "io.github.upstash/context7",
          category: "docs",
          transport: ["stdio", "streamable-http"],
          license: "MIT",
          radar_ring: "adopt",
          tags: ["docs", "mcp"],
        },
      ],
      skills: [
        {
          kind: "skill",
          id: "skill__obsidian-markdown",
          name: "Obsidian Markdown",
          category: "productivity",
          compatible_agents: ["claude-code", "codex", "antigravity"],
          license: "MIT",
          radar_ring: "adopt",
          tags: ["obsidian", "markdown"],
        },
      ],
      events: [
        {
          slug: "2026-12-15-gemini-4-neon-benchmark",
          date: "2026-12-15",
          type: "benchmark_update",
          entity: "google__gemini-4-neon",
          entity_name: "Gemini 4 Neon",
          summary: "LMArena update",
        },
        {
          slug: "2026-11-18-gemini-4-neon-released",
          date: "2026-11-18",
          type: "released",
          entity: "google__gemini-4-neon",
          entity_name: "Gemini 4 Neon",
          summary: "Gemini 4 Neon released",
        },
      ],
    }),
  );

  writeFileSync(
    join(dir, "models", "anthropic__claude-opus-5-5.json"),
    JSON.stringify({
      kind: "model",
      id: "anthropic__claude-opus-5-5",
      name: "Claude Opus 5.5",
      provider: "anthropic",
      released: "2026-09-22",
      context_window: 1000000,
      pricing: { input_per_mtok: 4, output_per_mtok: 20, cached_input_per_mtok: 0.2 },
      benchmarks: { swe_bench_verified: 0.78, livebench: 84.2 },
      performance: { ttft_ms: 420, throughput_tps: 85 },
      capability_flags: { tool_calling: true, reasoning: true },
      events: [{ date: "2026-09-22", entity: "anthropic__claude-opus-5-5", type: "released", summary: "Released", source: "https://anthropic.com" }],
    }),
  );
  writeFileSync(
    join(dir, "models", "google__gemini-4-neon.json"),
    JSON.stringify({
      kind: "model",
      id: "google__gemini-4-neon",
      name: "Gemini 4 Neon",
      provider: "google",
      released: "2026-11-18",
      context_window: 1048576,
      pricing: { input_per_mtok: 0.5, output_per_mtok: 2 },
      benchmarks: { swe_bench_verified: 0.75 },
      performance: { ttft_ms: 210, throughput_tps: 160 },
      capability_flags: { tool_calling: true, reasoning: true },
      events: [{ date: "2026-11-18", entity: "google__gemini-4-neon", type: "released", summary: "Released", source: "https://ai.google.dev" }],
    }),
  );
  writeFileSync(
    join(dir, "mcp", "mcp__context7.json"),
    JSON.stringify({
      kind: "mcp-server",
      id: "mcp__context7",
      name: "Context7 MCP",
      license: "MIT",
      radar_ring: "adopt",
      last_verified: "2026-12-14",
      security: {
        openssf_scorecard: 7.4,
        agent_scan_verdict: "pass",
        permissions: ["network:https"],
      },
      events: [],
    }),
  );
  writeFileSync(
    join(dir, "skills", "skill__obsidian-markdown.json"),
    JSON.stringify({
      kind: "skill",
      id: "skill__obsidian-markdown",
      name: "Obsidian Markdown",
      license: "MIT",
      radar_ring: "adopt",
      last_verified: "2026-12-14",
      security: { agent_scan_verdict: "pass", permissions: ["fs:read"] },
      events: [],
    }),
  );
  return dir;
}

describe("ai-tracker MCP server v0.2 (offline fixture)", () => {
  let fixtureDir: string;
  let baseUrl: string;
  let telemetryPath: string;

  beforeAll(() => {
    fixtureDir = buildOfflineFixture();
    baseUrl = pathToFileURL(fixtureDir).toString();
    telemetryPath = join(fixtureDir, "telemetry.jsonl");
    process.env.AI_TRACKER_MCP_TELEMETRY_LOG = telemetryPath;
    clearCaches();
  });

  afterAll(() => {
    delete process.env.AI_TRACKER_MCP_TELEMETRY_LOG;
    clearCaches();
    rmSync(fixtureDir, { recursive: true, force: true });
  });

  it("exposes all 12 tools in TOOLS metadata", () => {
    const names = TOOLS.map((t) => t.name);
    expect(names).toEqual(
      expect.arrayContaining([
        "search_models",
        "search_tools",
        "search_repos",
        "search_mcp_servers",
        "search_skills",
        "recommend_model",
        "compare_models",
        "get_entity",
        "get_timeline",
        "get_changes",
        "get_security_profile",
        "recent_events",
      ]),
    );
    expect(names).toHaveLength(12);
  });

  it("search_models, search_tools, search_repos filter accurately", async () => {
    const m = parseTextResult(await handleToolCall("search_models", { max_input_price: 1 }, baseUrl));
    expect(m.count).toBe(1);
    expect(m.models[0].id).toBe("google__gemini-4-neon");

    const t = parseTextResult(await handleToolCall("search_tools", { oss_only: true }, baseUrl));
    expect(t.count).toBe(1);
    expect(t.tools[0].id).toBe("claude-code");

    const r = parseTextResult(await handleToolCall("search_repos", { min_stars: 10000, active_only: true }, baseUrl));
    expect(r.count).toBe(1);
    expect(r.repos[0].id).toBe("github__anthropics_claude-code");
  });

  it("search_mcp_servers and search_skills query first-class collections", async () => {
    const mcp = parseTextResult(await handleToolCall("search_mcp_servers", { transport: "stdio", radar_ring: "adopt" }, baseUrl));
    expect(mcp.count).toBe(1);
    expect(mcp.mcp_servers[0].id).toBe("mcp__context7");

    const sk = parseTextResult(await handleToolCall("search_skills", { compatible_agent: "antigravity" }, baseUrl));
    expect(sk.count).toBe(1);
    expect(sk.skills[0].id).toBe("skill__obsidian-markdown");
  });

  it("recommend_model ranks models for task_kind with constraints", async () => {
    const rec = parseTextResult(await handleToolCall("recommend_model", { task_kind: "summarize", max_input_price: 1 }, baseUrl));
    expect(rec.task_kind).toBe("summarize");
    expect(rec.recommendations).toHaveLength(1);
    expect(rec.recommendations[0].id).toBe("google__gemini-4-neon");
    expect(rec.recommendations[0].score).toBeGreaterThan(0);
  });

  it("compare_models compares multiple entities side-by-side and flags missing ids", async () => {
    const cmp = parseTextResult(
      await handleToolCall("compare_models", { ids: ["anthropic__claude-opus-5-5", "google__gemini-4-neon", "missing__model"] }, baseUrl),
    );
    expect(cmp.count).toBe(2);
    expect(cmp.comparison).toHaveLength(3);
    expect(cmp.comparison[0].benchmarks.swe_bench_verified).toBe(0.78);
    expect(cmp.comparison[2]).toEqual({ id: "missing__model", found: false });
  });

  it("get_entity, get_timeline, get_security_profile work across models/mcp/skills", async () => {
    const ent = parseTextResult(await handleToolCall("get_entity", { id: "anthropic__claude-opus-5-5" }, baseUrl));
    expect(ent.entity.name).toBe("Claude Opus 5.5");

    const tl = parseTextResult(await handleToolCall("get_timeline", { id: "anthropic__claude-opus-5-5" }, baseUrl));
    expect(tl.count).toBe(1);

    const sec = parseTextResult(await handleToolCall("get_security_profile", { id: "mcp__context7" }, baseUrl));
    expect(sec.radar_ring).toBe("adopt");
    expect(sec.security.openssf_scorecard).toBe(7.4);
    expect(sec.security.agent_scan_verdict).toBe("pass");

    const missing = parseTextResult(await handleToolCall("get_security_profile", { id: "nope" }, baseUrl));
    expect(missing.error).toMatch(/not found/);
  });

  it("get_changes groups events by type and recent_events filters by type/since", async () => {
    const ch = parseTextResult(await handleToolCall("get_changes", { since: "2026-11-01" }, baseUrl));
    expect(ch.total).toBe(2);
    expect(ch.by_type).toEqual({ benchmark_update: 1, released: 1 });

    const ev = parseTextResult(await handleToolCall("recent_events", { types: ["released"] }, baseUrl));
    expect(ev.count).toBe(1);
    expect(ev.events[0].type).toBe("released");
  });

  it("writes best-effort JSONL telemetry when AI_TRACKER_MCP_TELEMETRY_LOG is set", async () => {
    const lines = readFileSync(telemetryPath, "utf8").trim().split("\n").map((l) => JSON.parse(l));
    expect(lines.length).toBeGreaterThanOrEqual(5);
    expect(lines.every((l: { ok: boolean; tool: string }) => l.ok === true && typeof l.tool === "string")).toBe(true);
  });

  it("runs end-to-end over stdio JSON-RPC against file:// fixture", async () => {
    const dist = resolve(import.meta.dirname, "..", "dist", "index.js");
    const proc: ChildProcessWithoutNullStreams = spawn("node", [dist], {
      stdio: ["pipe", "pipe", "pipe"],
      env: { ...process.env, AI_TRACKER_BASE: baseUrl },
    });
    const pending = new Map<number, (resp: any) => void>();
    let nextId = 1;
    let buf = "";
    proc.stdout.on("data", (chunk) => {
      buf += String(chunk);
      const lines = buf.split("\n");
      buf = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const msg = JSON.parse(line);
          if (msg.id != null && pending.has(msg.id)) {
            pending.get(msg.id)!(msg);
            pending.delete(msg.id);
          }
        } catch {
          // ignore non-json lines
        }
      }
    });
    const send = (method: string, params?: unknown) =>
      new Promise<any>((res, rej) => {
        const id = nextId++;
        pending.set(id, res);
        proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
        setTimeout(() => {
          if (pending.has(id)) {
            pending.delete(id);
            rej(new Error(`timeout: ${method}`));
          }
        }, 8000);
      });
    try {
      const listResp = await send("tools/list");
      expect(listResp.result.tools).toHaveLength(12);
      const callResp = await send("tools/call", { name: "get_security_profile", arguments: { id: "skill__obsidian-markdown" } });
      const parsed = JSON.parse(callResp.result.content[0].text);
      expect(parsed.radar_ring).toBe("adopt");
    } finally {
      proc.kill();
    }
  });
});

const SHOULD_RUN_LIVE = process.env.RUN_MCP_TESTS === "1";
const describeLive = SHOULD_RUN_LIVE ? describe : describe.skip;

describeLive("ai-tracker MCP server (live site)", () => {
  it("fetches live search index and returns models", async () => {
    clearCaches();
    const res = parseTextResult(await handleToolCall("search_models", { provider: "anthropic", limit: 5 }));
    expect(res.count).toBeGreaterThan(0);
  });
});
