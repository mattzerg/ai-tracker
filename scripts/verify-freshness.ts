#!/usr/bin/env node
// Freshness & parity gate for AI Tracker.
// Checks GA model verification age vs SLA, latest event recency, and optional
// live OpenRouter parity (--online) to flag uncataloged flagship models.
//
// Usage: node --import tsx scripts/verify-freshness.ts [--online] [--max-stale-days=30] [--json]

import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadEvents, loadMcpServers, loadModels, loadRepos, loadSkills, loadTools } from "../src/lib/data.ts";

const ROOT = resolve(import.meta.dirname, "..");
const ONLINE = process.argv.includes("--online");
const AS_JSON = process.argv.includes("--json");
const maxStaleArg = process.argv.find((a) => a.startsWith("--max-stale-days="));
const DEFAULT_SLA_DAYS = maxStaleArg ? Number(maxStaleArg.split("=")[1]) : 45;

function ageDays(iso: string | null | undefined, nowMs: number): number | null {
  if (!iso) return null;
  const parsed = Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  if (Number.isNaN(parsed)) return null;
  return Math.max(0, Math.floor((nowMs - parsed) / 86_400_000));
}

async function checkOpenRouterParity(trackedIds: Set<string>): Promise<string[]> {
  if (!ONLINE) return [];
  try {
    const res = await fetch("https://openrouter.ai/api/v1/models", { signal: AbortSignal.timeout(12_000) });
    if (!res.ok) return [];
    const body = (await res.json()) as { data?: Array<{ id?: string; created?: number }> };
    const cutoff = Date.now() / 1000 - 30 * 86400;
    const prefixMap: Record<string, string> = {
      openai: "openai", anthropic: "anthropic", google: "google", "x-ai": "xai",
      deepseek: "deepseek", "meta-llama": "meta", mistralai: "mistral", qwen: "alibaba", cohere: "cohere",
    };
    const missing: string[] = [];
    for (const m of body.data ?? []) {
      if (!m.id || (m.created ?? 0) < cutoff) continue;
      const [pref, rest] = m.id.split("/");
      const prov = prefixMap[pref];
      if (!prov || !rest) continue;
      const slug = `${prov}__${rest.toLowerCase().replace(/[^a-z0-9._-]/g, "-")}`;
      if (!trackedIds.has(slug) && !trackedIds.has(slug.replace(/:free$/, ""))) {
        missing.push(m.id);
      }
    }
    return missing.sort().slice(0, 25);
  } catch {
    return [];
  }
}

async function main(): Promise<void> {
  const now = new Date();
  const nowMs = now.getTime();
  const models = loadModels();
  const tools = loadTools();
  const repos = loadRepos();
  const mcpServers = loadMcpServers();
  const skills = loadSkills();
  const events = loadEvents();

  const gaModels = models.filter((m) => m.status === "ga");
  const staleGaModels: Array<{ id: string; last_verified: string | null; age_days: number | null; sla: number }> = [];
  for (const m of gaModels) {
    const sla = m.freshness_sla_days ?? DEFAULT_SLA_DAYS;
    const refDate = m.last_verified ?? m.pricing?.as_of ?? m.pricing_tiers_as_of ?? m.released;
    const age = ageDays(refDate, nowMs);
    if (age === null || age > sla) {
      staleGaModels.push({ id: m.id, last_verified: refDate ?? null, age_days: age, sla });
    }
  }

  const latestEventDate = events[0]?.date ?? null;
  const latestEventAgeDays = ageDays(latestEventDate, nowMs);
  const newestModelRelease = models.map((m) => m.released).filter((x): x is string => Boolean(x)).sort().at(-1) ?? null;
  const uncatalogedRecent = await checkOpenRouterParity(new Set(models.map((m) => m.id)));

  const report = {
    generated_at: now.toISOString(),
    counts: {
      models: models.length,
      ga_models: gaModels.length,
      tools: tools.length,
      repos: repos.length,
      mcp_servers: mcpServers.length,
      skills: skills.length,
      events: events.length,
    },
    freshness: {
      latest_event_date: latestEventDate,
      latest_event_age_days: latestEventAgeDays,
      newest_model_release: newestModelRelease,
      stale_ga_model_count: staleGaModels.length,
      stale_ga_models_sample: staleGaModels.slice(0, 15),
      uncataloged_recent_openrouter_models: uncatalogedRecent,
    },
    status: staleGaModels.length === 0 && (latestEventAgeDays ?? 999) <= 14 ? "GREEN" : staleGaModels.length <= 15 ? "YELLOW" : "RED",
  };

  mkdirSync(join(ROOT, "tmp"), { recursive: true });
  writeFileSync(join(ROOT, "tmp", "freshness-report.json"), `${JSON.stringify(report, null, 2)}\n`);

  if (AS_JSON) {
    console.log(JSON.stringify(report, null, 2));
  } else {
    console.log(`verify:freshness [${report.status}] — ${models.length} models (${gaModels.length} GA), ${tools.length} tools, ${repos.length} repos, ${mcpServers.length} MCP, ${skills.length} skills`);
    console.log(`  latest event: ${latestEventDate ?? "none"} (${latestEventAgeDays ?? "?"}d ago) | newest release: ${newestModelRelease ?? "none"}`);
    console.log(`  stale GA models (>SLA): ${staleGaModels.length}/${gaModels.length}`);
    if (ONLINE) console.log(`  uncataloged recent OpenRouter models (30d): ${uncatalogedRecent.length}`);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
