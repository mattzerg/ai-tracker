import { z } from "zod";
import { slug, url } from "./common.ts";

export const candidateEntityTypeSchema = z.enum(["tool", "repo", "model", "pattern"]);

// Migration-only vocabulary for schema-v1 queues. In v2, catalog disposition
// and environment adoption are deliberately independent decisions.
const legacyStatusSchema = z.enum([
  "needs-review",
  "already-tracked",
  "already-candidate",
  "approved",
  "rejected",
  "deferred",
]);

export const candidateReviewHistorySchema = z.object({
  evaluated_at: z.string().datetime({ offset: true }),
  source: z.string().min(1),
  conviction: z.enum(["low", "medium", "high"]).optional(),
  verdict: z.string().min(1).optional(),
  category: z.string().min(1).optional(),
  subcategory: z.string().min(1).optional(),
  actionable_for_env: z.string().min(1).optional(),
});

export const candidateCanonicalMatchSchema = z.object({
  kind: z.enum(["tool", "repo", "model", "candidate"]),
  id: z.string().min(1),
  path: z.string().regex(
    /^data\/(?:[a-z0-9_-]+\/)+(?!.*\.\.)[a-z0-9][a-z0-9._-]*\.(?:json|ya?ml|md)$/,
    "must be a canonical data path with a supported file extension",
  ),
});

export const candidateSourceTypeSchema = z.enum([
  "email",
  "instagram",
  "github",
  "newsletter",
  "browser-history",
  "marketplace",
  "skill-scout",
  "manual",
]);

export const candidateSourceIdentitySchema = z.object({
  type: candidateSourceTypeSchema,
  id: z.string().min(1),
  adapter: z.string().min(1),
  account: z.string().min(1).optional(),
});

export const candidateProvenanceSchema = z.object({
  source: candidateSourceIdentitySchema,
  // Deprecated compatibility field; typed source.id is canonical in v2.
  source_email_id: z.string().min(1).optional(),
  captured_at: z.string().datetime({ offset: true }),
  evidence: z.string().min(1),
  evidence_refs: z.array(z.string().min(1)).default([]),
});

export const candidateDuplicateCheckSchema = z.object({
  outcome: z.enum(["unique", "duplicate", "overlap"]),
  reason: z.string().min(1),
  canonical_match: candidateCanonicalMatchSchema.optional(),
});

export const candidateRiskFlagSchema = z.enum([
  "credentials",
  "external-write",
  "sensitive-data",
  "destructive",
  "persistent-daemon",
  "broad-shell",
  "broad-filesystem",
  "network-egress",
  "telemetry",
  "prompt-injection",
  "unassessed",
]);

export const candidateRiskSchema = z.object({
  tier: z.enum(["low", "medium", "high", "critical"]),
  requested_permissions: z.array(z.string().min(1)),
  flags: z.array(candidateRiskFlagSchema),
});

export const candidateEvaluationDimensionsSchema = z.object({
  environment_fit: z.number().min(0).max(100),
  outcome_improvement: z.number().min(0).max(100),
  security_privacy: z.number().min(0).max(100),
  evidence_quality: z.number().min(0).max(100),
  maintenance_provenance: z.number().min(0).max(100),
  integration_reversibility: z.number().min(0).max(100),
});

export const candidateSecurityAssessmentSchema = z.object({
  dependency_vulnerabilities_clear: z.boolean(),
  maintenance_acceptable: z.boolean(),
  ci_present: z.boolean(),
  license_acceptable: z.boolean(),
  release_integrity_verified: z.boolean(),
  credential_handling_acceptable: z.boolean(),
  telemetry_disclosed: z.boolean(),
  network_destinations_disclosed: z.boolean(),
  prompt_injection_controls: z.boolean(),
  least_privilege: z.boolean(),
});

