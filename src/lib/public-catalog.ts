// Public allowlist for the static bundle (repair plan C12).
//
// Everything Astro renders (HTML, JSON endpoints, feeds, llms.txt, Markdown
// twins, social cards) reads catalog data through this module. It is a
// positive list at three levels:
//
//   1. data paths   only PUBLIC_DIRS and PUBLIC_FILES can be read at all;
//   2. records      a file is public only if src/lib/public-records.json pins
//                   its path and SHA-256 (new or edited files stop the build
//                   until reviewed: `node --import tsx scripts/public-records.ts`);
//   3. fields       each record is projected through a per-kind shape, so an
//                   unlisted key at any depth is dropped.
//
// Two guards run on top: Instagram-sourced rows are refused outright, and no
// projected value may carry a private marker (email address, local path,
// self-email lineage, internal token).
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import records from "./public-records.json";

// Same depth trick as data.ts: two levels up from this module (or from the
// prerender chunk Astro bundles it into) is the tracker root.
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), "../..");

export type Shape = true | { [field: string]: Shape } | readonly [Shape];

/** Catalog directories whose pinned records may be published. */
export const PUBLIC_DIRS = ["models", "tools", "repos", "events", "mcp-servers", "skills"] as const;
/** Single data files that may be published (after projection). */
export const PUBLIC_FILES = ["signals/index.json", "influencers.json"] as const;

const fields = (names: string): Record<string, true> =>
  Object.fromEntries(names.split(" ").map(name => [name, true]));
const strings = [true] as const;
const benchmarks = fields("aa_briefcase_v1_1 aime_2025 arc_agi_2 arena_elo chartography_no_tools frontiercode_1_1_main gdpval_aa_v2_1 gpqa_diamond hle hle_no_tools hle_with_tools humaneval humanitys_last_exam_no_tools humanitys_last_exam_with_tools livebench math mmlu mmlu_pro osworld osworld_2_1_offline_subset quality_index swe_bench_pro swe_bench_verified terminal_bench terminal_bench_4_0");
const prices = fields("input_per_mtok output_per_mtok cached_input_per_mtok");
const securityShape = {
  ...fields("openssf_scorecard license_spdx last_commit_days agent_scan_verdict runs_code_on_install scanned_at scanner notes evidence_url"),
  permission_footprint: strings,
};

// Signals: aggregate score, newsletter counts and the public newsletter
// mentions only. Bookmarks, shares, self-email and Instagram signal types have
// no slot here, and a mention from any other source stops the build.
const SIGNAL_SOURCES = new Set(["newsletter:the-neuron", "newsletter:the-ai-corner"]);
const signalShape = {
  ...fields("signal_score updated_at"), counts: fields("newsletter"),
  mentions: [fields("source type ts url")] as const,
};

export const PUBLIC_SHAPES: Record<string, Shape> = {
  models: {
    ...fields("kind id name provider released context_window output_window license status pricing_tiers_as_of last_verified freshness_sla_days"),
    pricing: { ...prices, as_of: true },
    pricing_tiers: [{ ...prices, ...fields("max_prompt_tokens_inclusive min_prompt_tokens_exclusive") }],
    performance: fields("ttft_ms throughput_tps measured_at provider_endpoint source"),
    capability_flags: fields("structured_outputs prompt_caching tool_use reasoning_effort computer_use"),
    links: fields("homepage docs card paper"), benchmarks, tags: strings, sources: strings, modalities: strings,
    signals: signalShape,
  },
  tools: {
    ...fields("kind id name vendor category released oss oss_repo repo_id free_tier pricing_notes status status_notes radar_ring last_verified"),
    built_on_models: strings, modalities: strings, tags: strings, sources: strings,
    built_on_models_history: [{ ...fields("date source"), models: strings }],
    pricing_tiers: [fields("name monthly_usd annual_usd per_seat notes")],
    license: fields("name source notes"), links: fields("homepage docs pricing changelog"),
    security: securityShape,
    signals: signalShape,
  },
  repos: {
    ...fields("kind id owner name full_name description category language license stars forks open_issues homepage repo_url created_at pushed_at last_verified tool_id archived radar_ring"),
    topics: strings, tags: strings, sources: strings, package_urls: strings,
    security: securityShape,
    signals: signalShape,
  },
  "mcp-servers": {
    ...fields("kind id registry_name name description category repo_url homepage package_registry use_count requires_auth license updated_at radar_ring"),
    transport: strings, tags: strings, sources: strings,
    security: securityShape,
    signals: signalShape,
  },
  skills: {
    ...fields("kind id name description category source_repo install_cmd pinned_sha installs license updated_at radar_ring"),
    compatible_agents: strings, tags: strings, sources: strings,
    security: securityShape,
    signals: signalShape,
  },
  events: {
    ...fields("date entity type summary source submitted_by"),
    delta: fields("field from to"), analyst_note: fields("author date text"),
  },
  "influencers.json": {
    ...fields("kind schema_version generated_at"),
    influencers: [{ ...fields("kind id name handle github_handle category role affiliation twitter_followers github_followers followers_as_of known_for"), sources: strings, tags: strings }],
  },
};

