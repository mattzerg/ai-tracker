import { z } from "zod";
import { isoDate, url } from "./common.ts";

export const radarRingSchema = z.enum(["adopt", "trial", "assess", "hold"]);

export const securitySchema = z.object({
  openssf_scorecard: z.number().min(0).max(10).nullable().optional(),
  license_spdx: z.string().min(1).nullable().optional(),
  last_commit_days: z.number().int().nonnegative().nullable().optional(),
  agent_scan_verdict: z.enum(["pass", "warn", "fail", "unscanned"]).default("unscanned"),
  runs_code_on_install: z.boolean().nullable().optional(),
  permission_footprint: z.array(z.string()).default([]),
  scanned_at: isoDate.nullable().optional(),
  scanner: z.string().optional(),
  notes: z.string().optional(),
  evidence_url: url.optional(),
});

export type RadarRing = z.infer<typeof radarRingSchema>;
export type SecurityMetadata = z.infer<typeof securitySchema>;
