import type { Model, Repo, Tool } from "../../schemas/index.ts";

export type SourceTrust = "authoritative" | "supplementary";

interface MergeOpts {
  /** Authoritative sources can overwrite curated values; supplementary ones (aggregators) only fill gaps. */
  trust: SourceTrust;
}

function unionStrings(a: readonly string[] | undefined, b: readonly string[] | undefined): string[] {
  return Array.from(new Set([...(a ?? []), ...(b ?? [])]));
}

function pricingEqualByValues(
  a: Model["pricing"] | undefined | null,
  b: Model["pricing"] | undefined | null,
): boolean {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.input_per_mtok === b.input_per_mtok &&
    a.output_per_mtok === b.output_per_mtok &&
    (a.cached_input_per_mtok ?? null) === (b.cached_input_per_mtok ?? null)
  );
}

function pricingTiersEqual(
  a: Model["pricing_tiers"] | undefined,
  b: Model["pricing_tiers"] | undefined,
): boolean {
  return JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
}

/**
 * Merge benchmark maps. Benchmarks are keyed by name (mmlu, swe_bench_verified,
 * arena_elo, …). Authoritative sources may overwrite an existing key's value;
 * supplementary sources only fill keys the existing entry lacks — so a
 * provider-curated score is never clobbered by an aggregator. Returns undefined
 * when neither side has benchmarks (keeps the field absent rather than `{}`).
 *
 * NOTE: before this existed, mergeModel dropped proposed benchmarks entirely,
 * making any benchmark-providing source inert.
 */
export function mergeBenchmarks(
  existing: Model["benchmarks"] | undefined,
  proposed: Model["benchmarks"] | undefined,
  auth: boolean,
): Model["benchmarks"] | undefined {
  if (!existing && !proposed) return undefined;
  const out: Record<string, number> = { ...(existing ?? {}) };
  for (const [key, value] of Object.entries(proposed ?? {})) {
    if (out[key] == null || auth) out[key] = value; // supplementary fills gaps; auth overwrites
  }
  return out;
}

/** Merge a proposed model into an existing one. Existing curated fields win for supplementary sources. */
export function mergeModel(existing: Model, proposed: Model, opts: MergeOpts): Model {
  const auth = opts.trust === "authoritative";
  const existingHasTiers = Boolean(existing.pricing_tiers?.length);
  const proposedHasTiers = Boolean(proposed.pricing_tiers?.length);

  let pricing: Model["pricing"] = existing.pricing;
  let pricing_tiers = existing.pricing_tiers;
  let pricing_tiers_as_of = existing.pricing_tiers_as_of;

  if (auth && proposedHasTiers) {
    pricing = null;
    if (!pricingTiersEqual(existing.pricing_tiers, proposed.pricing_tiers)) {
      pricing_tiers = proposed.pricing_tiers;
      pricing_tiers_as_of = proposed.pricing_tiers_as_of ?? existing.pricing_tiers_as_of;
    }
  } else if (auth && proposed.pricing !== undefined && proposed.pricing !== null) {
    // Authoritative flat pricing replaces existing flat (or tiered) pricing.
    pricing = pricingEqualByValues(existing.pricing, proposed.pricing) ? existing.pricing : proposed.pricing;
    pricing_tiers = undefined;
    pricing_tiers_as_of = undefined;
  } else if (!auth) {
    // Supplementary never overwrites tiered pricing with a flat rate (A5) and only fills missing flat pricing.
    if (existingHasTiers) {
      pricing = null;
    } else if (!existing.pricing && proposed.pricing) {
      pricing = proposed.pricing;
    } else if (!existing.pricing && !existingHasTiers && proposedHasTiers) {
      pricing = null;
      pricing_tiers = proposed.pricing_tiers;
      pricing_tiers_as_of = proposed.pricing_tiers_as_of;
    }
  }

  const merged: Model = {
    ...existing,
    // Name: keep existing curated form; supplementary sources never override.
    name: existing.name,
    // Released: prefer existing if it's already set; supplementary may fill gaps.
    released: existing.released ?? proposed.released,
    // Context: same — fill if missing.
    context_window: existing.context_window ?? proposed.context_window,
    output_window: existing.output_window ?? proposed.output_window,
    // Modalities: always union — multiple sources expose different modality info.
    modalities: unionStrings(existing.modalities, proposed.modalities) as Model["modalities"],
    pricing,
    // License: authoritative sources can correct a stale curated value (e.g. supplementary
    // aggregator marked a proprietary model "open-weights"); supplementary only fills gaps.
    license: auth ? proposed.license ?? existing.license : existing.license ?? proposed.license,
    // Tags: union.
    tags: unionStrings(existing.tags, proposed.tags),
    // Sources: union — keep all attribution.
    sources: unionStrings(existing.sources, proposed.sources),
    // Status: keep existing unless authoritative.
    status: auth ? proposed.status : existing.status,
    // Benchmarks: union by key — supplementary fills missing scores, authoritative
    // overwrites. (Previously omitted here, so proposed benchmarks were dropped.)
    benchmarks: mergeBenchmarks(existing.benchmarks, proposed.benchmarks, auth),
    performance: proposed.performance ?? existing.performance,
    capability_flags: existing.capability_flags || proposed.capability_flags
      ? { ...(existing.capability_flags ?? {}), ...(proposed.capability_flags ?? {}) }
      : undefined,
    last_verified: proposed.last_verified ?? existing.last_verified,
    signals: proposed.signals ?? existing.signals,
    // Links: shallow merge (proposed only fills missing keys).
    links: { ...proposed.links, ...existing.links },
  };
  if (pricing_tiers?.length) {
    merged.pricing_tiers = pricing_tiers;
    merged.pricing_tiers_as_of = pricing_tiers_as_of;
  } else {
    delete merged.pricing_tiers;
    delete merged.pricing_tiers_as_of;
  }
  return merged;
}