export const candidateEvaluationSchema = z.object({
  dimensions: candidateEvaluationDimensionsSchema,
  weighted_score: z.number().min(0).max(100),
  security_gate_passed: z.boolean(),
  security_checks: candidateSecurityAssessmentSchema,
  test_artifacts: z.array(z.string().min(1)),
  trials: z.array(z.object({
    artifact: z.string().min(1),
    passed: z.boolean(),
  })),
});

export const candidateCatalogDispositionSchema = z.object({
  state: z.enum(["pending", "promoted", "rejected", "deferred", "duplicate"]),
  reason: z.string().min(1),
  decided_at: z.string().datetime({ offset: true }).optional(),
});

export const candidateEnvironmentLifecycleSchema = z.object({
  state: z.enum(["not-evaluated", "screened", "pilot", "adopted", "rejected", "deferred"]),
  reason: z.string().min(1),
  decided_at: z.string().datetime({ offset: true }).optional(),
  approval_required: z.boolean().optional(),
});

// Transitional schema for pre-split v2 queues created before catalog and
// environment decisions became separate fields.
const candidatePreSplitDecisionSchema = z.object({
  state: z.enum(["discovered", "screened", "pilot", "adopted", "rejected", "deferred"]),
  reason: z.string().min(1),
  decided_at: z.string().datetime({ offset: true }).optional(),
  approval_required: z.boolean().optional(),
});

export const candidateRollbackSchema = z.object({
  tested: z.boolean(),
  instructions: z.string().min(1),
});

export const candidateIntakeSchema = z.object({
  id: slug,
  entity_type: candidateEntityTypeSchema,
  name: z.string().min(1),
  url,
  summary: z.string().min(1),
  capability: z.string().min(1),
  environment_use_case: z.string().min(1),
  canonical_match: candidateCanonicalMatchSchema.nullable(),
  duplicate_check: candidateDuplicateCheckSchema,
  risk: candidateRiskSchema,
  evaluation: candidateEvaluationSchema.nullable(),
  catalog_disposition: candidateCatalogDispositionSchema,
  environment_lifecycle: candidateEnvironmentLifecycleSchema,
  realized_outcome: z.string().min(1).nullable(),
  owner: z.string().min(1).nullable(),
  review_date: z.string().date().nullable(),
  rollback: candidateRollbackSchema.nullable(),
  review_history: z.array(candidateReviewHistorySchema),
  // Read-only compatibility for v1 consumers while adapters move to review_history.
  evaluations: z.array(candidateReviewHistorySchema).optional(),
  provenance: z.array(candidateProvenanceSchema).min(1),
  // Read-only compatibility for consumers migrating from schema v1.
  status: legacyStatusSchema.optional(),
});

export const candidateIntakeV2QueueSchema = z.object({
  kind: z.literal("candidate-intake-queue"),
  schema_version: z.literal(2),
  source: z.string().min(1),
  generated_at: z.string().datetime({ offset: true }),
  candidates: z.array(candidateIntakeSchema),
});

const candidateIntakePreSplitV2Schema = candidateIntakeSchema
  .omit({ catalog_disposition: true, environment_lifecycle: true })
  .extend({ decision: candidatePreSplitDecisionSchema });

const candidateIntakePreSplitV2QueueSchema = z.object({
  kind: z.literal("candidate-intake-queue"),
  schema_version: z.literal(2),
  source: z.string().min(1),
  generated_at: z.string().datetime({ offset: true }),
  candidates: z.array(candidateIntakePreSplitV2Schema),
});

const legacyCandidateProvenanceSchema = z.object({
  source: z.string().min(1),
  source_email_id: z.string().min(1).optional(),
  source_capture: z.string().min(1).optional(),
  source_id: z.string().min(1).optional(),
  captured_at: z.string().datetime({ offset: true }),
  evidence: z.string().min(1),
  idea_ref: z.string().min(1).optional(),
}).refine(
  (item) => Boolean(item.source_email_id || item.source_capture || item.source_id),
  { message: "provenance requires source_email_id, source_capture, or source_id" },
);

