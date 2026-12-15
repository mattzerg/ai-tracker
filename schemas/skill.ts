import { z } from "zod";
import { entityId, isoDate, url } from "./common.ts";
import { radarRingSchema, securitySchema } from "./security.ts";
import { signalsSchema } from "./signals.ts";

export const skillSchema = z.object({
  kind: z.literal("skill"),
  id: entityId,
  name: z.string().min(1),
  description: z.string().nullable().default(null),
  category: z.string().min(1).default("other"),
  source_repo: url.optional(),
  install_cmd: z.string().optional(),
  pinned_sha: z.string().regex(/^[0-9a-f]{7,40}$/i).optional(),
  installs: z.number().int().nonnegative().nullable().default(null),
  compatible_agents: z.array(z.enum(["claude-code", "codex", "antigravity", "cursor", "generic"])).default(["generic"]),
  license: z.string().nullable().default(null),
  updated_at: isoDate.nullable().default(null),
  tags: z.array(z.string()).default([]),
  sources: z.array(url).min(1),
  radar_ring: radarRingSchema.optional(),
  security: securitySchema.optional(),
  signals: signalsSchema.optional(),
});

export type Skill = z.infer<typeof skillSchema>;