export function mergeTool(existing: Tool, proposed: Tool, opts: MergeOpts): Tool {
  const auth = opts.trust === "authoritative";
  return {
    ...existing,
    name: existing.name,
    released: existing.released ?? proposed.released,
    built_on_models: unionStrings(existing.built_on_models, proposed.built_on_models),
    built_on_models_history: proposed.built_on_models_history ?? existing.built_on_models_history,
    repo_id: existing.repo_id ?? proposed.repo_id,
    last_verified: proposed.last_verified ?? existing.last_verified,
    radar_ring: existing.radar_ring ?? proposed.radar_ring,
    security: proposed.security ?? existing.security,
    pricing_tiers: auth && proposed.pricing_tiers.length ? proposed.pricing_tiers : existing.pricing_tiers,
    free_tier: existing.free_tier,
    modalities: unionStrings(existing.modalities, proposed.modalities) as Tool["modalities"],
    tags: unionStrings(existing.tags, proposed.tags),
    sources: unionStrings(existing.sources, proposed.sources),
    status: auth ? proposed.status : existing.status,
    signals: proposed.signals ?? existing.signals,
    links: { ...proposed.links, ...existing.links },
  };
}

export function mergeRepo(existing: Repo, proposed: Repo, opts: MergeOpts): Repo {
  const auth = opts.trust === "authoritative";
  return {
    ...existing,
    owner: existing.owner,
    name: existing.name,
    full_name: existing.full_name,
    description: auth ? proposed.description ?? existing.description : existing.description ?? proposed.description,
    category: auth ? proposed.category : existing.category,
    language: proposed.language ?? existing.language,
    license: proposed.license ?? existing.license,
    // GitHub is the source of truth for live repo counters even when the reader is supplementary.
    stars: proposed.stars ?? existing.stars,
    forks: proposed.forks ?? existing.forks,
    open_issues: proposed.open_issues ?? existing.open_issues,
    topics: unionStrings(existing.topics, proposed.topics),
    homepage: existing.homepage ?? proposed.homepage,
    repo_url: existing.repo_url,
    package_urls: unionStrings(existing.package_urls, proposed.package_urls),
    created_at: existing.created_at ?? proposed.created_at,
    pushed_at: proposed.pushed_at ?? existing.pushed_at,
    last_verified: proposed.last_verified ?? existing.last_verified,
    tool_id: existing.tool_id ?? proposed.tool_id,
    radar_ring: existing.radar_ring ?? proposed.radar_ring,
    security: proposed.security ?? existing.security,
    archived: proposed.archived ?? existing.archived,
    tags: unionStrings(existing.tags, proposed.tags),
    sources: unionStrings(existing.sources, proposed.sources),
    signals: proposed.signals ?? existing.signals,
  };
}
