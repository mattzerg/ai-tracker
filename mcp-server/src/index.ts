#!/usr/bin/env node
import { appendFileSync, existsSync, mkdirSync, readFileSync, realpathSync } from "node:fs";
import { dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { Server } from "@modelcontextprotocol/sdk/server/index.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import {
  CallToolRequestSchema,
  ListToolsRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";

export const MCP_VERSION = "0.2.0";
const DEFAULT_BASE = (process.env.AI_TRACKER_BASE ?? "https://ai-tracker-dxu.pages.dev").replace(/\/$/, "");
const CACHE_TTL_MS = 5 * 60 * 1000;
const UA = { "user-agent": `ai-tracker-mcp/${MCP_VERSION}` };

export interface LeanModel {
  kind: "model";
  id: string;
  name: string;
  provider: string;
  context: number | null;
  tags: string[];
  license: string;
  input_price: number | null;
  output_price: number | null;
  released?: string | null;
  last_verified?: string | null;
  performance?: { ttft_ms?: number | null; throughput_tps?: number | null } | null;
}
export interface LeanTool {
  kind: "tool";
  id: string;
  name: string;
  vendor: string;
  category: string;
  oss: boolean;
  free_tier: boolean;
  tags: string[];
  built_on: string[];
}
export interface LeanRepo {
  kind: "repo";
  id: string;
  name: string;
  full_name: string;
  owner: string;
  category: string;
  language: string | null;
  license: string | null;
  stars: number | null;
  archived: boolean;
  tags: string[];
  pushed_at?: string | null;
}
export interface LeanMcpServer {
  kind: "mcp-server";
  id: string;
  name: string;
  registry_name: string;
  category: string;
  transport: string[];
  license: string | null;
  radar_ring?: string | null;
  tags: string[];
}
export interface LeanSkill {
  kind: "skill";
  id: string;
  name: string;
  category: string;
  compatible_agents: string[];
  license: string | null;
  radar_ring?: string | null;
  tags: string[];
}
export interface LeanEvent {
  slug: string;
  date: string;
  type: string;
  entity: string;
  entity_name: string | null;
  summary: string;
}
export interface SearchIndex {
  generated_at: string;
  schema_version: number;
  models: LeanModel[];
  tools: LeanTool[];
  repos: LeanRepo[];
  mcp_servers?: LeanMcpServer[];
  skills?: LeanSkill[];
  events: LeanEvent[];
}
export interface EntityTwin {
  kind: "model" | "tool" | "repo" | "mcp-server" | "skill";
  id: string;
  name: string;
  [k: string]: unknown;
  events?: Array<{ date: string; entity: string; type: string; summary: string; source: string }>;
}

let indexCache: { base: string; fetched: number; data: SearchIndex } | null = null;
const entityCache = new Map<string, { fetched: number; data: EntityTwin }>();

export function clearCaches(): void {
  indexCache = null;
  entityCache.clear();
}

async function fetchJson(base: string, relPath: string): Promise<unknown> {
  if (base.startsWith("file://")) {
    const filePath = fileURLToPath(`${base}${relPath}`);
    if (!existsSync(filePath)) return null;
    return JSON.parse(readFileSync(filePath, "utf8")) as unknown;
  }
  const res = await fetch(`${base}${relPath}`, { headers: UA });
  if (!res.ok) return null;
  return res.json();
}

export async function getIndex(base = DEFAULT_BASE): Promise<SearchIndex> {
  if (indexCache && indexCache.base === base && Date.now() - indexCache.fetched < CACHE_TTL_MS) {
    return indexCache.data;
  }
  const data = (await fetchJson(base, "/api/search.json")) as SearchIndex | null;
  if (!data) throw new Error(`failed to fetch search index from ${base}/api/search.json`);
  indexCache = { base, fetched: Date.now(), data };
  return data;
}

export async function getEntity(id: string, base = DEFAULT_BASE): Promise<EntityTwin | null> {
  const key = `${base}|${id}`;
  const cached = entityCache.get(key);
  if (cached && Date.now() - cached.fetched < CACHE_TTL_MS) return cached.data;
  const idx = await getIndex(base);
  let path: string | null = null;
  if (idx.models.some((m) => m.id === id)) path = `/models/${id}.json`;
  else if (idx.tools.some((t) => t.id === id)) path = `/tools/${id}.json`;
  else if ((idx.repos ?? []).some((r) => r.id === id)) path = `/repos/${id}.json`;
  else if ((idx.mcp_servers ?? []).some((s) => s.id === id)) path = `/mcp/${id}.json`;
  else if ((idx.skills ?? []).some((s) => s.id === id)) path = `/skills/${id}.json`;
  if (!path) return null;
  const data = (await fetchJson(base, path)) as EntityTwin | null;
  if (!data) return null;
  entityCache.set(key, { fetched: Date.now(), data });
  return data;
}

function logTelemetry(toolName: string, ok: boolean, ms: number): void {
  const logPath = process.env.AI_TRACKER_MCP_TELEMETRY_LOG;
  if (!logPath) return;
  try {
    mkdirSync(dirname(logPath), { recursive: true });
    appendFileSync(logPath, `${JSON.stringify({ ts: new Date().toISOString(), tool: toolName, ok, ms })}\n`);
  } catch {
    // Telemetry is strictly best-effort and never blocks tool execution.
  }
}

function textResult(payload: unknown) {
  return { content: [{ type: "text" as const, text: JSON.stringify(payload, null, 2) }] };
}

function matchQuery(haystack: string, q: string): boolean {
  return haystack.toLowerCase().includes(q.toLowerCase());
}

const TASK_PREFERRED_TAGS: Record<string, string[]> = {
  "code-review": ["frontier", "coding", "code", "agentic-coding", "reasoning"],
  "prose-review": ["frontier", "balanced", "writing", "reasoning"],
  "draft-prose": ["frontier", "balanced", "writing"],
  research: ["frontier", "reasoning", "extended-thinking", "long-context"],
  summarize: ["fast", "small", "cheap", "balanced"],
  classify: ["fast", "small", "cheap", "nano"],
  "structured-extract": ["fast", "small", "cheap", "balanced"],
  brainstorm: ["frontier", "reasoning", "extended-thinking"],
};

export const TOOLS = [
  {
    name: "search_models",
    description: "Search AI models by free-text query (matches name/provider/tags) and optional filters.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        provider: { type: "string" },
        min_context: { type: "number" },
        max_input_price: { type: "number" },
        max_output_price: { type: "number" },
        limit: { type: "number", default: 20 },
      },
    },
  },
  {
    name: "search_tools",
    description: "Search AI tools by free-text query and optional category/OSS/free-tier filters.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        category: { type: "string" },
        oss_only: { type: "boolean" },
        free_tier_only: { type: "boolean" },
        limit: { type: "number", default: 20 },
      },
    },
  },
  {
    name: "search_repos",
    description: "Search tracked AI GitHub repos by free-text query and optional filters.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        category: { type: "string" },
        language: { type: "string" },
        min_stars: { type: "number" },
        active_only: { type: "boolean" },
        limit: { type: "number", default: 20 },
      },
    },
  },
  {
    name: "search_mcp_servers",
    description: "Search tracked MCP servers by query, transport, or radar ring (adopt/trial/assess/hold).",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        transport: { type: "string" },
        radar_ring: { type: "string" },
        limit: { type: "number", default: 20 },
      },
    },
  },
  {
    name: "search_skills",
    description: "Search tracked agent skills by query, compatible agent (claude-code/codex/antigravity/cursor), or radar ring.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        compatible_agent: { type: "string" },
        radar_ring: { type: "string" },
        limit: { type: "number", default: 20 },
      },
    },
  },
  {
    name: "recommend_model",
    description: "Recommend top AI models for a task_kind with optional provider, context, and price constraints.",
    inputSchema: {
      type: "object",
      properties: {
        task_kind: { type: "string", description: "code-review, prose-review, draft-prose, research, summarize, classify, structured-extract, brainstorm" },
        provider: { type: "string" },
        min_context: { type: "number" },
        max_input_price: { type: "number" },
        limit: { type: "number", default: 3 },
      },
      required: ["task_kind"],
    },
  },
  {
    name: "compare_models",
    description: "Compare 2 to 6 models side-by-side on pricing, context window, benchmarks, speed, and capabilities.",
    inputSchema: {
      type: "object",
      properties: {
        ids: { type: "array", items: { type: "string" }, minItems: 2, maxItems: 6 },
      },
      required: ["ids"],
    },
  },
  {
    name: "get_entity",
    description: "Fetch a single entity by id (model, tool, repo, mcp-server, or skill). Returns full record + events.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "get_timeline",
    description: "Get the chronological event timeline for one entity.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "get_changes",
    description: "Get windowed market changes grouped by event type since a given ISO date (default: last 30 days).",
    inputSchema: {
      type: "object",
      properties: {
        since: { type: "string", description: "ISO date YYYY-MM-DD" },
        limit: { type: "number", default: 50 },
      },
    },
  },
  {
    name: "get_security_profile",
    description: "Return radar_ring, security metadata (OpenSSF scorecard, agent_scan_verdict, permissions), and license for an entity.",
    inputSchema: {
      type: "object",
      properties: { id: { type: "string" } },
      required: ["id"],
    },
  },
  {
    name: "recent_events",
    description: "List events across all entities, newest first. Optional type filter and date range.",
    inputSchema: {
      type: "object",
      properties: {
        types: { type: "array", items: { type: "string" } },
        since: { type: "string" },
        limit: { type: "number", default: 50 },
      },
    },
  },
];