const legacyCandidateIntakeSchema = z.object({
  id: slug,
  entity_type: candidateEntityTypeSchema,
  name: z.string().min(1),
  url,
  summary: z.string().min(1),
  status: legacyStatusSchema,
  canonical_match: candidateCanonicalMatchSchema.nullable(),
  evaluations: z.array(candidateReviewHistorySchema).default([]),
  provenance: z.array(legacyCandidateProvenanceSchema).min(1),
  // Optional bridge fields let the v1-producing importer preserve explicit
  // adjudications while it migrates to the v2 writer.
  catalog_disposition: candidateCatalogDispositionSchema.optional(),
  environment_lifecycle: candidateEnvironmentLifecycleSchema.optional(),
});

const candidateIntakeV1QueueSchema = z.object({
  kind: z.literal("candidate-intake-queue"),
  schema_version: z.literal(1),
  source: z.string().min(1),
  generated_at: z.string().datetime({ offset: true }),
  candidates: z.array(legacyCandidateIntakeSchema),
});

function inferSourceType(adapter: string): z.infer<typeof candidateSourceTypeSchema> {
  const lower = adapter.toLowerCase();
  if (lower.includes("instagram") || lower.includes("ig-") || lower.includes("ig_") || lower.includes("grokbot")) return "instagram";
  if (lower.includes("github")) return "github";
  if (lower.includes("newsletter")) return "newsletter";
  if (lower.includes("browser")) return "browser-history";
  if (lower.includes("marketplace")) return "marketplace";
  if (lower.includes("skill-scout")) return "skill-scout";
  if (lower.includes("email")) return "email";
  return "manual";
}

export function canonicalizeCandidateUrl(value: string): string {
  const parsed = new URL(value);
  for (const key of Array.from(parsed.searchParams.keys())) {
    if (key.toLowerCase().startsWith("utm_") || ["fbclid", "gclid"].includes(key.toLowerCase())) {
      parsed.searchParams.delete(key);
    }
  }
  parsed.searchParams.sort();
  parsed.hash = "";
  if (parsed.pathname !== "/") parsed.pathname = parsed.pathname.replace(/\/+$/, "");
  return parsed.toString();
}

function legacyCatalogDisposition(
  status: z.infer<typeof legacyStatusSchema>,
): z.infer<typeof candidateCatalogDispositionSchema> {
  if (status === "approved") return { state: "promoted", reason: "Migrated legacy catalog approval." };
  if (status === "rejected") return { state: "rejected", reason: "Migrated legacy catalog rejection." };
  if (status === "deferred") return { state: "deferred", reason: "Migrated legacy catalog deferral." };
  if (status === "already-tracked" || status === "already-candidate") {
    return { state: "duplicate", reason: `Migrated legacy ${status} disposition.` };
  }
  return { state: "pending", reason: "Awaiting catalog review." };
}

function legacyEnvironmentLifecycle(
  evaluations: z.infer<typeof candidateReviewHistorySchema>[],
): z.infer<typeof candidateEnvironmentLifecycleSchema> {
  const hasEnvironmentReview = evaluations.some((evaluation) => (
    evaluation.verdict !== undefined || evaluation.actionable_for_env !== undefined
  ));
  return hasEnvironmentReview
    ? {
        state: "screened",
        reason: "Migrated review evidence; no pilot or adoption decision inferred.",
      }
    : {
        state: "not-evaluated",
        reason: "No environment evaluation recorded.",
      };
}

function preSplitEnvironmentLifecycle(
  decision: z.infer<typeof candidatePreSplitDecisionSchema>,
): z.infer<typeof candidateEnvironmentLifecycleSchema> {
  return {
    ...decision,
    state: decision.state === "discovered" ? "not-evaluated" : decision.state,
  };
}

