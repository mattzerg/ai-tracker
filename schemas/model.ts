import { z } from "zod";
import { entityId, isoDate, url } from "./common.ts";
import { signalsSchema } from "./signals.ts";

export const modalitySchema = z.enum([
  "text",
  "vision",
  "audio",
  "video",
  "image-gen",
  "embedding",
  "code",
]);

export const licenseSchema = z.enum([
  "proprietary",
  "open-weights",
  "apache-2.0",
  "mit",
  "llama-community",
  "gemma",
  "other",
]);

export const modelPricingSchema = z.object({
  input_per_mtok: z.number().nonnegative().nullable(),
  output_per_mtok: z.number().nonnegative().nullable(),
  cached_input_per_mtok: z.number().nonnegative().nullable().optional(),
  as_of: isoDate,
});

export const modelPricingTierSchema = z.object({
  max_prompt_tokens_inclusive: z.number().int().positive().optional(),
  min_prompt_tokens_exclusive: z.number().int().nonnegative().optional(),
  input_per_mtok: z.number().nonnegative(),
  output_per_mtok: z.number().nonnegative(),
  cached_input_per_mtok: z.number().nonnegative().optional(),
}).refine(
  (tier) => (tier.max_prompt_tokens_inclusive != null) !== (tier.min_prompt_tokens_exclusive != null),
  "a pricing tier must define exactly one prompt-token boundary",
);

// Benchmarks accept arbitrary string keys with numeric values. Standard benchmarks
// (mmlu, humaneval, swe_bench, gpqa) are 0-1 fractions. Arena Elo is an int.
// Provider-bespoke benchmarks (cursorbench, xbow_visual_acuity, gdpval_aa, etc.)
// also welcome — providers often publish their own evals before academic ones.
// The renderer formats by heuristic (>1 = score, ≤1 = fraction).
export const modelPerformanceSchema = z.object({
  ttft_ms: z.number().nonnegative().nullable().optional(),
  throughput_tps: z.number().positive().nullable().optional(),
  measured_at: isoDate,
  provider_endpoint: z.string().min(1).optional(),
  source: url,
});

export const modelCapabilityFlagsSchema = z.object({
  structured_outputs: z.boolean().optional(),
  prompt_caching: z.boolean().optional(),
  tool_use: z.boolean().optional(),
  reasoning_effort: z.boolean().optional(),
  computer_use: z.boolean().optional(),
});

export const modelBenchmarksSchema = z.record(z.string(), z.number());

export const modelSchema = z.object({
  kind: z.literal("model"),
  id: entityId,
  name: z.string().min(1),
  provider: z.string().min(1),
  released: isoDate.nullable(),
  context_window: z.number().int().positive().nullable(),
  output_window: z.number().int().positive().nullable().optional(),
  modalities: z.array(modalitySchema).min(1),
  license: licenseSchema,
  pricing: modelPricingSchema.nullable(),
  // Piecewise prompt pricing. Keep the scalar pricing contract for other models;
  // tiered models must not be represented by a misleading cheapest flat price.
  pricing_tiers: z.array(modelPricingTierSchema).length(2).superRefine((tiers, ctx) => {
    if (tiers.length !== 2) return;
    const [lower, upper] = tiers;
    if (
      lower.max_prompt_tokens_inclusive == null ||
      upper.min_prompt_tokens_exclusive == null ||
      lower.max_prompt_tokens_inclusive !== upper.min_prompt_tokens_exclusive
    ) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "two-tier pricing must be ordered lower-inclusive then upper-exclusive at the same boundary",
      });
    }
  }).optional(),
  pricing_tiers_as_of: isoDate.optional(),
  benchmarks: modelBenchmarksSchema.optional(),
  performance: modelPerformanceSchema.optional(),
  capability_flags: modelCapabilityFlagsSchema.optional(),
  last_verified: isoDate.optional(),
  freshness_sla_days: z.number().int().positive().optional(),
  links: z.object({
    homepage: url.optional(),
    docs: url.optional(),
    card: url.optional(),
    paper: url.optional(),
  }),
  tags: z.array(z.string()).default([]),
  sources: z.array(url).min(1, "every entry needs at least one source"),
  status: z.enum(["preview", "ga", "deprecated", "retired"]).default("ga"),
  signals: signalsSchema.optional(),
  // Tokenizer inflation factor relative to the catalog baseline: the same content
  // tokenizes to ~N× more tokens on this model (e.g. Claude Fable 5's new tokenizer
  // is ~1.3× Opus-tier). aitr's ranker multiplies estimated cost by this. Omit for 1.0.
  token_multiplier: z.number().positive().optional(),
  // Policy domains whose requests this model's safety classifiers may decline
  // (HTTP 200 + stop_reason "refusal"), e.g. ["cyber", "bio"] on Claude Fable 5.
  // aitr's ranker penalizes these models when the task signal looks domain-adjacent.
  refusal_risk: z.array(z.string()).optional(),
}).superRefine((model, ctx) => {
  if (model.pricing_tiers?.length) {
    if (model.pricing !== null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pricing"],
        message: "tiered pricing must not also declare a flat scalar rate",
      });
    }
    if (!model.pricing_tiers_as_of) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ["pricing_tiers_as_of"],
        message: "tiered pricing requires a verification date",
      });
    }
  } else if (model.pricing_tiers_as_of) {
    ctx.addIssue({
      code: z.ZodIssueCode.custom,
      path: ["pricing_tiers_as_of"],
      message: "pricing tier date requires pricing tiers",
    });
  }
});

export type Model = z.infer<typeof modelSchema>;
