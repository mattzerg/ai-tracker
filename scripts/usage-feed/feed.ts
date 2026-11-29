#!/usr/bin/env node
// Usage-log feed CLI and library for AI tracker finished-work records.
//
// Zero external runtime dependencies: runs directly with system Node 24+
// (`node scripts/usage-feed/feed.ts ...`) or `pnpm exec tsx scripts/usage-feed/feed.ts ...`.
//
// Subcommands:
//   append   Validate and append one finished-work row to a JSONL file.
//   read     Read and validate rows (with optional --model, --task-type, --outcome filters).
//   summary  Aggregate counts, pass rate, and USD cost by model, task_type, and (model, task_type).
//   validate Validate every non-empty line in a JSONL file and report errors.

import { appendFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parseUsageRow, validateUsageRow, type UsageOutcome, type UsageRow } from "./schema.ts";

export interface SummaryBucket {
  key: string;
  runs: number;
  pass: number;
  fail: number;
  pass_rate: number;
  total_cost_usd: number;
  avg_cost_usd: number;
}

export interface ModelTaskBucket extends SummaryBucket {
  model: string;
  task_type: string;
}

export interface UsageSummary {
  total_rows: number;
  pass: number;
  fail: number;
  pass_rate: number;
  total_cost_usd: number;
  avg_cost_usd: number;
  by_model: SummaryBucket[];
  by_task_type: SummaryBucket[];
  by_model_and_task_type: ModelTaskBucket[];
}

export interface ReadFilter {
  model?: string;
  task_type?: string;
  outcome?: UsageOutcome;
}

const DEFAULT_FEED_PATH = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "..",
  "..",
  "tmp",
  "usage-feed.jsonl",
);

function roundUsd(n: number): number {
  return Math.round(n * 1_000_000) / 1_000_000;
}

function roundRate(pass: number, total: number): number {
  if (total === 0) return 0;
  return Math.round((pass / total) * 10_000) / 10_000;
}

export function appendRow(filePath: string, rowInput: unknown): UsageRow {
  const row = parseUsageRow(rowInput);
  mkdirSync(dirname(resolve(filePath)), { recursive: true });
  appendFileSync(filePath, `${JSON.stringify(row)}\n`, "utf8");
  return row;
}

export function readRows(filePath: string, filter: ReadFilter = {}): UsageRow[] {
  if (!existsSync(filePath)) {
    return [];
  }
  const raw = readFileSync(filePath, "utf8");
  const lines = raw.split(/\r?\n/);
  const rows: UsageRow[] = [];
  const errors: string[] = [];

  for (let i = 0; i < lines.length; i++) {
    const trimmed = lines[i].trim();
    if (!trimmed) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(trimmed);
    } catch (err) {
      errors.push(`line ${i + 1}: invalid JSON (${(err as Error).message})`);
      continue;
    }
    const res = validateUsageRow(parsed);
    if (!res.ok) {
      errors.push(`line ${i + 1}: ${res.errors.join("; ")}`);
      continue;
    }
    const row = res.data;
    if (filter.model && row.model !== filter.model) continue;
    if (filter.task_type && row.task_type !== filter.task_type) continue;
    if (filter.outcome && row.outcome !== filter.outcome) continue;
    rows.push(row);
  }

  if (errors.length > 0) {
    throw new Error(`Feed validation failed in ${filePath}:\n  ${errors.join("\n  ")}`);
  }
  return rows;
}

function buildBuckets(rows: UsageRow[], keyFn: (r: UsageRow) => string): SummaryBucket[] {
  const map = new Map<string, { runs: number; pass: number; fail: number; cost: number }>();
  for (const r of rows) {
    const key = keyFn(r);
    const cur = map.get(key) ?? { runs: 0, pass: 0, fail: 0, cost: 0 };
    cur.runs++;
    if (r.outcome === "pass") cur.pass++;
    else cur.fail++;
    cur.cost += r.cost_usd;
    map.set(key, cur);
  }
  return Array.from(map.entries())
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([key, v]) => ({
      key,
      runs: v.runs,
      pass: v.pass,
      fail: v.fail,
      pass_rate: roundRate(v.pass, v.runs),
      total_cost_usd: roundUsd(v.cost),
      avg_cost_usd: roundUsd(v.cost / v.runs),
    }));
}