export function migrateCandidateIntakeQueue(input: unknown): z.infer<typeof candidateIntakeV2QueueSchema> {
  const alreadyV2 = candidateIntakeV2QueueSchema.safeParse(input);
  if (alreadyV2.success) return alreadyV2.data;

  const preSplitV2 = candidateIntakePreSplitV2QueueSchema.safeParse(input);
  if (preSplitV2.success) {
    return candidateIntakeV2QueueSchema.parse({
      ...preSplitV2.data,
      candidates: preSplitV2.data.candidates.map((candidate) => ({
        ...candidate,
        catalog_disposition: candidate.status === undefined
          ? {
              state: "pending",
              reason: "Pre-split v2 carried only an environment decision; catalog review required.",
            }
          : legacyCatalogDisposition(candidate.status),
        environment_lifecycle: preSplitEnvironmentLifecycle(candidate.decision),
      })),
    });
  }

  const legacy = candidateIntakeV1QueueSchema.parse(input);
  return candidateIntakeV2QueueSchema.parse({
    kind: legacy.kind,
    schema_version: 2,
    source: legacy.source,
    generated_at: legacy.generated_at,
    candidates: legacy.candidates.map((candidate) => {
      const catalogDisposition = candidate.catalog_disposition
        ?? legacyCatalogDisposition(candidate.status);
      const lastAction = [...candidate.evaluations]
        .reverse()
        .find((evaluation) => evaluation.actionable_for_env)?.actionable_for_env;
      const duplicateOutcome = candidate.canonical_match === null
        ? catalogDisposition.state === "duplicate" ? "duplicate" : "unique"
        : candidate.status === "already-tracked" || candidate.status === "already-candidate"
          ? "duplicate"
          : "overlap";
      return {
        id: candidate.id,
        entity_type: candidate.entity_type,
        name: candidate.name,
        url: canonicalizeCandidateUrl(candidate.url),
        summary: candidate.summary,
        capability: `Evaluate ${candidate.name}: ${candidate.summary}`,
        environment_use_case: lastAction ?? `Assess whether ${candidate.name} improves a representative environment task.`,
        canonical_match: candidate.canonical_match,
        duplicate_check: {
          outcome: duplicateOutcome,
          reason: candidate.canonical_match === null
            ? catalogDisposition.state === "duplicate"
              ? "Catalog review marked the candidate as already represented."
              : "No canonical match recorded by the legacy adapter."
            : `Legacy adapter matched ${candidate.canonical_match.path}.`,
          ...(candidate.canonical_match === null ? {} : { canonical_match: candidate.canonical_match }),
        },
        risk: {
          tier: "medium",
          requested_permissions: [],
          flags: ["unassessed"],
        },
        evaluation: null,
        catalog_disposition: catalogDisposition,
        environment_lifecycle: candidate.environment_lifecycle
          ?? legacyEnvironmentLifecycle(candidate.evaluations),
        realized_outcome: null,
        owner: null,
        review_date: null,
        rollback: null,
        review_history: candidate.evaluations,
        evaluations: candidate.evaluations,
        provenance: candidate.provenance.map((item) => {
          const id = item.source_email_id ?? item.source_capture ?? item.source_id ?? "unknown";
          return {
            source: {
              type: inferSourceType(item.source),
              id,
              adapter: item.source,
            },
            ...(item.source_email_id ? { source_email_id: item.source_email_id } : {}),
            captured_at: item.captured_at,
            evidence: item.evidence,
            evidence_refs: item.idea_ref ? [item.idea_ref] : [],
          };
        }),
        status: candidate.status,
      };
    }),
  });
}

export const candidateIntakeQueueSchema = z
  .union([
    candidateIntakeV2QueueSchema,
    candidateIntakePreSplitV2QueueSchema,
    candidateIntakeV1QueueSchema,
  ])
  .transform((queue) => migrateCandidateIntakeQueue(queue));

export type CandidateIntake = z.infer<typeof candidateIntakeSchema>;
export type CandidateIntakeQueue = z.infer<typeof candidateIntakeV2QueueSchema>;
