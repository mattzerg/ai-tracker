import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "vitest";
import { appendRow, formatSummaryText, readRows, summarizeRows } from "./feed.ts";
import { validateUsageRow } from "./schema.ts";

test("validateUsageRow accepts valid rows with and without task_id", () => {
  const withId = validateUsageRow({
    timestamp: "2026-11-27T11:30:00Z",
    model: "anthropic__claude-sonnet-4-6",
    task_type: "coding",
    cost_usd: 0.12,
    outcome: "pass",
    task_id: "t_123",
  });
  assert.equal(withId.ok, true);

  const withoutId = validateUsageRow({
    timestamp: "2026-11-27T11:31:00Z",
    model: "openai__gpt-5.4",
    task_type: "extraction",
    cost_usd: 0,
    outcome: "fail",
  });
  assert.equal(withoutId.ok, true);
});

test("validateUsageRow rejects bad outcome, negative cost, unknown field, and bad timestamp", () => {
  const bad = validateUsageRow({
    timestamp: "not-a-date",
    model: "",
    task_type: "coding",
    cost_usd: -0.5,
    outcome: "maybe",
    extra: 1,
  });
  assert.equal(bad.ok, false);
  if (!bad.ok) {
    assert.ok(bad.errors.length >= 5);
  }
});

test("appendRow, readRows, and summarizeRows aggregate by model and task_type", () => {
  const dir = mkdtempSync(join(tmpdir(), "usage-feed-test-"));
  const file = join(dir, "feed.jsonl");
  try {
    appendRow(file, {
      timestamp: "2026-11-27T09:00:00Z",
      model: "anthropic__claude-sonnet-4-6",
      task_type: "coding",
      cost_usd: 0.10,
      outcome: "pass",
      task_id: "t_1",
    });
    appendRow(file, {
      timestamp: "2026-11-27T09:05:00Z",
      model: "anthropic__claude-sonnet-4-6",
      task_type: "coding",
      cost_usd: 0.20,
      outcome: "fail",
      task_id: "t_2",
    });
    appendRow(file, {
      timestamp: "2026-11-27T09:10:00Z",
      model: "openai__gpt-5.4",
      task_type: "review",
      cost_usd: 0.05,
      outcome: "pass",
    });

    const all = readRows(file);
    assert.equal(all.length, 3);
    const onlyFail = readRows(file, { outcome: "fail" });
    assert.equal(onlyFail.length, 1);
    assert.equal(onlyFail[0].task_id, "t_2");

    const summary = summarizeRows(all);
    assert.equal(summary.total_rows, 3);
    assert.equal(summary.pass, 2);
    assert.equal(summary.fail, 1);
    assert.equal(summary.total_cost_usd, 0.35);
    assert.equal(summary.by_model.length, 2);
    assert.equal(summary.by_task_type.length, 2);
    assert.equal(summary.by_model_and_task_type.length, 2);

    const text = formatSummaryText(summary);
    assert.match(text, /By model:/);
    assert.match(text, /By task_type:/);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