export function summarizeRows(rows: UsageRow[]): UsageSummary {
  let pass = 0;
  let fail = 0;
  let totalCost = 0;
  for (const r of rows) {
    if (r.outcome === "pass") pass++;
    else fail++;
    totalCost += r.cost_usd;
  }

  const byModel = buildBuckets(rows, (r) => r.model);
  const byTaskType = buildBuckets(rows, (r) => r.task_type);
  const byPair = buildBuckets(rows, (r) => `${r.model}\u0000${r.task_type}`).map((b) => {
    const [model, task_type] = b.key.split("\u0000");
    return {
      ...b,
      key: `${model} | ${task_type}`,
      model,
      task_type,
    };
  });

  return {
    total_rows: rows.length,
    pass,
    fail,
    pass_rate: roundRate(pass, rows.length),
    total_cost_usd: roundUsd(totalCost),
    avg_cost_usd: rows.length ? roundUsd(totalCost / rows.length) : 0,
    by_model: byModel,
    by_task_type: byTaskType,
    by_model_and_task_type: byPair,
  };
}

function formatTable(headers: string[], rows: string[][]): string {
  const widths = headers.map((h, i) =>
    Math.max(h.length, ...rows.map((r) => (r[i] ?? "").length)),
  );
  const fmtRow = (cols: string[]) =>
    cols.map((c, i) => c.padEnd(widths[i])).join("  ");
  const sep = widths.map((w) => "-".repeat(w)).join("  ");
  return [fmtRow(headers), sep, ...rows.map(fmtRow)].join("\n");
}

function pct(rate: number): string {
  return `${(rate * 100).toFixed(1)}%`;
}

function usd(amount: number): string {
  return `$${amount.toFixed(4)}`;
}

export function formatSummaryText(summary: UsageSummary): string {
  const lines: string[] = [];
  lines.push(
    `Totals: ${summary.total_rows} runs (${summary.pass} pass, ${summary.fail} fail, ${pct(summary.pass_rate)} pass rate) | total ${usd(summary.total_cost_usd)} | avg ${usd(summary.avg_cost_usd)}`,
  );

  lines.push("");
  lines.push("By model:");
  lines.push(
    formatTable(
      ["model", "runs", "pass", "fail", "pass_rate", "total_usd", "avg_usd"],
      summary.by_model.map((b) => [
        b.key,
        String(b.runs),
        String(b.pass),
        String(b.fail),
        pct(b.pass_rate),
        usd(b.total_cost_usd),
        usd(b.avg_cost_usd),
      ]),
    ),
  );

  lines.push("");
  lines.push("By task_type:");
  lines.push(
    formatTable(
      ["task_type", "runs", "pass", "fail", "pass_rate", "total_usd", "avg_usd"],
      summary.by_task_type.map((b) => [
        b.key,
        String(b.runs),
        String(b.pass),
        String(b.fail),
        pct(b.pass_rate),
        usd(b.total_cost_usd),
        usd(b.avg_cost_usd),
      ]),
    ),
  );

  lines.push("");
  lines.push("By model x task_type:");
  lines.push(
    formatTable(
      ["model", "task_type", "runs", "pass", "fail", "pass_rate", "total_usd", "avg_usd"],
      summary.by_model_and_task_type.map((b) => [
        b.model,
        b.task_type,
        String(b.runs),
        String(b.pass),
        String(b.fail),
        pct(b.pass_rate),
        usd(b.total_cost_usd),
        usd(b.avg_cost_usd),
      ]),
    ),
  );

  return lines.join("\n");
}