export async function handleToolCall(
  name: string,
  args: Record<string, unknown>,
  base = DEFAULT_BASE,
): Promise<{ content: Array<{ type: "text"; text: string }> }> {
  const t0 = Date.now();
  try {
    let result: unknown;
    switch (name) {
      case "search_models": {
        const idx = await getIndex(base);
        const q = (args.query as string | undefined) ?? "";
        const provider = args.provider as string | undefined;
        const minCtx = args.min_context as number | undefined;
        const maxIn = args.max_input_price as number | undefined;
        const maxOut = args.max_output_price as number | undefined;
        const limit = (args.limit as number | undefined) ?? 20;
        const out = idx.models
          .filter((m) => !provider || m.provider === provider)
          .filter((m) => !minCtx || (m.context ?? 0) >= minCtx)
          .filter((m) => maxIn == null || (m.input_price ?? Infinity) <= maxIn)
          .filter((m) => maxOut == null || (m.output_price ?? Infinity) <= maxOut)
          .filter((m) => !q || matchQuery(`${m.name} ${m.provider} ${(m.tags ?? []).join(" ")}`, q))
          .slice(0, limit);
        result = { count: out.length, models: out };
        break;
      }
      case "search_tools": {
        const idx = await getIndex(base);
        const q = (args.query as string | undefined) ?? "";
        const category = args.category as string | undefined;
        const ossOnly = args.oss_only as boolean | undefined;
        const freeOnly = args.free_tier_only as boolean | undefined;
        const limit = (args.limit as number | undefined) ?? 20;
        const out = idx.tools
          .filter((t) => !category || t.category === category)
          .filter((t) => !ossOnly || t.oss)
          .filter((t) => !freeOnly || t.free_tier)
          .filter((t) => !q || matchQuery(`${t.name} ${t.vendor} ${(t.tags ?? []).join(" ")}`, q))
          .slice(0, limit);
        result = { count: out.length, tools: out };
        break;
      }
      case "search_repos": {
        const idx = await getIndex(base);
        const q = (args.query as string | undefined) ?? "";
        const category = args.category as string | undefined;
        const language = args.language as string | undefined;
        const minStars = args.min_stars as number | undefined;
        const activeOnly = args.active_only as boolean | undefined;
        const limit = (args.limit as number | undefined) ?? 20;
        const out = (idx.repos ?? [])
          .filter((r) => !category || r.category === category)
          .filter((r) => !language || r.language === language)
          .filter((r) => minStars == null || (r.stars ?? -1) >= minStars)
          .filter((r) => !activeOnly || !r.archived)
          .filter((r) => !q || matchQuery(`${r.full_name} ${r.owner} ${r.category} ${r.language ?? ""} ${(r.tags ?? []).join(" ")}`, q))
          .slice(0, limit);
        result = { count: out.length, repos: out };
        break;
      }
      case "search_mcp_servers": {
        const idx = await getIndex(base);
        const q = (args.query as string | undefined) ?? "";
        const transport = args.transport as string | undefined;
        const ring = args.radar_ring as string | undefined;
        const limit = (args.limit as number | undefined) ?? 20;
        const out = (idx.mcp_servers ?? [])
          .filter((s) => !transport || (s.transport ?? []).includes(transport))
          .filter((s) => !ring || s.radar_ring === ring)
          .filter((s) => !q || matchQuery(`${s.name} ${s.registry_name} ${s.category} ${(s.tags ?? []).join(" ")}`, q))
          .slice(0, limit);
        result = { count: out.length, mcp_servers: out };
        break;
      }
      case "search_skills": {
        const idx = await getIndex(base);
        const q = (args.query as string | undefined) ?? "";
        const agent = args.compatible_agent as string | undefined;
        const ring = args.radar_ring as string | undefined;
        const limit = (args.limit as number | undefined) ?? 20;
        const out = (idx.skills ?? [])
          .filter((s) => !agent || (s.compatible_agents ?? []).includes(agent))
          .filter((s) => !ring || s.radar_ring === ring)
          .filter((s) => !q || matchQuery(`${s.name} ${s.category} ${(s.tags ?? []).join(" ")}`, q))
          .slice(0, limit);
        result = { count: out.length, skills: out };
        break;
      }
      case "recommend_model": {
        const idx = await getIndex(base);
        const taskKind = String(args.task_kind ?? "code-review").toLowerCase();
        const preferred = new Set(TASK_PREFERRED_TAGS[taskKind] ?? ["frontier", "balanced"]);
        const provider = args.provider as string | undefined;
        const minCtx = (args.min_context as number | undefined) ?? 0;
        const maxIn = args.max_input_price as number | undefined;
        const limit = Math.min(10, Math.max(1, (args.limit as number | undefined) ?? 3));
        const ranked = idx.models
          .filter((m) => !provider || m.provider === provider)
          .filter((m) => (m.context ?? 0) >= minCtx)
          .filter((m) => maxIn == null || (m.input_price ?? Infinity) <= maxIn)
          .map((m) => {
            const tags = new Set((m.tags ?? []).map((t) => t.toLowerCase()));
            let hits = 0;
            for (const t of preferred) if (tags.has(t)) hits++;
            const tagScore = preferred.size ? hits / preferred.size : 0;
            const recencyBonus = m.released && m.released >= "2026-09-01" ? 0.2 : m.released && m.released >= "2026-01-01" ? 0.1 : 0;
            const costPenalty = m.input_price != null ? Math.min(0.25, m.input_price / 40) : 0.1;
            const score = Math.round((tagScore * 0.7 + recencyBonus + (0.25 - costPenalty)) * 1000) / 1000;
            return { ...m, score };
          })
          .sort((a, b) => b.score - a.score || (b.released ?? "").localeCompare(a.released ?? ""))
          .slice(0, limit);
        result = { task_kind: taskKind, recommendations: ranked };
        break;
      }
      case "compare_models": {
        const ids = Array.isArray(args.ids) ? (args.ids as string[]).slice(0, 6) : [];
        const fetched = await Promise.all(ids.map((id) => getEntity(id, base)));
        const comparison = ids.map((id, i) => {
          const ent = fetched[i];
          if (!ent) return { id, found: false };
          return {
            id: ent.id,
            found: true,
            name: ent.name,
            provider: ent.provider,
            released: ent.released ?? null,
            context_window: ent.context_window ?? null,
            pricing: ent.pricing ?? null,
            pricing_tiers: ent.pricing_tiers ?? null,
            benchmarks: ent.benchmarks ?? {},
            performance: ent.performance ?? null,
            capability_flags: ent.capability_flags ?? null,
          };
        });
        result = { count: comparison.filter((c) => c.found).length, comparison };
        break;
      }
      case "get_entity": {
        const id = String(args.id ?? "");
        const entity = await getEntity(id, base);
        result = entity ? { entity } : { error: `not found: ${id}` };
        break;
      }
      case "get_timeline": {
        const id = String(args.id ?? "");
        const entity = await getEntity(id, base);
        result = entity ? { id, count: (entity.events ?? []).length, events: entity.events ?? [] } : { error: `not found: ${id}` };
        break;
      }
      case "get_changes": {
        const idx = await getIndex(base);
        const defaultSince = new Date(Date.now() - 30 * 86_400_000).toISOString().slice(0, 10);
        const since = (args.since as string | undefined) ?? defaultSince;
        const limit = (args.limit as number | undefined) ?? 50;
        const filtered = idx.events.filter((e) => e.date >= since).slice(0, limit);
        const byType: Record<string, number> = {};
        for (const e of filtered) byType[e.type] = (byType[e.type] ?? 0) + 1;
        result = { since, total: filtered.length, by_type: byType, events: filtered };
        break;
      }
      case "get_security_profile": {
        const id = String(args.id ?? "");
        const entity = await getEntity(id, base);
        if (!entity) {
          result = { error: `not found: ${id}` };
        } else {
          result = {
            id: entity.id,
            kind: entity.kind,
            name: entity.name,
            radar_ring: entity.radar_ring ?? null,
            license: entity.license ?? null,
            security: entity.security ?? null,
            last_verified: entity.last_verified ?? entity.updated_at ?? null,
          };
        }
        break;
      }
      case "recent_events": {
        const idx = await getIndex(base);
        const types = args.types as string[] | undefined;
        const since = args.since as string | undefined;
        const limit = (args.limit as number | undefined) ?? 50;
        const out = idx.events
          .filter((e) => !types || types.includes(e.type))
          .filter((e) => !since || e.date >= since)
          .slice(0, limit);
        result = { count: out.length, events: out };
        break;
      }
      default:
        result = { error: `unknown tool: ${name}` };
    }
    logTelemetry(name, true, Date.now() - t0);
    return textResult(result);
  } catch (err) {
    logTelemetry(name, false, Date.now() - t0);
    throw err;
  }
}

async function main() {
  const server = new Server({ name: "ai-tracker", version: MCP_VERSION }, { capabilities: { tools: {} } });
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: TOOLS }));
  server.setRequestHandler(CallToolRequestSchema, async (req) =>
    handleToolCall(req.params.name, (req.params.arguments ?? {}) as Record<string, unknown>, DEFAULT_BASE),
  );
  const transport = new StdioServerTransport();
  await server.connect(transport);
  console.error(`ai-tracker-mcp v${MCP_VERSION} connected (${TOOLS.length} tools). base=${DEFAULT_BASE}`);
}

const isEntrypoint = (() => {
  if (!process.argv[1]) return false;
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1]);
  } catch {
    return fileURLToPath(import.meta.url) === process.argv[1];
  }
})();
if (isEntrypoint) {
  main().catch((err) => {
    console.error(err);
    process.exit(1);
  });
}