// Scalars never accept objects (including event delta.from/to). New schema fields
// and new numeric keys require explicit inclusion in the publication contract.
export function project(value: unknown, shape: Shape): unknown {
  if (value == null) return value;
  if (shape === true) {
    if (typeof value === "object") throw new Error("Unexpected composite value in public scalar");
    return value;
  }
  if (Array.isArray(shape)) {
    if (!Array.isArray(value)) throw new Error("Expected a public array");
    return value.map(item => project(item, shape[0]));
  }
  if (typeof value !== "object" || Array.isArray(value)) throw new Error("Expected a public object");
  const raw = value as Record<string, unknown>;
  const fieldsShape = shape as { [field: string]: Shape };
  // Keep the source key order so pages that iterate records (benchmark tables,
  // text exports) render exactly as before; only unlisted keys disappear.
  return Object.fromEntries(Object.entries(raw)
    .filter(([key]) => Object.hasOwn(fieldsShape, key))
    .map(([key, item]) => [key, project(item, fieldsShape[key])]));
}

/** Key paths that `project` removes from a value: the review list for a record. */
export function droppedKeys(value: unknown, shape: Shape, prefix = ""): string[] {
  if (value == null || shape === true || typeof value !== "object") return [];
  if (Array.isArray(shape)) {
    return Array.isArray(value)
      ? [...new Set(value.flatMap(item => droppedKeys(item, shape[0], prefix + "[]")))]
      : [];
  }
  if (Array.isArray(value)) return [];
  const fieldsShape = shape as { [field: string]: Shape };
  return Object.entries(value as Record<string, unknown>).flatMap(([key, item]) => {
    const path = prefix ? prefix + "." + key : key;
    return Object.hasOwn(fieldsShape, key) ? droppedKeys(item, fieldsShape[key], path) : [path];
  });
}

