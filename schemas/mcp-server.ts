import { z } from "zod";
import { entityId, isoDate, url } from "./common.ts";
import { radarRingSchema, securitySchema } from "./security.ts";
import { signalsSchema } from "./signals.ts";

export const mcpServerSchema = z.object({
  kind: z.literal("mcp-server"),
  id: entityId,
  registry_name: z.string().min(1),
  name: z.string().min(1),
  description: z.string().nullable().default(null),
  category: z.string().min(1).default("mcp"),
  transport: z.array(z.enum(["stdio", "sse", "streamable-http", "unknown"])).default(["unknown"]),
  repo_url: url.optional(),
  homepage: url.optional(),
  package_registry: z.string().optional(),
  use_count: z.number().int().nonnegative().nullable().default(null),
  requires_auth: z.boolean().nullable().default(null),
  license: z.string().nullable().default(null),
  updated_at: isoDate.nullable().default(null),
  tags: z.array(z.string()).default([]),
  sources: z.array(url).min(1),
  radar_ring: radarRingSchema.optional(),
  security: securitySchema.optional(),
  signals: signalsSchema.optional(),
});

export type McpServer = z.infer<typeof mcpServerSchema>;
