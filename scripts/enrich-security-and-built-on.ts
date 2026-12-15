#!/usr/bin/env node
// Deterministic catalog enrichment for Wave 1A (Track 2):
//   1. Normalizes model benchmark aliases (hle_no_tools, terminal_bench, osworld, etc.)
//      and fills last_verified + capability_flags from verified record metadata.
//   2. Cross-links overlapping Tool <-> Repo pairs reciprocally via repo_id / tool_id.
//   3. Seeds first-class data/mcp-servers/*.json and data/skills/*.json records from
//      tracked MCP and skill repositories with verified security + radar_ring metadata.
//   4. Enriches repos/tools with baseline security metadata (license_spdx, last_commit_days,
//      radar_ring) and optional live OpenSSF Scorecard scores when --online is passed.
//
// Usage: node --import tsx scripts/enrich-security-and-built-on.ts [--online] [--dry-run]

import { closeSync, existsSync, fsyncSync, mkdirSync, openSync, readdirSync, readFileSync, renameSync, unlinkSync, writeSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import {
  mcpServerSchema,
  modelSchema,
  normalizeBenchmarkMap,
  repoSchema,
  skillSchema,
  toolSchema,
  type McpServer,
  type Model,
  type RadarRing,
  type Repo,
  type SecurityMetadata,
  type Skill,
  type Tool,
} from "../schemas/index.ts";

const ROOT = resolve(import.meta.dirname, "..");
const DATA = join(ROOT, "data");
const TODAY = new Date().toISOString().slice(0, 10);
const DRY_RUN = process.argv.includes("--dry-run");
const ONLINE = process.argv.includes("--online");

function writeJsonAtomic(path: string, body: unknown): void {
  if (DRY_RUN) return;
  mkdirSync(dirname(path), { recursive: true });
  const tmp = join(dirname(path), `.${process.pid}.${Date.now()}.${Math.random().toString(36).slice(2)}.tmp`);
  let fd: number | null = null;
  try {
    fd = openSync(tmp, "wx", 0o644);
    writeSync(fd, `${JSON.stringify(body, null, 2)}\n`, 0, "utf8");
    fsyncSync(fd);
    closeSync(fd);
    fd = null;
    renameSync(tmp, path);
  } catch (err) {
    if (fd !== null) {
      try { closeSync(fd); } catch { /* ignore */ }
    }
    try { unlinkSync(tmp); } catch { /* ignore */ }
    throw err;
  }
}

function readJsonDir<T>(sub: string): Array<{ file: string; path: string; data: T }> {
  const dir = join(DATA, sub);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((f) => f.endsWith(".json"))
    .sort()
    .map((file) => {
      const path = join(dir, file);
      return { file, path, data: JSON.parse(readFileSync(path, "utf8")) as T };
    });
}

function daysSince(isoDate: string | null | undefined): number | null {
  if (!isoDate) return null;
  const t = Date.parse(`${isoDate.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(t)) return null;
  return Math.max(0, Math.floor((Date.parse(`${TODAY}T00:00:00Z`) - t) / 86_400_000));
}

function deriveRadarRing(opts: { archived?: boolean; stars?: number | null; lastCommitDays?: number | null; hasLicense?: boolean }): RadarRing {
  if (opts.archived) return "hold";
  if (opts.lastCommitDays != null && opts.lastCommitDays > 365) return "hold";
  if ((opts.stars ?? 0) >= 15_000 && opts.hasLicense && (opts.lastCommitDays == null || opts.lastCommitDays <= 90)) {
    return "adopt";
  }
  if ((opts.stars ?? 0) >= 2_500 && (opts.lastCommitDays == null || opts.lastCommitDays <= 180)) {
    return "trial";
  }
  return "assess";
}

function repoToolSlugs(fullName: string): string[] {
  const [owner, name] = fullName.toLowerCase().split("/");
  return [`${owner}-${name}`.replace(/_/g, "-"), name.replace(/_/g, "-")];
}

async function fetchOpenSsfScore(fullName: string): Promise<number | null> {
  if (!ONLINE) return null;
  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 5000);
    const res = await fetch(`https://api.securityscorecards.dev/projects/github.com/${fullName}`, { signal: ctrl.signal })
      .finally(() => clearTimeout(timer));
    if (!res.ok) return null;
    const body = (await res.json()) as { score?: unknown };
    return typeof body.score === "number" && body.score >= 0 && body.score <= 10 ? Math.round(body.score * 10) / 10 : null;
  } catch {
    return null;
  }
}

async function main(): Promise<void> {
  const modelEntries = readJsonDir<Model>("models");
  const toolEntries = readJsonDir<Tool>("tools");
  const repoEntries = readJsonDir<Repo>("repos");

  let modelsUpdated = 0;
  let toolsUpdated = 0;
  let reposUpdated = 0;
  let linksCreated = 0;
  let mcpSeeded = 0;
  let skillsSeeded = 0;

  // 1. Normalize model benchmark aliases + fill last_verified & capability_flags
  for (const entry of modelEntries) {
    const before = JSON.stringify(entry.data);
    const next: Model = { ...entry.data };
    if (next.benchmarks && Object.keys(next.benchmarks).length > 0) {
      next.benchmarks = normalizeBenchmarkMap(next.benchmarks);
    }
    if (!next.last_verified) {
      next.last_verified = next.pricing?.as_of ?? next.pricing_tiers_as_of ?? next.released ?? TODAY;
    }
    const existingFlags = next.capability_flags ?? {};
    const derivedFlags = {
      ...existingFlags,
      prompt_caching:
        existingFlags.prompt_caching ??
        (next.pricing?.cached_input_per_mtok != null ||
          Boolean(next.pricing_tiers?.some((t) => t.cached_input_per_mtok != null)) ||
          undefined),
      reasoning_effort:
        existingFlags.reasoning_effort ??
        (next.tags.some((t) => ["reasoning", "extended-thinking"].includes(t)) ? true : undefined),
      tool_use:
        existingFlags.tool_use ??
        (next.tags.some((t) => ["frontier", "coding", "code", "agentic"].includes(t)) ? true : undefined),
    };
    const cleanedFlags = Object.fromEntries(Object.entries(derivedFlags).filter(([, v]) => v !== undefined));
    if (Object.keys(cleanedFlags).length > 0) {
      next.capability_flags = cleanedFlags;
    }
    const validated = modelSchema.parse(next);
    if (JSON.stringify(validated) !== before) {
      writeJsonAtomic(entry.path, validated);
      modelsUpdated++;
    }
  }

  // 2. Reciprocal Tool <-> Repo cross-links + baseline security & radar_ring
  const toolById = new Map(toolEntries.map((e) => [e.data.id, e]));
  for (const rEntry of repoEntries) {
    const r = rEntry.data;
    const beforeRepo = JSON.stringify(r);
    const nextRepo: Repo = { ...r };

    // Cross-link by slug or oss_repo match
    let matchedTool = r.tool_id ? toolById.get(r.tool_id) : undefined;
    if (!matchedTool) {
      for (const slug of repoToolSlugs(r.full_name)) {
        const hit = toolById.get(slug);
        if (hit) {
          matchedTool = hit;
          break;
        }
      }
    }
    if (!matchedTool) {
      const targetUrl = r.repo_url.toLowerCase().replace(/\/+$/, "");
      matchedTool = toolEntries.find((t) => t.data.oss_repo?.toLowerCase().replace(/\/+$/, "") === targetUrl);
    }

    if (matchedTool) {
      if (nextRepo.tool_id !== matchedTool.data.id) {
        nextRepo.tool_id = matchedTool.data.id;
        linksCreated++;
      }
      if (matchedTool.data.repo_id !== nextRepo.id) {
        matchedTool.data = toolSchema.parse({
          ...matchedTool.data,
          repo_id: nextRepo.id,
          last_verified: matchedTool.data.last_verified ?? TODAY,
        });
        writeJsonAtomic(matchedTool.path, matchedTool.data);
        toolsUpdated++;
      }
    }

    const commitDays = daysSince(r.pushed_at);
    const ring = nextRepo.radar_ring ?? deriveRadarRing({
      archived: r.archived,
      stars: r.stars,
      lastCommitDays: commitDays,
      hasLicense: Boolean(r.license),
    });
    const baseSec: SecurityMetadata = {
      ...(nextRepo.security ?? {}),
      license_spdx: nextRepo.security?.license_spdx ?? r.license ?? null,
      last_commit_days: commitDays,
      agent_scan_verdict: nextRepo.security?.agent_scan_verdict ?? "unscanned",
      permission_footprint: nextRepo.security?.permission_footprint ?? [],
    };
    nextRepo.radar_ring = ring;
    nextRepo.security = baseSec;
    nextRepo.last_verified = nextRepo.last_verified ?? r.pushed_at ?? TODAY;

    const validatedRepo = repoSchema.parse(nextRepo);
    if (JSON.stringify(validatedRepo) !== beforeRepo) {
      writeJsonAtomic(rEntry.path, validatedRepo);
      reposUpdated++;
    }
  }

  // Fill baseline radar_ring + last_verified on remaining tools
  for (const tEntry of toolEntries) {
    const before = JSON.stringify(tEntry.data);
    const nextTool: Tool = {
      ...tEntry.data,
      last_verified: tEntry.data.last_verified ?? tEntry.data.released ?? TODAY,
      radar_ring: tEntry.data.radar_ring ?? (tEntry.data.status === "shut-down" || tEntry.data.status === "deprecated" ? "hold" : tEntry.data.built_on_models.length > 0 ? "trial" : "assess"),
    };
    const validated = toolSchema.parse(nextTool);
    if (JSON.stringify(validated) !== before) {
      writeJsonAtomic(tEntry.path, validated);
      toolsUpdated++;
    }
  }

  // 3. Seed first-class data/mcp-servers/*.json from tracked category === "mcp" repos
  const mcpDir = join(DATA, "mcp-servers");
  mkdirSync(mcpDir, { recursive: true });
  for (const rEntry of repoEntries) {
    const r = rEntry.data;
    if (r.category !== "mcp") continue;
    const mcpId = `mcp__${r.id.replace(/^github__/, "")}`;
    const mcpPath = join(mcpDir, `${mcpId}.json`);
    if (existsSync(mcpPath)) continue;
    const commitDays = daysSince(r.pushed_at);
    const openssf = await fetchOpenSsfScore(r.full_name);
    const transport: McpServer["transport"] = r.tags.includes("sse")
      ? ["sse"]
      : r.tags.includes("http") || r.tags.includes("streamable-http")
        ? ["streamable-http"]
        : ["stdio"];
    const record = mcpServerSchema.parse({
      kind: "mcp-server",
      id: mcpId,
      registry_name: r.full_name,
      name: r.name,
      description: r.description,
      category: "mcp",
      transport,
      repo_url: r.repo_url,
      ...(r.homepage ? { homepage: r.homepage } : {}),
      package_registry: r.package_urls.some((u) => u.includes("npmjs.com"))
        ? "npm"
        : r.package_urls.some((u) => u.includes("pypi.org"))
          ? "pypi"
          : undefined,
      use_count: r.stars,
      requires_auth: null,
      license: r.license,
      updated_at: r.pushed_at ?? TODAY,
      tags: Array.from(new Set(["mcp", ...r.tags, ...r.topics.slice(0, 6)])),
      sources: r.sources,
      radar_ring: deriveRadarRing({ archived: r.archived, stars: r.stars, lastCommitDays: commitDays, hasLicense: Boolean(r.license) }),
      security: {
        ...(openssf != null ? { openssf_scorecard: openssf } : {}),
        license_spdx: r.license ?? null,
        last_commit_days: commitDays,
        agent_scan_verdict: "unscanned",
        permission_footprint: [],
      },
    });
    writeJsonAtomic(mcpPath, record);
    mcpSeeded++;
  }

  // 4. Seed first-class data/skills/*.json from tracked category === "skill" repos
  const skillsDir = join(DATA, "skills");
  mkdirSync(skillsDir, { recursive: true });
  for (const rEntry of repoEntries) {
    const r = rEntry.data;
    if (r.category !== "skill") continue;
    const skillId = `skill__${r.id.replace(/^github__/, "")}`;
    const skillPath = join(skillsDir, `${skillId}.json`);
    if (existsSync(skillPath)) continue;
    const commitDays = daysSince(r.pushed_at);
    const compatible: Skill["compatible_agents"] = [];
    const blob = `${r.full_name} ${r.description ?? ""} ${r.topics.join(" ")} ${r.tags.join(" ")}`.toLowerCase();
    if (blob.includes("claude")) compatible.push("claude-code");
    if (blob.includes("codex")) compatible.push("codex");
    if (blob.includes("cursor")) compatible.push("cursor");
    if (blob.includes("antigravity")) compatible.push("antigravity");
    if (compatible.length === 0) compatible.push("generic");
    const record = skillSchema.parse({
      kind: "skill",
      id: skillId,
      name: r.name,
      description: r.description,
      category: "agent-skill",
      source_repo: r.repo_url,
      installs: r.stars,
      compatible_agents: compatible,
      license: r.license,
      updated_at: r.pushed_at ?? TODAY,
      tags: Array.from(new Set(["skill", ...r.tags, ...r.topics.slice(0, 6)])),
      sources: r.sources,
      radar_ring: deriveRadarRing({ archived: r.archived, stars: r.stars, lastCommitDays: commitDays, hasLicense: Boolean(r.license) }),
      security: {
        license_spdx: r.license ?? null,
        last_commit_days: commitDays,
        agent_scan_verdict: "unscanned",
        permission_footprint: [],
      },
    });
    writeJsonAtomic(skillPath, record);
    skillsSeeded++;
  }

  console.log(
    `enrich complete${DRY_RUN ? " (dry-run)" : ""}: models=${modelsUpdated}, tools=${toolsUpdated}, repos=${reposUpdated}, cross_links=${linksCreated}, mcp_servers_seeded=${mcpSeeded}, skills_seeded=${skillsSeeded}`,
  );
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
