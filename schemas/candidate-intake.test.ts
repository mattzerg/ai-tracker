import { existsSync, readFileSync } from "node:fs";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  candidateCanonicalMatchSchema,
  candidateIntakeQueueSchema,
  canonicalizeCandidateUrl,
  migrateCandidateIntakeQueue,
} from "./candidate-intake.ts";


const SELF_EMAIL_OUTPUT_PATH = new URL(
  "../data/intake-candidates/self-email-miner.json",
  import.meta.url,
);
const HAS_CHECKED_IN_SELF_EMAIL_OUTPUT = existsSync(SELF_EMAIL_OUTPUT_PATH);

describe("candidateIntakeQueueSchema", () => {
  it("preserves semantic ref parameters while dropping known tracking parameters", () => {
    expect(canonicalizeCandidateUrl(
      "https://github.com/example/tool/tree/docs?z=last&ref=main&utm_source=email&gclid=abc&a=first",
    )).toBe("https://github.com/example/tool/tree/docs?a=first&ref=main&z=last");
  });

  // Property: any canonical path containing a generated parent traversal segment is rejected.
  it("rejects adversarial canonical-match paths", () => {
    fc.assert(fc.property(
      fc.stringMatching(/^[a-z0-9_-]{1,20}$/),
      fc.stringMatching(/^[a-z0-9_-]{1,20}$/),
      (directory, filename) => {
        expect(candidateCanonicalMatchSchema.safeParse({
          kind: "tool",
          id: "example",
          path: `data/${directory}/../${filename}.json`,
        }).success).toBe(false);
      },
    ), { numRuns: 50 });
    expect(candidateCanonicalMatchSchema.safeParse({
      kind: "tool",
      id: "example",
      path: "data/",
    }).success).toBe(false);
    for (const path of [
      "../data/tools/example.json",
      "/data/tools/example.json",
      "data\\tools\\example.json",
      "data/tools/%2e%2e/example.json",
      "data/tools/example.json\0.md",
      "data/models/google__gemini..pro.json",
    ]) {
      expect(candidateCanonicalMatchSchema.safeParse({
        kind: "tool",
        id: "example",
        path,
      }).success, path).toBe(false);
    }
    expect(candidateCanonicalMatchSchema.safeParse({
      kind: "model",
      id: "google__gemini-3.1-pro",
      path: "data/models/google__gemini-3.1-pro.json",
    }).success).toBe(true);
  });

  it("parses a schema-v2 self-email importer queue fixture", () => {
    const parsed = candidateIntakeQueueSchema.parse({
      kind: "candidate-intake-queue",
      schema_version: 2,
      source: "self-email-miner",
      generated_at: "2026-07-19T09:00:00Z",
      candidates: [{
        id: "self-email-tool-fixture-1234abcd",
        entity_type: "tool",
        name: "Fixture Tool",
        url: "https://example.com/fixture-tool",
        summary: "Self-email mined tool candidate fixture.",
        capability: "Validate schema-v2 intake parsing when private queue files are omitted.",
        environment_use_case: "Keep public-repo unit coverage deterministic.",
        canonical_match: null,
        duplicate_check: { outcome: "unique", reason: "No canonical match." },
        risk: { tier: "low", requested_permissions: [], flags: [] },
        evaluation: null,
        catalog_disposition: { state: "pending", reason: "Awaiting triage." },
        environment_lifecycle: { state: "not-evaluated", reason: "Fixture only." },
        realized_outcome: null,
        owner: null,
        review_date: null,
        rollback: null,
        review_history: [],
        provenance: [{
          source: { type: "email", id: "work:newsletter:2026-07-19", adapter: "self-email-miner" },
          captured_at: "2026-07-19T09:00:00Z",
          evidence: "Official docs link.",
          evidence_refs: ["https://example.com/fixture-tool"],
        }],
      }],
    });

    expect(parsed.schema_version).toBe(2);
    const sourceTypes = new Set(parsed.candidates.flatMap((c) => c.provenance.map((p) => p.source.type)));
    expect(sourceTypes.has("email")).toBe(true);
  });

  // Private email-mined queues live only in the monorepo and are omitted from public exports.
  it.runIf(HAS_CHECKED_IN_SELF_EMAIL_OUTPUT)("parses the checked-in self-email importer output", () => {
    const output = JSON.parse(readFileSync(SELF_EMAIL_OUTPUT_PATH, "utf8"));

    const parsed = candidateIntakeQueueSchema.parse(output);

    expect(parsed.schema_version).toBe(2);
    const sourceTypes = new Set(parsed.candidates.flatMap((c) => c.provenance.map((p) => p.source.type)));
    expect(sourceTypes.has("email")).toBe(true);
    expect(parsed.candidates.length).toBeGreaterThanOrEqual(100);
  });

  it("migrates account-prefixed email identities without requiring a Gmail message id", () => {
    const migrated = migrateCandidateIntakeQueue({
      kind: "candidate-intake-queue",
      schema_version: 1,
      source: "self-email-miner",
      generated_at: "2026-07-19T09:00:00Z",
      candidates: [{
        id: "self-email-tool-account-prefixed-1234abcd",
        entity_type: "tool",
        name: "Account prefixed source",
        url: "https://example.com/tool?utm_source=email",
        summary: "A candidate from an account-prefixed source identity.",
        status: "needs-review",
        canonical_match: null,
        evaluations: [],
        provenance: [{
          source: "self-email-miner",
          source_email_id: "work:newsletter:2026-07-19",
          captured_at: "2026-07-19T09:00:00Z",
          evidence: "Newsletter link.",
        }],
      }],
    });

    expect(migrated.candidates[0].url).toBe("https://example.com/tool");
    expect(migrated.candidates[0].provenance[0].source).toEqual({
      type: "email",
      id: "work:newsletter:2026-07-19",
      adapter: "self-email-miner",
    });
    expect(migrated.candidates[0].catalog_disposition.state).toBe("pending");
    expect(migrated.candidates[0].environment_lifecycle.state).toBe("not-evaluated");
  });

  it("accepts a complete schema-v2 candidate with risk, evaluation, and rollback evidence", () => {
    const parsed = candidateIntakeQueueSchema.parse({
      kind: "candidate-intake-queue",
      schema_version: 2,
      source: "skill-scout",
      generated_at: "2026-07-19T09:00:00Z",
      candidates: [{
        id: "skill-scout-tool-example-1234abcd",
        entity_type: "tool",
        name: "Example",
        url: "https://github.com/example/tool",
        summary: "Read-only repository analysis.",
        capability: "Analyze repository structure.",
        environment_use_case: "Reduce manual repository inspection time.",
        canonical_match: null,
        duplicate_check: { outcome: "unique", reason: "No canonical URL match." },
        risk: {
          tier: "low",
          requested_permissions: ["filesystem:read"],
          flags: [],
        },
        evaluation: {
          dimensions: {
            environment_fit: 90,
            outcome_improvement: 85,
            security_privacy: 95,
            evidence_quality: 80,
            maintenance_provenance: 80,
            integration_reversibility: 90,
          },
          weighted_score: 88,
          security_gate_passed: true,
          security_checks: {
            dependency_vulnerabilities_clear: true,
            maintenance_acceptable: true,
            ci_present: true,
            license_acceptable: true,
            release_integrity_verified: true,
            credential_handling_acceptable: true,
            telemetry_disclosed: true,
            network_destinations_disclosed: true,
            prompt_injection_controls: true,
            least_privilege: true,
          },
          test_artifacts: ["data/evals/example.json"],
          trials: [{ artifact: "data/evals/example.json", passed: true }],
        },
        catalog_disposition: {
          state: "promoted",
          reason: "Accepted into the public catalog.",
        },
        environment_lifecycle: {
          state: "pilot",
          reason: "Sandbox pilot prepared.",
        },
        realized_outcome: null,
        owner: "agent-environment",
        review_date: "2027-01-19",
        rollback: {
          tested: true,
          instructions: "Remove the isolated adapter and restore the registry snapshot.",
        },
        review_history: [],
        provenance: [{
          source: { type: "skill-scout", id: "example/tool", adapter: "skill-scout" },
          captured_at: "2026-07-19T09:00:00Z",
          evidence: "Repository README and release metadata.",
          evidence_refs: ["https://github.com/example/tool"],
        }],
      }],
    });

    expect(parsed.candidates[0].risk.tier).toBe("low");
    expect(parsed.candidates[0].evaluation?.test_artifacts).toEqual(["data/evals/example.json"]);
    expect(parsed.candidates[0].catalog_disposition.state).toBe("promoted");
    expect(parsed.candidates[0].environment_lifecycle.state).toBe("pilot");
  });

  it("does not infer environment adoption from a legacy catalog approval", () => {
    const parsed = candidateIntakeQueueSchema.parse({
      kind: "candidate-intake-queue",
      schema_version: 1,
      source: "self-email-miner",
      generated_at: "2026-07-19T09:00:00Z",
      candidates: [{
        id: "self-email-tool-catalog-only-1234abcd",
        entity_type: "tool",
        name: "Catalog only",
        url: "https://catalog-only.example",
        summary: "Catalog-worthy but not evaluated for local adoption.",
        status: "approved",
        canonical_match: null,
        evaluations: [],
        provenance: [{
          source: "self-email-miner",
          source_email_id: "mail:catalog-only",
          captured_at: "2026-07-19T09:00:00Z",
          evidence: "Official source review.",
        }],
      }],
    });

    expect(parsed.candidates[0].catalog_disposition.state).toBe("promoted");
    expect(parsed.candidates[0].environment_lifecycle.state).toBe("not-evaluated");
  });

  it("preserves explicit independent adjudications on a schema-v1 bridge record", () => {
    const parsed = candidateIntakeQueueSchema.parse({
      kind: "candidate-intake-queue",
      schema_version: 1,
      source: "self-email-miner",
      generated_at: "2026-07-19T09:00:00Z",
      candidates: [{
        id: "self-email-tool-existing-1234abcd",
        entity_type: "tool",
        name: "Existing tool",
        url: "https://existing.example",
        summary: "Already in use but not a new catalog entry.",
        status: "already-tracked",
        canonical_match: {
          kind: "tool",
          id: "existing-tool",
          path: "data/tools/existing-tool.json",
        },
        evaluations: [],
        catalog_disposition: {
          state: "duplicate",
          reason: "Already represented by the canonical tool record.",
        },
        environment_lifecycle: {
          state: "adopted",
          reason: "Already installed and in active use.",
        },
        provenance: [{
          source: "self-email-miner",
          source_email_id: "mail:existing",
          captured_at: "2026-07-19T09:00:00Z",
          evidence: "Existing environment inventory.",
        }],
      }],
    });

    expect(parsed.candidates[0].catalog_disposition.state).toBe("duplicate");
    expect(parsed.candidates[0].environment_lifecycle.state).toBe("adopted");
  });

  it("migrates pre-split v2 decisions only into the environment lifecycle", () => {
    const complete = candidateIntakeQueueSchema.parse({
      kind: "candidate-intake-queue",
      schema_version: 2,
      source: "manual",
      generated_at: "2026-07-19T09:00:00Z",
      candidates: [{
        id: "manual-tool-pre-split-1234abcd",
        entity_type: "tool",
        name: "Pre-split",
        url: "https://pre-split.example",
        summary: "A transitional schema-v2 record.",
        capability: "Exercise a migration.",
        environment_use_case: "Preserve an existing pilot decision.",
        canonical_match: null,
        duplicate_check: { outcome: "unique", reason: "No match." },
        risk: { tier: "low", requested_permissions: [], flags: [] },
        evaluation: null,
        decision: { state: "pilot", reason: "Existing sandbox pilot." },
        realized_outcome: null,
        owner: null,
        review_date: null,
        rollback: null,
        review_history: [],
        provenance: [{
          source: { type: "manual", id: "pre-split", adapter: "manual" },
          captured_at: "2026-07-19T09:00:00Z",
          evidence: "Migration fixture.",
          evidence_refs: [],
        }],
      }],
    });

    expect(complete.candidates[0].catalog_disposition.state).toBe("pending");
    expect(complete.candidates[0].environment_lifecycle.state).toBe("pilot");
  });

  it("rejects a generated timestamp without a timezone", () => {
    const parsed = candidateIntakeQueueSchema.safeParse({
      kind: "candidate-intake-queue",
      schema_version: 1,
      source: "self-email-miner",
      generated_at: "2026-07-19T09:00:00",
      candidates: [],
    });

    expect(parsed.success).toBe(false);
  });

  it.each(["approved", "rejected", "deferred"])(
    "accepts the human review status %s",
    (status) => {
      const parsed = candidateIntakeQueueSchema.parse({
        kind: "candidate-intake-queue",
        schema_version: 1,
        source: "self-email-miner",
        generated_at: "2026-07-19T09:00:00Z",
        candidates: [{
          id: "self-email-tool-reviewed-1234abcd",
          entity_type: "tool",
          name: "Reviewed",
          url: "https://reviewed.example",
          summary: "Human-reviewed candidate.",
          status,
          canonical_match: null,
          evaluations: [],
          provenance: [{
            source: "self-email-miner",
            source_email_id: "19f71c9d945d76ee",
            captured_at: "2026-07-18T23:40:00Z",
            evidence: "Official site verified.",
          }],
        }],
      });

      expect(parsed.candidates[0].status).toBe(status);
    },
  );

  it("keeps evaluation and provenance on a deduped canonical candidate", () => {
    const parsed = candidateIntakeQueueSchema.parse({
      kind: "candidate-intake-queue",
      schema_version: 1,
      source: "self-email-miner",
      generated_at: "2026-07-19T09:00:00Z",
      candidates: [
        {
          id: "self-email-tool-composio-1234abcd",
          entity_type: "tool",
          name: "Composio",
          url: "https://composio.dev",
          summary: "Agent integration and authentication platform.",
          status: "already-tracked",
          canonical_match: {
            kind: "tool",
            id: "composio",
            path: "data/tools/composio.json",
          },
          evaluations: [
            {
              evaluated_at: "2026-07-18T19:40:00-04:00",
              source: "self-email-miner",
              conviction: "medium",
              verdict: "dedupe against current connectors",
              category: "zerg-tooling",
              subcategory: "agent-integrations",
            },
          ],
          provenance: [
            {
              source: "self-email-miner",
              source_email_id: "19f71c9d945d76ee",
              captured_at: "2026-07-18T23:40:00Z",
              evidence: "Official site verified.",
              idea_ref: "idea-composio",
            },
          ],
        },
      ],
    });

    expect(parsed.candidates[0].review_history[0].verdict).toBe(
      "dedupe against current connectors",
    );
    expect(parsed.candidates[0].provenance[0].source_email_id).toBe(
      "19f71c9d945d76ee",
    );
  });

  it("rejects candidates that lose provenance", () => {
    const parsed = candidateIntakeQueueSchema.safeParse({
      kind: "candidate-intake-queue",
      schema_version: 1,
      source: "self-email-miner",
      generated_at: "2026-07-19T09:00:00Z",
      candidates: [
        {
          id: "self-email-tool-no-source-1234abcd",
          entity_type: "tool",
          name: "No Source",
          url: "https://example.com",
          summary: "Missing its source.",
          status: "needs-review",
          canonical_match: null,
          evaluations: [],
          provenance: [],
        },
      ],
    });

    expect(parsed.success).toBe(false);
    if (!parsed.success) {
      expect(parsed.error.issues[0].path.join(".")).toContain("provenance");
    }
  });
});
