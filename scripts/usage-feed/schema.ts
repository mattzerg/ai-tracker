// Schema and zero-dependency runtime validator for usage-log feed rows.
// Matches scripts/usage-feed/schema.json and runs natively under Node 24+ or tsx.

export type UsageOutcome = "pass" | "fail";

export interface UsageRow {
  timestamp: string;
  model: string;
  task_type: string;
  cost_usd: number;
  outcome: UsageOutcome;
  task_id?: string;
}

export interface ValidationSuccess {
  ok: true;
  data: UsageRow;
}

export interface ValidationFailure {
  ok: false;
  errors: string[];
}

export type ValidationResult = ValidationSuccess | ValidationFailure;

const ALLOWED_KEYS = new Set([
  "timestamp",
  "model",
  "task_type",
  "cost_usd",
  "outcome",
  "task_id",
]);

const ISO_DATE_TIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

export function validateUsageRow(input: unknown): ValidationResult {
  const errors: string[] = [];

  if (typeof input !== "object" || input === null || Array.isArray(input)) {
    return { ok: false, errors: ["row must be a JSON object"] };
  }

  const raw = input as Record<string, unknown>;

  for (const key of Object.keys(raw)) {
    if (!ALLOWED_KEYS.has(key)) {
      errors.push(`unknown field: ${key}`);
    }
  }

  if (typeof raw.timestamp !== "string" || !ISO_DATE_TIME_RE.test(raw.timestamp) || Number.isNaN(Date.parse(raw.timestamp))) {
    errors.push("timestamp must be a valid ISO-8601 date-time string with timezone (e.g. 2026-11-27T11:30:00Z)");
  }

  if (!isNonEmptyString(raw.model)) {
    errors.push("model must be a non-empty string");
  }

  if (!isNonEmptyString(raw.task_type)) {
    errors.push("task_type must be a non-empty string");
  }

  if (typeof raw.cost_usd !== "number" || !Number.isFinite(raw.cost_usd) || raw.cost_usd < 0) {
    errors.push("cost_usd must be a non-negative finite number");
  }

  if (raw.outcome !== "pass" && raw.outcome !== "fail") {
    errors.push('outcome must be "pass" or "fail"');
  }

  if (raw.task_id !== undefined && !isNonEmptyString(raw.task_id)) {
    errors.push("task_id, when provided, must be a non-empty string");
  }

  if (errors.length > 0) {
    return { ok: false, errors };
  }

  const data: UsageRow = {
    timestamp: (raw.timestamp as string).trim(),
    model: (raw.model as string).trim(),
    task_type: (raw.task_type as string).trim(),
    cost_usd: Number(raw.cost_usd),
    outcome: raw.outcome as UsageOutcome,
  };

  if (raw.task_id !== undefined) {
    data.task_id = (raw.task_id as string).trim();
  }

  return { ok: true, data };
}

export function parseUsageRow(input: unknown): UsageRow {
  const result = validateUsageRow(input);
  if (!result.ok) {
    throw new Error(`Invalid usage row: ${result.errors.join("; ")}`);
  }
  return result.data;
}