// Instagram is the box bot's private source: a row that names it anywhere, in
// a dropped field or a kept one, is not a public record.
const INSTAGRAM = /instagram|\big[-_](?:media|post|reel|shortcode|handle)/i;
// Values that must never reach the bundle. These generic patterns always apply.
// The maintainer-only file scripts/public-leak-patterns.json (the list the dist
// scanner uses, including the internal token list from sync-public-repo.sh) is
// added when present; it is not shipped to the public repo.
const PRIVATE_VALUE: [string, RegExp][] = [
  ["self-email lineage", /self[-_ ]email|source_email_id|idea_ref/i],
  ["private key", /-----BEGIN (?:[\w ]+ )?PRIVATE KEY-----/],
  ["local path", /(?<![\w/])(?:\/Users\/|\/home\/|\/private\/(?:var|tmp)\/|\/tmp\/|~\/|[A-Z]:[\\/](?:Users|Documents)[\\/])/],
  ["email address", /[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b/i],
];
const LEAK_PATTERN_FILE = "scripts/public-leak-patterns.json";
let extraPatterns: { root: string; list: [string, RegExp][] } | null = null;
function maintainerPatterns(repoRoot: string): [string, RegExp][] {
  if (extraPatterns?.root === repoRoot) return extraPatterns.list;
  const file = join(repoRoot, LEAK_PATTERN_FILE);
  const list: [string, RegExp][] = existsSync(file)
    ? Object.entries(JSON.parse(readFileSync(file, "utf8")) as Record<string, string>)
        .filter(([label]) => !label.startsWith("_"))
        .map(([label, pattern]) => [label, new RegExp(pattern, "i")])
    : [];
  extraPatterns = { root: repoRoot, list };
  return list;
}

function walkStrings(value: unknown, visit: (text: string) => void): void {
  if (typeof value === "string") return visit(value);
  if (Array.isArray(value)) return value.forEach(item => walkStrings(item, visit));
  if (value && typeof value === "object") {
    for (const [key, item] of Object.entries(value)) {
      visit(key);
      walkStrings(item, visit);
    }
  }
}

/** Throws when a raw record is Instagram-sourced. Checks every key and value. */
export function assertNotInstagramSourced(raw: unknown, label: string): void {
  walkStrings(raw, text => {
    if (INSTAGRAM.test(text)) throw new Error("Instagram-sourced row is not public: " + label);
  });
}

/** Throws when a projected (about to be published) value carries a private marker. */
export function assertNoPrivateValues(projected: unknown, label: string, repoRoot = REPO_ROOT): void {
  const patterns = [...PRIVATE_VALUE, ...maintainerPatterns(repoRoot)];
  walkStrings(projected, text => {
    for (const [kind, pattern] of patterns) {
      if (pattern.test(text)) throw new Error(`Private value (${kind}) in public record: ${label}`);
    }
  });
}

function checkSignal(id: string, signal: unknown): void {
  const mentions = (signal as { mentions?: { source?: string; type?: string }[] } | null)?.mentions ?? [];
  for (const mention of mentions) {
    if (mention.type !== "newsletter" || !SIGNAL_SOURCES.has(mention.source ?? "")) {
      throw new Error("Unreviewed public signal source for " + id);
    }
  }
}

export type Pins = Record<string, string>;
const defaultPins: Pins = records;
const entityDirs = ["models", "tools", "repos", "mcp-servers", "skills"] as const;

export function isPublicPath(path: string): boolean {
  const [dir, file, ...rest] = path.split("/");
  if ((PUBLIC_FILES as readonly string[]).includes(path)) return true;
  return (PUBLIC_DIRS as readonly string[]).includes(dir) && rest.length === 0
    && /^[A-Za-z0-9][A-Za-z0-9._-]*\.json$/.test(file ?? "");
}

export function publicFiles(dir: string, pins: Pins = defaultPins): string[] {
  if (!(PUBLIC_DIRS as readonly string[]).includes(dir)) return [];
  return Object.keys(pins).filter(path => path.startsWith(dir + "/") && isPublicPath(path))
    .map(path => path.slice(dir.length + 1));
}

export function sha256(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

/**
 * Field projection and content guards for one raw record. Used by the build
 * (after the pin check) and by scripts/public-records.ts before a pin is written.
 */
export function projectPublic(path: string, raw: any, pins: Pins = defaultPins): unknown {
  if (!isPublicPath(path)) throw new Error("Unlisted public path: " + path);
  assertNotInstagramSourced(raw, path);
  const isEntity = (id: unknown) =>
    typeof id === "string" && entityDirs.some(dir => Object.hasOwn(pins, dir + "/" + id + ".json"));
  let projected: unknown;
  if (path === "signals/index.json") {
    const entities = Object.fromEntries(Object.entries(raw.entities ?? {}).map(([id, signal]) => {
      if (!isEntity(id)) throw new Error("Unlisted signal entity: " + id);
      const entry = project(signal, signalShape);
      checkSignal(id, entry);
      return [id, entry];
    }));
    projected = { schema_version: raw.schema_version, generated_at: raw.generated_at, entities };
  } else {
    const dir = path.split("/")[0];
    projected = project(raw, PUBLIC_SHAPES[dir]);
    const row = projected as { id?: string; entity?: string; signals?: unknown };
    if ((entityDirs as readonly string[]).includes(dir)) {
      // The file name is the record's identity: a pinned path cannot smuggle another id.
      if (path !== `${dir}/${row.id}.json`) throw new Error("Record id does not match its pinned path: " + path);
      if (row.signals) checkSignal(row.id ?? path, row.signals);
    }
    if (dir === "events" && !isEntity(row.entity)) {
      throw new Error("Event references an unlisted entity: " + path);
    }
  }
  assertNoPrivateValues(projected, path);
  return projected;
}

export function publicRecord(root: string, path: string, pins: Pins = defaultPins): unknown {
  if (!isPublicPath(path) || !Object.hasOwn(pins, path)) throw new Error("Unlisted public path: " + path);
  const bytes = readFileSync(join(root, path));
  if (sha256(bytes) !== pins[path]) {
    throw new Error("Public record changed; review provenance and fields before updating pin: " + path);
  }
  return projectPublic(path, JSON.parse(bytes.toString("utf8")), pins);
}
