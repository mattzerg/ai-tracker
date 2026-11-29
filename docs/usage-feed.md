# Usage-Log Feed

A lightweight, append-only JSONL feed and CLI for recording finished model work and summarizing pass/fail rates and USD cost by model and task type.

## Files

- `scripts/usage-feed/schema.json` — JSON Schema (Draft 2020-12) for a single usage-log row.
- `scripts/usage-feed/schema.ts` — TypeScript types and zero-dependency runtime validator matching `schema.json`.
- `scripts/usage-feed/feed.ts` — CLI and library (`append`, `read`, `summary`, `validate`).
- `scripts/usage-feed/feed.test.ts` — Node test suite covering validation, append/read filtering, and aggregation.
- `scripts/usage-feed/sample.jsonl` — Six sample rows used to verify the CLI end-to-end.

## Row Schema

Each non-empty line in the JSONL feed is one JSON object with `additionalProperties: false`:

| Field | Type | Required | Constraints |
|---|---|---|---|
| `timestamp` | `string` | yes | ISO-8601 UTC/offset date-time string (e.g. `2026-11-27T11:00:00Z`) |
| `model` | `string` | yes | Non-empty model identifier (e.g. `anthropic__claude-sonnet-4-6`, `openai__gpt-5.4`) |
| `task_type` | `string` | yes | Non-empty work category (e.g. `coding`, `extraction`, `review`) |
| `cost_usd` | `number` | yes | Finite number `>= 0` |
| `outcome` | `string` | yes | `"pass"` or `"fail"` |
| `task_id` | `string` | no | Optional non-empty identifier linking to a ticket, run, or task |

## Runtime Compatibility

`scripts/usage-feed/` uses the repository's native TypeScript + ESM style (`"type": "module"` in `package.json`) with **zero external runtime dependencies** (only Node built-ins `node:fs`, `node:path`, `node:url`, and `node:test`/`node:assert/strict` for tests). It runs directly on system Node 24+ (native TypeScript type-stripping) or via `pnpm exec tsx` without requiring `node_modules`:

```bash
node scripts/usage-feed/feed.ts --help
# or inside an installed worktree:
pnpm exec tsx scripts/usage-feed/feed.ts --help
```

Default feed file when `--file` is omitted: `tmp/usage-feed.jsonl`.

## CLI Reference

### Append a finished-work row

```bash
node scripts/usage-feed/feed.ts append \
  --file tmp/usage-feed.jsonl \
  --timestamp 2026-11-27T11:00:00Z \
  --model anthropic__claude-sonnet-4-6 \
  --task-type coding \
  --cost-usd 0.142 \
  --outcome pass \
  --task-id t_demo_101
```

If `--timestamp` is omitted, the current UTC timestamp (`new Date().toISOString()`) is used. `--task-id` is optional.

### Read and filter rows

```bash
node scripts/usage-feed/feed.ts read --file scripts/usage-feed/sample.jsonl
node scripts/usage-feed/feed.ts read --file scripts/usage-feed/sample.jsonl --model openai__gpt-5.4 --format json
node scripts/usage-feed/feed.ts read --file scripts/usage-feed/sample.jsonl --outcome fail --format jsonl
```

### Summarize by model and task type

```bash
node scripts/usage-feed/feed.ts summary --file scripts/usage-feed/sample.jsonl
node scripts/usage-feed/feed.ts summary --file scripts/usage-feed/sample.jsonl --format json
```

### Validate a JSONL file

```bash
node scripts/usage-feed/feed.ts validate --file scripts/usage-feed/sample.jsonl
```

## Verified Sample Run Output

Verified on 2026-11-27 with system Node `v24.15.0` (zero external dependencies):

### 1. Unit tests (`node --test scripts/usage-feed/feed.test.ts`)

```text
✔ validateUsageRow accepts valid rows with and without task_id (0.563334ms)
✔ validateUsageRow rejects bad outcome, negative cost, unknown field, and bad timestamp (0.1005ms)
✔ appendRow, readRows, and summarizeRows aggregate by model and task_type (7.986ms)
ℹ tests 3
ℹ suites 0
ℹ pass 3
ℹ fail 0
ℹ cancelled 0
ℹ skipped 0
ℹ todo 0
ℹ duration_ms 89.771792
```

### 2. Append rows to a fresh file

```text
{"timestamp":"2026-11-27T11:00:00Z","model":"anthropic__claude-sonnet-4-6","task_type":"coding","cost_usd":0.142,"outcome":"pass","task_id":"t_demo_101"}
{"timestamp":"2026-11-27T11:05:00Z","model":"openai__gpt-5.4","task_type":"extraction","cost_usd":0.021,"outcome":"fail"}
```

### 3. Validate and read `scripts/usage-feed/sample.jsonl`

```text
OK: 6 valid row(s) in .../scripts/usage-feed/sample.jsonl

timestamp             model                         task_type   cost_usd  outcome  task_id
--------------------  ----------------------------  ----------  --------  -------  ----------
2026-11-26T09:12:00Z  anthropic__claude-sonnet-4-6  coding      $0.1420   pass     t_demo_001
2026-11-26T10:05:30Z  anthropic__claude-sonnet-4-6  coding      $0.1850   fail     t_demo_002
2026-11-26T11:20:00Z  openai__gpt-5.4               coding      $0.0950   pass     t_demo_003
2026-11-26T12:45:00Z  openai__gpt-5.4               extraction  $0.0210   pass     t_demo_004
2026-11-26T14:10:00Z  google__gemini-2.5-flash      extraction  $0.0080   pass     -
2026-11-26T15:00:00Z  anthropic__claude-sonnet-4-6  review      $0.0640   pass     t_demo_006
```

### 4. Summary (`node scripts/usage-feed/feed.ts summary --file scripts/usage-feed/sample.jsonl`)

```text
Totals: 6 runs (5 pass, 1 fail, 83.3% pass rate) | total $0.5150 | avg $0.0858

By model:
model                         runs  pass  fail  pass_rate  total_usd  avg_usd
----------------------------  ----  ----  ----  ---------  ---------  -------
anthropic__claude-sonnet-4-6  3     2     1     66.7%      $0.3910    $0.1303
google__gemini-2.5-flash      1     1     0     100.0%     $0.0080    $0.0080
openai__gpt-5.4               2     2     0     100.0%     $0.1160    $0.0580

By task_type:
task_type   runs  pass  fail  pass_rate  total_usd  avg_usd
----------  ----  ----  ----  ---------  ---------  -------
coding      3     2     1     66.7%      $0.4220    $0.1407
extraction  2     2     0     100.0%     $0.0290    $0.0145
review      1     1     0     100.0%     $0.0640    $0.0640

By model x task_type:
model                         task_type   runs  pass  fail  pass_rate  total_usd  avg_usd
----------------------------  ----------  ----  ----  ----  ---------  ---------  -------
anthropic__claude-sonnet-4-6  coding      2     1     1     50.0%      $0.3270    $0.1635
anthropic__claude-sonnet-4-6  review      1     1     0     100.0%     $0.0640    $0.0640
google__gemini-2.5-flash      extraction  1     1     0     100.0%     $0.0080    $0.0080
openai__gpt-5.4               coding      1     1     0     100.0%     $0.0950    $0.0950
openai__gpt-5.4               extraction  1     1     0     100.0%     $0.0210    $0.0210
```