function getFlag(argv: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  const inline = argv.find((a) => a.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const idx = argv.indexOf(`--${name}`);
  return idx >= 0 ? argv[idx + 1] : undefined;
}

function printUsage(): void {
  console.log(`Usage:
  node scripts/usage-feed/feed.ts append --model <id> --task-type <type> --cost-usd <num> --outcome <pass|fail> [--timestamp <iso>] [--task-id <id>] [--file <path>]
  node scripts/usage-feed/feed.ts read [--file <path>] [--model <id>] [--task-type <type>] [--outcome <pass|fail>] [--format json|jsonl|table]
  node scripts/usage-feed/feed.ts summary [--file <path>] [--format table|json]
  node scripts/usage-feed/feed.ts validate [--file <path>]

Default file: ${DEFAULT_FEED_PATH}`);
}

function main(): void {
  const argv = process.argv.slice(2);
  const cmd = argv[0];
  if (!cmd || cmd === "--help" || cmd === "-h") {
    printUsage();
    process.exit(0);
  }

  const filePath = resolve(getFlag(argv, "file") ?? DEFAULT_FEED_PATH);

  if (cmd === "append") {
    const timestamp = getFlag(argv, "timestamp") ?? new Date().toISOString();
    const model = getFlag(argv, "model");
    const taskType = getFlag(argv, "task-type");
    const costRaw = getFlag(argv, "cost-usd");
    const outcome = getFlag(argv, "outcome");
    const taskId = getFlag(argv, "task-id");

    const costUsd = costRaw !== undefined ? Number(costRaw) : Number.NaN;
    const payload: Record<string, unknown> = {
      timestamp,
      model,
      task_type: taskType,
      cost_usd: costUsd,
      outcome,
    };
    if (taskId !== undefined) payload.task_id = taskId;

    const written = appendRow(filePath, payload);
    console.log(JSON.stringify(written));
    return;
  }

  if (cmd === "read") {
    const model = getFlag(argv, "model");
    const taskType = getFlag(argv, "task-type");
    const outcomeRaw = getFlag(argv, "outcome");
    if (outcomeRaw && outcomeRaw !== "pass" && outcomeRaw !== "fail") {
      throw new Error('--outcome filter must be "pass" or "fail"');
    }
    const format = getFlag(argv, "format") ?? "table";
    const rows = readRows(filePath, {
      model,
      task_type: taskType,
      outcome: outcomeRaw as UsageOutcome | undefined,
    });
    if (format === "json") {
      console.log(JSON.stringify(rows, null, 2));
    } else if (format === "jsonl") {
      for (const r of rows) console.log(JSON.stringify(r));
    } else if (format === "table") {
      console.log(
        formatTable(
          ["timestamp", "model", "task_type", "cost_usd", "outcome", "task_id"],
          rows.map((r) => [
            r.timestamp,
            r.model,
            r.task_type,
            usd(r.cost_usd),
            r.outcome,
            r.task_id ?? "-",
          ]),
        ),
      );
    } else {
      throw new Error(`Unsupported --format: ${format}`);
    }
    return;
  }

  if (cmd === "summary") {
    const format = getFlag(argv, "format") ?? "table";
    const rows = readRows(filePath);
    const summary = summarizeRows(rows);
    if (format === "json") {
      console.log(JSON.stringify(summary, null, 2));
    } else if (format === "table") {
      console.log(formatSummaryText(summary));
    } else {
      throw new Error(`Unsupported --format: ${format}`);
    }
    return;
  }

  if (cmd === "validate") {
    const rows = readRows(filePath);
    console.log(`OK: ${rows.length} valid row(s) in ${filePath}`);
    return;
  }

  throw new Error(`Unknown command: ${cmd}`);
}

const isEntrypoint =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  try {
    main();
  } catch (err) {
    console.error(`usage-feed error: ${(err as Error).message}`);
    process.exit(1);
  }
}
