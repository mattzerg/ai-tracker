import { z } from "zod";
import { entityId, isoDate, slug, url } from "./common.ts";
import { radarRingSchema, securitySchema } from "./security.ts";
import { signalsSchema } from "./signals.ts";

export const toolCategorySchema = z.enum([
  "ide",
  "agent-framework",
  "chat",
  "image-gen",
  "video-gen",
  "audio-gen",
  "voice",
  "search",
  "rag",
  "vector-db",
  "eval",
  "monitoring",
  "scraping",
  "browser-automation",
  "research",
  "writing",
  "code-review",
  "data-analysis",
  "spreadsheet",
  "presentation",
  "design",
  "marketing",
  "sales",
  "support",
  "ops",
  "mcp",
  "skill",
  "other",
]);

export const toolPricingTierSchema = z.object({
  name: z.string().min(1),
  monthly_usd: z.number().nonnegative().nullable(),
  annual_usd: z.number().nonnegative().nullable().optional(),
  per_seat: z.boolean().default(false),
  notes: z.string().optional(),
});

export const toolSchema = z.object({
  kind: z.literal("tool"),
  id: slug,
  name: z.string().min(1),
  vendor: z.string().min(1),
  category: toolCategorySchema,
  released: isoDate.nullable(),
  built_on_models: z.array(entityId).default([]),
  built_on_models_history: z
    .array(
      z.object({
        date: isoDate,
        models: z.array(entityId),
        source: url,
      }),
    )
    .optional(),
  repo_id: entityId.optional(),
  oss: z.boolean(),
  oss_repo: url.optional(),
  last_verified: isoDate.optional(),
  pricing_tiers: z.array(toolPricingTierSchema).default([]),
  free_tier: z.boolean().nullable(),
  pricing_notes: z.string().optional(),
  license: z
    .object({
      name: z.string().min(1),
      notes: z.string().optional(),
      source: url.optional(),
    })
    .optional(),
  modalities: z
    .array(z.enum(["text", "vision", "audio", "video", "image", "code"]))
    .default(["text"]),
  links: z.object({
    homepage: url,
    docs: url.optional(),
    pricing: url.optional(),
    changelog: url.optional(),
  }),
  tags: z.array(z.string()).default([]),
  sources: z.array(url).min(1),
  status: z.enum(["beta", "ga", "deprecated", "shut-down"]).nullable().default("ga"),
  status_notes: z.string().optional(),
  radar_ring: radarRingSchema.optional(),
  security: securitySchema.optional(),
  signals: signalsSchema.optional(),
});

export type Tool = z.infer<typeof toolSchema>;
