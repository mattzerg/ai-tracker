// Data-quality linter — semantic sanity beyond schema (verify:refs) and source
// reachability (verify:sources). Catches data that would make MEASUREMENTS
// misleading: implausible benchmark values, stale/absent pricing dates, GA
// models missing release dates, status/tag inconsistencies. Reports coverage
// (informational) and fails on hard errors.
//
// Usage: pnpm run verify:quality

import { readFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

const DATA = resolve(import.meta.dirname, "..", "data");
const TODAY = new Date();
let errors = 0;
let warns = 0;
const fail = (m: string) => { console.error(`✗ ${m}`); errors++; };
const warn = (m: string) => { console.warn(`⚠ ${m}`); warns++; };

function loadDir(dir: string): Array<{ file: string; data: any }> {
  try {
    return readdirSync(join(DATA, dir))
      .filter((f) => f.endsWith(".json"))
      .map((f) => ({ file: f, data: JSON.parse(readFileSync(join(DATA, dir, f), "utf8")) }));
  } catch {
    return [];
  }
}

// Benchmarks that are integer scores (not 0–1 fractions). Everything else must be ≤1.
const INTEGER_BENCHMARKS = new Set(["arena_elo", "gdpval_aa_v2_1", "aa_briefcase_v1_1"]);
const VALID_STATUS = new Set(["preview", "ga", "deprecated", "retired"]);

const models = loadDir("models");
let withBench = 0;
const seenIds = new Map<string, string>();

for (const { file, data: m } of models) {
  const id = m.id ?? file;

  // duplicate id detection
  if (seenIds.has(m.id)) fail(`duplicate model id ${m.id} (${file} + ${seenIds.get(m.id)})`);
  else seenIds.set(m.id, file);

  // status sanity
  if (m.status && !VALID_STATUS.has(m.status)) fail(`${id}: invalid status '${m.status}'`);
  if (/(?:^|-)preview(?:$|-)/i.test(id) && m.status === "ga") {
    warn(`${id}: '-preview' id marked status='ga' — verify whether status should be 'preview' or 'retired'`);
  }

  // window sanity
  if (typeof m.context_window === "number" && typeof m.output_window === "number" && m.output_window > m.context_window) {
    fail(`${id}: output_window (${m.output_window}) exceeds context_window (${m.context_window})`);
  }

  // GA models should have a release date (else timeline/recency is wrong)
  if (m.status === "ga" && !m.released) warn(`${id}: GA model missing 'released' date`);

  // pricing date sanity (drives the "as of" the picker/compare show)
  if (m.pricing && !m.pricing.as_of) fail(`${id}: pricing present but no 'as_of' date`);
  if (Array.isArray(m.pricing_tiers) && m.pricing_tiers.length && !m.pricing_tiers_as_of) {
    fail(`${id}: pricing_tiers present but no 'pricing_tiers_as_of' date`);
  }
  for (const [label, asOf] of [
    ["pricing.as_of", m.pricing?.as_of],
    ["pricing_tiers_as_of", m.pricing_tiers_as_of],
  ] as const) {
    if (!asOf) continue;
    const d = new Date(asOf);
    if (Number.isNaN(d.getTime())) fail(`${id}: unparseable ${label} '${asOf}'`);
    else {
      const ageDays = (TODAY.getTime() - d.getTime()) / 86400000;
      if (m.status !== "retired" && ageDays > 270) warn(`${id}: ${label} ${asOf} is ${Math.round(ageDays)}d old — verify`);
      if (ageDays < -2) fail(`${id}: ${label} ${asOf} is in the future`);
    }
  }
  // negative / impossible prices
  for (const k of ["input_per_mtok", "output_per_mtok", "cached_input_per_mtok"] as const) {
    const v = m.pricing?.[k];
    if (typeof v === "number" && v < 0) fail(`${id}: negative ${k} (${v})`);
  }
  if (m.pricing && m.pricing.input_per_mtok === 0 && m.pricing.output_per_mtok === 0) {
    warn(`${id}: pricing is 0/0 — use null unless genuinely free per token`);
  }
  if (
    typeof m.pricing?.cached_input_per_mtok === "number" &&
    typeof m.pricing?.input_per_mtok === "number" &&
    m.pricing.cached_input_per_mtok > m.pricing.input_per_mtok
  ) {
    fail(`${id}: cached_input_per_mtok (${m.pricing.cached_input_per_mtok}) exceeds input_per_mtok (${m.pricing.input_per_mtok})`);
  }
  if (Array.isArray(m.pricing_tiers)) {
    for (const [idx, tier] of m.pricing_tiers.entries()) {
      for (const k of ["input_per_mtok", "output_per_mtok", "cached_input_per_mtok"] as const) {
        const v = tier?.[k];
        if (typeof v === "number" && v < 0) fail(`${id}: negative pricing_tiers[${idx}].${k} (${v})`);
      }
    }
  }

  // benchmark plausibility — the values that feed quality scoring
  const bm = m.benchmarks ?? {};
  if (Object.keys(bm).length) withBench++;
  for (const [k, v] of Object.entries(bm)) {
    if (typeof v !== "number" || Number.isNaN(v)) { fail(`${id}: benchmark ${k} not a number (${v})`); continue; }
    if (v < 0) fail(`${id}: negative benchmark ${k} (${v})`);
    if (!INTEGER_BENCHMARKS.has(k) && v > 1) {
      fail(`${id}: benchmark ${k}=${v} > 1 but isn't a known integer benchmark — fraction expected (0–1)`);
    }
    if (INTEGER_BENCHMARKS.has(k) && v > 0 && v <= 1) {
      warn(`${id}: ${k}=${v} looks like a fraction but ${k} is an integer score`);
    }
  }
}

// Coverage report (informational — never fails; backfill needs real research)
const gaModels = models.filter((m) => m.data.status === "ga");
const gaWithBench = gaModels.filter((m) => Object.keys(m.data.benchmarks ?? {}).length).length;
const pct = gaModels.length ? Math.round((gaWithBench / gaModels.length) * 100) : 0;

console.log(`\nverify:quality — ${models.length} models scanned`);
console.log(`  benchmark coverage: ${gaWithBench}/${gaModels.length} GA models (${pct}%)`);
console.log(`  ${errors} error(s), ${warns} warning(s)`);

if (errors > 0) {
  console.error(`\n${errors} data-quality error(s) — measurements would be misleading. Fix before ship.`);
  process.exit(1);
}
console.log("✓ data-quality checks passed (warnings are advisory).");
