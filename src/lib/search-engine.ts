// Pure client/server search engine for ai-tracker's /api/search.json index.
// Zero DOM globals so every matching, ranking, faceting, URL serialization,
// highlight, and zero-result recovery rule is unit-tested in Vitest and
// shared directly by the browser controller (search-client.ts).

export interface SearchModel {
  kind: "model";
  id: string;
  name: string;
  provider: string;
  context: number | null;
  tags: string[];
  license: string;
  input_price: number | null;
  output_price: number | null;
  released: string | null;
}

export interface SearchTool {
  kind: "tool";
  id: string;
  name: string;
  vendor: string;
  category: string;
  oss: boolean;
  free_tier: boolean;
  tags: string[];
  built_on: string[];
}

export interface SearchRepo {
  kind: "repo";
  id: string;
  name: string;
  full_name: string;
  owner: string;
  category: string;
  language: string | null;
  license: string | null;
  stars: number | null;
  archived: boolean;
  tags: string[];
  pushed_at: string | null;
}

export interface SearchEvent {
  slug: string;
  date: string;
  type: string;
  entity: string;
  entity_name: string | null;
  summary: string;
}

export interface SearchIndex {
  generated_at: string;
  schema_version?: number;
  models: SearchModel[];
  tools: SearchTool[];
  repos: SearchRepo[];
  events: SearchEvent[];
}

export type EntityTab = "all" | "models" | "tools" | "repos" | "events";
export type SortMode = "relevance" | "newest" | "price-asc" | "context-desc" | "stars-desc";
export type LicenseClass = "open" | "proprietary";
export type PriceTier = "free" | "under-1" | "1-to-5" | "over-5";
export type ContextTier = "1m" | "200k" | "under-200k";
export type ToolFlag = "oss" | "free_tier";

export interface SearchFilters {
  providers: string[];
  licenseClasses: LicenseClass[];
  priceTiers: PriceTier[];
  contextTiers: ContextTier[];
  toolFlags: ToolFlag[];
  toolCategories: string[];
  repoLanguages: string[];
  repoCategories: string[];
  eventTypes: string[];
}

export interface SearchState {
  q: string;
  tab: EntityTab;
  sort: SortMode;
  filters: SearchFilters;
}

export type FacetKey = keyof SearchFilters;

export interface FacetOption {
  value: string;
  label: string;
  count: number;
  active: boolean;
}

export interface FacetGroups {
  providers: FacetOption[];
  licenseClasses: FacetOption[];
  priceTiers: FacetOption[];
  contextTiers: FacetOption[];
  toolFlags: FacetOption[];
  toolCategories: FacetOption[];
  repoLanguages: FacetOption[];
  repoCategories: FacetOption[];
  eventTypes: FacetOption[];
}

export interface ScoredItem<T> {
  item: T;
  score: number;
}

export interface RelaxationSuggestion {
  kind: "remove_facet" | "switch_tab" | "clear_filters";
  label: string;
  count: number;
  facetKey?: FacetKey;
  facetValue?: string;
  tab?: EntityTab;
}

export interface ParsedQuery {
  tokens: string[];
  phrase: string;
  tabHint: EntityTab | null;
  providers: string[];
  licenseClasses: LicenseClass[];
  licenseLiterals: string[];
  priceTiers: PriceTier[];
  contextTiers: ContextTier[];
  toolFlags: ToolFlag[];
  categories: string[];
  languages: string[];
  eventTypes: string[];
}

export interface SearchExecutionResult {
  parsed: ParsedQuery;
  effectiveTab: EntityTab;
  models: ScoredItem<SearchModel>[];
  tools: ScoredItem<SearchTool>[];
  repos: ScoredItem<SearchRepo>[];
  events: ScoredItem<SearchEvent>[];
  totalAll: number;
  visibleTotal: number;
  facets: FacetGroups;
  relaxations: RelaxationSuggestion[];
  hasQueryOrFilters: boolean;
}

export const QUICK_SEARCHES = [
  "claude",
  "open weights",
  "agent",
  "1m context",
  "price_change",
  "mcp",
  "coding",
  "is:oss",
] as const;

export function emptyFilters(): SearchFilters {
  return {
    providers: [],
    licenseClasses: [],
    priceTiers: [],
    contextTiers: [],
    toolFlags: [],
    toolCategories: [],
    repoLanguages: [],
    repoCategories: [],
    eventTypes: [],
  };
}

export function defaultState(): SearchState {
  return {
    q: "",
    tab: "all",
    sort: "relevance",
    filters: emptyFilters(),
  };
}

export function cloneFilters(f: SearchFilters): SearchFilters {
  return {
    providers: [...f.providers],
    licenseClasses: [...f.licenseClasses],
    priceTiers: [...f.priceTiers],
    contextTiers: [...f.contextTiers],
    toolFlags: [...f.toolFlags],
    toolCategories: [...f.toolCategories],
    repoLanguages: [...f.repoLanguages],
    repoCategories: [...f.repoCategories],
    eventTypes: [...f.eventTypes],
  };
}

export function countActiveFilters(f: SearchFilters): number {
  return (
    f.providers.length +
    f.licenseClasses.length +
    f.priceTiers.length +
    f.contextTiers.length +
    f.toolFlags.length +
    f.toolCategories.length +
    f.repoLanguages.length +
    f.repoCategories.length +
    f.eventTypes.length
  );
}

export function classifyLicense(license: string | null | undefined): LicenseClass {
  const s = (license ?? "").trim().toLowerCase();
  if (!s || s === "proprietary" || s === "closed" || s === "commercial" || s === "unknown") {
    return "proprietary";
  }
  return "open";
}

export function classifyPriceTier(m: SearchModel): PriceTier | null {
  if (m.input_price === 0 || (m.input_price == null && classifyLicense(m.license) === "open")) {
    return "free";
  }
  if (m.input_price == null) return null;
  if (m.input_price < 1) return "under-1";
  if (m.input_price <= 5) return "1-to-5";
  return "over-5";
}

export function classifyContextTier(context: number | null | undefined): ContextTier | null {
  if (context == null || !Number.isFinite(context) || context <= 0) return null;
  if (context >= 1_000_000) return "1m";
  if (context >= 200_000) return "200k";
  return "under-200k";
}

export function labelForPriceTier(tier: PriceTier): string {
  switch (tier) {
    case "free": return "Free / Open weights";
    case "under-1": return "Under $1 / M in";
    case "1-to-5": return "$1 – $5 / M in";
    case "over-5": return "$5+ / M in";
  }
}

export function labelForContextTier(tier: ContextTier): string {
  switch (tier) {
    case "1m": return "1M+ tokens";
    case "200k": return "200K – 999K";
    case "under-200k": return "Under 200K";
  }
}

export function labelForLicenseClass(lc: LicenseClass): string {
  return lc === "open" ? "Open weights" : "Proprietary";
}

export function labelForToolFlag(flag: ToolFlag): string {
  return flag === "oss" ? "Open source (OSS)" : "Free tier";
}

export function formatEventTypeLabel(type: string): string {
  return type.replaceAll("_", " ");
}

export function formatContextCompact(ctx: number | null | undefined): string {
  if (ctx == null || !Number.isFinite(ctx) || ctx <= 0) return "—";
  if (ctx >= 1_000_000) {
    const m = ctx / 1_000_000;
    return `${Number.isInteger(m) ? m : m.toFixed(1)}M ctx`;
  }
  if (ctx >= 1_000) {
    const k = Math.round(ctx / 1_000);
    return `${k}K ctx`;
  }
  return `${ctx.toLocaleString()} ctx`;
}

export function formatPriceCompact(input: number | null | undefined, output: number | null | undefined): string {
  const fmt = (n: number) => {
    if (n === 0) return "$0";
    if (n < 0.1) return `$${Number(n.toFixed(3))}`;
    if (n < 10) return `$${Number(n.toFixed(2))}`;
    return `$${Number(n.toFixed(1))}`;
  };
  if (input != null && output != null) return `${fmt(input)} / ${fmt(output)} MTok`;
  if (input != null) return `${fmt(input)} in / MTok`;
  if (output != null) return `${fmt(output)} out / MTok`;
  return "—";
}

export function formatStarsCompact(stars: number | null | undefined): string {
  if (stars == null || !Number.isFinite(stars)) return "—";
  if (stars >= 1_000_000) return `${(stars / 1_000_000).toFixed(1)}M`;
  if (stars >= 1_000) return `${(stars / 1_000).toFixed(1)}k`;
  return stars.toLocaleString();
}

export function relativeDateLabel(dateStr: string | null | undefined, nowMs: number = Date.now()): string {
  if (!dateStr) return "";
  const parsed = Date.parse(dateStr.includes("T") ? dateStr : `${dateStr}T12:00:00Z`);
  if (!Number.isFinite(parsed)) return "";
  const days = Math.floor((nowMs - parsed) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "1d ago";
  if (days < 30) return `${days}d ago`;
  if (days < 365) return `${Math.floor(days / 30)}mo ago`;
  return `${Math.floor(days / 365)}y ago`;
}

function tokenizeRaw(raw: string): string[] {
  const out: string[] = [];
  const re = /"([^"]+)"|(\S+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(raw)) !== null) {
    const val = (m[1] ?? m[2] ?? "").trim();
    if (val) out.push(val);
  }
  return out;
}

export function parseQuery(raw: string): ParsedQuery {
  const result: ParsedQuery = {
    tokens: [],
    phrase: "",
    tabHint: null,
    providers: [],
    licenseClasses: [],
    licenseLiterals: [],
    priceTiers: [],
    contextTiers: [],
    toolFlags: [],
    categories: [],
    languages: [],
    eventTypes: [],
  };

  const parts = tokenizeRaw(raw.trim());
  const freeTokens: string[] = [];

  for (const part of parts) {
    const colon = part.indexOf(":");
    if (colon > 0 && colon < part.length - 1) {
      const key = part.slice(0, colon).toLowerCase();
      const val = part.slice(colon + 1).toLowerCase();
      if (key === "type" || key === "kind" || key === "in") {
        if (val === "model" || val === "models") { result.tabHint = "models"; continue; }
        if (val === "tool" || val === "tools") { result.tabHint = "tools"; continue; }
        if (val === "repo" || val === "repos") { result.tabHint = "repos"; continue; }
        if (val === "event" || val === "events") { result.tabHint = "events"; continue; }
      } else if (key === "provider" || key === "vendor") {
        result.providers.push(val);
        continue;
      } else if (key === "lang" || key === "language") {
        result.languages.push(val);
        continue;
      } else if (key === "cat" || key === "category") {
        result.categories.push(val);
        continue;
      } else if (key === "event") {
        result.eventTypes.push(val);
        continue;
      } else if (key === "license") {
        if (val === "open" || val === "open-weights" || val === "oss") result.licenseClasses.push("open");
        else if (val === "proprietary" || val === "closed") result.licenseClasses.push("proprietary");
        else result.licenseLiterals.push(val);
        continue;
      } else if (key === "is") {
        if (val === "oss" || val === "open-source") { result.toolFlags.push("oss"); continue; }
        if (val === "free" || val === "free-tier") { result.toolFlags.push("free_tier"); result.priceTiers.push("free"); continue; }
        if (val === "open" || val === "open-weights") { result.licenseClasses.push("open"); continue; }
        if (val === "proprietary" || val === "closed") { result.licenseClasses.push("proprietary"); continue; }
        if (val === "1m") { result.contextTiers.push("1m"); continue; }
        if (val === "200k") { result.contextTiers.push("200k"); continue; }
      }
    }
    const lower = part.toLowerCase();
    // Friendly shorthand phrases users naturally type without operators
    if (lower === "1m" && parts.some((p) => p.toLowerCase() === "context" || p.toLowerCase() === "ctx")) {
      result.contextTiers.push("1m");
      continue;
    }
    if ((lower === "context" || lower === "ctx") && parts.some((p) => p.toLowerCase() === "1m")) {
      continue;
    }
    freeTokens.push(lower);
  }

  // Handle "open weights" / "open source" friendly phrases cleanly when not quoted
  const joinedFree = freeTokens.join(" ");
  if (joinedFree === "open weights" || joinedFree === "open-weights") {
    result.licenseClasses.push("open");
    result.tokens = [];
    result.phrase = "";
    return result;
  }

  result.tokens = Array.from(new Set(freeTokens));
  result.phrase = freeTokens.join(" ");
  return result;
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function hasWordBoundaryMatch(text: string, token: string): boolean {
  const idx = text.indexOf(token);
  if (idx < 0) return false;
  if (idx === 0) return true;
  const prev = text.charCodeAt(idx - 1);
  // non-alphanumeric separator before match
  const isAlnum = (prev >= 48 && prev <= 57) || (prev >= 97 && prev <= 122);
  return !isAlnum;
}

interface WeightedFields {
  id: string;
  primary: string;
  secondary: string[];
  tags: string[];
  body: string;
}

function scoreEntityTokens(fields: WeightedFields, tokens: string[], phrase: string): number {
  if (tokens.length === 0) return 1;
  const id = fields.id.toLowerCase();
  const primary = fields.primary.toLowerCase();
  const secondary = fields.secondary.map((s) => s.toLowerCase()).filter(Boolean);
  const tags = fields.tags.map((s) => s.toLowerCase()).filter(Boolean);
  const body = fields.body.toLowerCase();

  let score = 0;

  if (phrase.length >= 2) {
    if (primary === phrase || id === phrase) score += 160;
    else if (primary.startsWith(phrase)) score += 75;
    else if (primary.includes(phrase)) score += 45;
  }

  for (const tok of tokens) {
    let tokScore = 0;
    if (primary === tok || id === tok) tokScore = Math.max(tokScore, 120);
    else if (primary.startsWith(tok)) tokScore = Math.max(tokScore, 65);
    else if (hasWordBoundaryMatch(primary, tok)) tokScore = Math.max(tokScore, 45);
    else if (primary.includes(tok)) tokScore = Math.max(tokScore, 30);

    for (const s of secondary) {
      if (s === tok) tokScore = Math.max(tokScore, 28);
      else if (s.startsWith(tok)) tokScore = Math.max(tokScore, 20);
      else if (s.includes(tok)) tokScore = Math.max(tokScore, 14);
    }

    for (const t of tags) {
      if (t === tok) tokScore = Math.max(tokScore, 24);
      else if (t.includes(tok)) tokScore = Math.max(tokScore, 14);
    }

    if (id.includes(tok)) tokScore = Math.max(tokScore, 12);
    if (body && body.includes(tok)) tokScore = Math.max(tokScore, 8);

    // Every token must match somewhere (AND semantics).
    if (tokScore === 0) return 0;
    score += tokScore;
  }

  return score;
}

function modelMatchesFilters(
  m: SearchModel,
  filters: SearchFilters,
  parsed: ParsedQuery,
  omit?: FacetKey,
): boolean {
  const providers = omit === "providers" ? parsed.providers : [...filters.providers, ...parsed.providers];
  if (providers.length > 0 && !providers.includes(m.provider.toLowerCase())) return false;

  const licenses = omit === "licenseClasses" ? parsed.licenseClasses : [...filters.licenseClasses, ...parsed.licenseClasses];
  if (licenses.length > 0 && !licenses.includes(classifyLicense(m.license))) return false;

  if (parsed.licenseLiterals.length > 0) {
    const lic = (m.license ?? "").toLowerCase();
    if (!parsed.licenseLiterals.some((x) => lic.includes(x))) return false;
  }

  const priceTiers = omit === "priceTiers" ? parsed.priceTiers : [...filters.priceTiers, ...parsed.priceTiers];
  if (priceTiers.length > 0) {
    const tier = classifyPriceTier(m);
    if (!tier || !priceTiers.includes(tier)) return false;
  }

  const ctxTiers = omit === "contextTiers" ? parsed.contextTiers : [...filters.contextTiers, ...parsed.contextTiers];
  if (ctxTiers.length > 0) {
    const tier = classifyContextTier(m.context);
    if (!tier || !ctxTiers.includes(tier)) return false;
  }

  // If user explicitly picked tool-only, repo-only, or event-only facets, models should not bleed through in "All"
  const hasExclusiveOtherFacet =
    (omit !== "toolFlags" && filters.toolFlags.length > 0) ||
    (omit !== "toolCategories" && filters.toolCategories.length > 0) ||
    (omit !== "repoLanguages" && filters.repoLanguages.length > 0) ||
    (omit !== "repoCategories" && filters.repoCategories.length > 0) ||
    (omit !== "eventTypes" && filters.eventTypes.length > 0) ||
    parsed.languages.length > 0 ||
    parsed.eventTypes.length > 0 ||
    parsed.categories.length > 0 ||
    (parsed.toolFlags.includes("oss") && parsed.priceTiers.length === 0);

  if (hasExclusiveOtherFacet) return false;
  return true;
}

function toolMatchesFilters(
  t: SearchTool,
  filters: SearchFilters,
  parsed: ParsedQuery,
  omit?: FacetKey,
): boolean {
  const flags = omit === "toolFlags" ? parsed.toolFlags : [...filters.toolFlags, ...parsed.toolFlags];
  if (flags.includes("oss") && !t.oss) return false;
  if (flags.includes("free_tier") && !t.free_tier) return false;

  const cats = omit === "toolCategories" ? parsed.categories : [...filters.toolCategories, ...parsed.categories];
  if (cats.length > 0 && !cats.includes(t.category.toLowerCase())) return false;

  if (parsed.providers.length > 0 && !parsed.providers.some((p) => t.vendor.toLowerCase().includes(p))) return false;

  const hasExclusiveOtherFacet =
    (omit !== "providers" && filters.providers.length > 0) ||
    (omit !== "licenseClasses" && filters.licenseClasses.length > 0) ||
    (omit !== "priceTiers" && filters.priceTiers.length > 0) ||
    (omit !== "contextTiers" && filters.contextTiers.length > 0) ||
    (omit !== "repoLanguages" && filters.repoLanguages.length > 0) ||
    (omit !== "repoCategories" && filters.repoCategories.length > 0) ||
    (omit !== "eventTypes" && filters.eventTypes.length > 0) ||
    parsed.languages.length > 0 ||
    parsed.eventTypes.length > 0 ||
    parsed.licenseClasses.length > 0 ||
    parsed.licenseLiterals.length > 0 ||
    parsed.contextTiers.length > 0;

  if (hasExclusiveOtherFacet) return false;
  return true;
}

function repoMatchesFilters(
  r: SearchRepo,
  filters: SearchFilters,
  parsed: ParsedQuery,
  omit?: FacetKey,
): boolean {
  const langs = omit === "repoLanguages" ? parsed.languages : [...filters.repoLanguages, ...parsed.languages];
  if (langs.length > 0 && !langs.includes((r.language ?? "").toLowerCase())) return false;

  const cats = omit === "repoCategories" ? parsed.categories : [...filters.repoCategories, ...parsed.categories];
  if (cats.length > 0 && !cats.includes(r.category.toLowerCase())) return false;

  if (parsed.licenseLiterals.length > 0) {
    const lic = (r.license ?? "").toLowerCase();
    if (!parsed.licenseLiterals.some((x) => lic.includes(x))) return false;
  }

  // `is:oss` matches repos naturally since tracked repos are open-source
  const hasExclusiveOtherFacet =
    (omit !== "providers" && filters.providers.length > 0) ||
    (omit !== "licenseClasses" && filters.licenseClasses.length > 0) ||
    (omit !== "priceTiers" && filters.priceTiers.length > 0) ||
    (omit !== "contextTiers" && filters.contextTiers.length > 0) ||
    (omit !== "toolFlags" && filters.toolFlags.some((x) => x !== "oss")) ||
    (omit !== "toolCategories" && filters.toolCategories.length > 0) ||
    (omit !== "eventTypes" && filters.eventTypes.length > 0) ||
    parsed.providers.length > 0 ||
    parsed.eventTypes.length > 0 ||
    parsed.licenseClasses.length > 0 ||
    parsed.contextTiers.length > 0;

  if (hasExclusiveOtherFacet) return false;
  return true;
}

function eventMatchesFilters(
  e: SearchEvent,
  filters: SearchFilters,
  parsed: ParsedQuery,
  omit?: FacetKey,
): boolean {
  const types = omit === "eventTypes" ? parsed.eventTypes : [...filters.eventTypes, ...parsed.eventTypes];
  if (types.length > 0 && !types.includes(e.type.toLowerCase())) return false;

  const hasExclusiveOtherFacet =
    (omit !== "providers" && filters.providers.length > 0) ||
    (omit !== "licenseClasses" && filters.licenseClasses.length > 0) ||
    (omit !== "priceTiers" && filters.priceTiers.length > 0) ||
    (omit !== "contextTiers" && filters.contextTiers.length > 0) ||
    (omit !== "toolFlags" && filters.toolFlags.length > 0) ||
    (omit !== "toolCategories" && filters.toolCategories.length > 0) ||
    (omit !== "repoLanguages" && filters.repoLanguages.length > 0) ||
    (omit !== "repoCategories" && filters.repoCategories.length > 0) ||
    parsed.providers.length > 0 ||
    parsed.languages.length > 0 ||
    parsed.categories.length > 0 ||
    parsed.licenseClasses.length > 0 ||
    parsed.licenseLiterals.length > 0 ||
    parsed.contextTiers.length > 0 ||
    parsed.toolFlags.length > 0;

  if (hasExclusiveOtherFacet) return false;
  return true;
}

function scoreModel(m: SearchModel, parsed: ParsedQuery): number {
  const base = scoreEntityTokens(
    {
      id: m.id,
      primary: m.name,
      secondary: [m.provider, m.license],
      tags: m.tags ?? [],
      body: m.context ? `${m.context} ${formatContextCompact(m.context)}` : "",
    },
    parsed.tokens,
    parsed.phrase,
  );
  if (base === 0) return 0;
  return base;
}

function scoreTool(t: SearchTool, parsed: ParsedQuery): number {
  const flags: string[] = [];
  if (t.oss) flags.push("oss", "open-source", "open", "source");
  if (t.free_tier) flags.push("free", "free-tier");
  return scoreEntityTokens(
    {
      id: t.id,
      primary: t.name,
      secondary: [t.vendor, t.category],
      tags: [...(t.tags ?? []), ...flags],
      body: (t.built_on ?? []).join(" "),
    },
    parsed.tokens,
    parsed.phrase,
  );
}

function scoreRepo(r: SearchRepo, parsed: ParsedQuery): number {
  return scoreEntityTokens(
    {
      id: r.id,
      primary: r.full_name,
      secondary: [r.name, r.owner, r.category, r.language ?? "", r.license ?? ""],
      tags: [...(r.tags ?? []), "open", "source", "oss"],
      body: "",
    },
    parsed.tokens,
    parsed.phrase,
  );
}

function scoreEvent(e: SearchEvent, parsed: ParsedQuery, namesById: Map<string, string>): number {
  const entityName = e.entity_name || namesById.get(e.entity) || e.entity;
  return scoreEntityTokens(
    {
      id: e.slug,
      primary: entityName,
      secondary: [e.type, formatEventTypeLabel(e.type), e.entity, e.date],
      tags: [],
      body: e.summary,
    },
    parsed.tokens,
    parsed.phrase,
  );
}

function sortModels(items: ScoredItem<SearchModel>[], sort: SortMode, hasTokens: boolean): ScoredItem<SearchModel>[] {
  return [...items].sort((a, b) => {
    if (sort === "price-asc") {
      const pa = a.item.input_price ?? Number.POSITIVE_INFINITY;
      const pb = b.item.input_price ?? Number.POSITIVE_INFINITY;
      if (pa !== pb) return pa - pb;
    } else if (sort === "context-desc") {
      const ca = a.item.context ?? -1;
      const cb = b.item.context ?? -1;
      if (ca !== cb) return cb - ca;
    } else if (sort === "newest") {
      const cmp = String(b.item.released ?? "").localeCompare(String(a.item.released ?? ""));
      if (cmp !== 0) return cmp;
    } else if (hasTokens && b.score !== a.score) {
      return b.score - a.score;
    }
    const dateCmp = String(b.item.released ?? "").localeCompare(String(a.item.released ?? ""));
    if (dateCmp !== 0) return dateCmp;
    return a.item.name.localeCompare(b.item.name);
  });
}

function sortTools(items: ScoredItem<SearchTool>[], sort: SortMode, hasTokens: boolean): ScoredItem<SearchTool>[] {
  return [...items].sort((a, b) => {
    if (sort === "relevance" && hasTokens && b.score !== a.score) {
      return b.score - a.score;
    }
    const boCmp = (b.item.built_on?.length ?? 0) - (a.item.built_on?.length ?? 0);
    if (boCmp !== 0) return boCmp;
    return a.item.name.localeCompare(b.item.name);
  });
}

function sortRepos(items: ScoredItem<SearchRepo>[], sort: SortMode, hasTokens: boolean): ScoredItem<SearchRepo>[] {
  return [...items].sort((a, b) => {
    if (sort === "stars-desc") {
      const sa = a.item.stars ?? -1;
      const sb = b.item.stars ?? -1;
      if (sa !== sb) return sb - sa;
    } else if (sort === "newest") {
      const cmp = String(b.item.pushed_at ?? "").localeCompare(String(a.item.pushed_at ?? ""));
      if (cmp !== 0) return cmp;
    } else if (hasTokens && b.score !== a.score) {
      return b.score - a.score;
    }
    const starsCmp = (b.item.stars ?? -1) - (a.item.stars ?? -1);
    if (starsCmp !== 0) return starsCmp;
    return String(b.item.pushed_at ?? "").localeCompare(String(a.item.pushed_at ?? ""));
  });
}

function sortEvents(items: ScoredItem<SearchEvent>[], sort: SortMode, hasTokens: boolean): ScoredItem<SearchEvent>[] {
  return [...items].sort((a, b) => {
    if (sort === "relevance" && hasTokens && b.score !== a.score) {
      return b.score - a.score;
    }
    return String(b.item.date ?? "").localeCompare(String(a.item.date ?? ""));
  });
}

function buildOptions(
  counts: Map<string, number>,
  selected: string[],
  labelFn: (v: string) => string = (v) => v,
  fixedOrder?: string[],
): FacetOption[] {
  const keys = fixedOrder
    ? fixedOrder
    : Array.from(new Set([...counts.keys(), ...selected])).sort((a, b) => {
        const ca = counts.get(a) ?? 0;
        const cb = counts.get(b) ?? 0;
        if (cb !== ca) return cb - ca;
        return a.localeCompare(b);
      });

  return keys
    .map((value) => ({
      value,
      label: labelFn(value),
      count: counts.get(value) ?? 0,
      active: selected.includes(value),
    }))
    .filter((o) => o.count > 0 || o.active);
}

export function buildNamesMap(index: SearchIndex): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of index.models) map.set(m.id, m.name);
  for (const t of index.tools) map.set(t.id, t.name);
  for (const r of index.repos) map.set(r.id, r.full_name);
  return map;
}

export function executeSearch(index: SearchIndex, state: SearchState): SearchExecutionResult {
  const parsed = parseQuery(state.q);
  const effectiveTab: EntityTab = state.tab !== "all" ? state.tab : (parsed.tabHint ?? "all");
  const namesById = buildNamesMap(index);
  const hasTokens = parsed.tokens.length > 0;
  const hasQueryOrFilters =
    state.q.trim().length > 0 || countActiveFilters(state.filters) > 0 || state.tab !== "all";

  // Pre-score by query tokens once so disjunctive facet counts stay fast & accurate.
  const queryModels = index.models
    .map((item) => ({ item, score: scoreModel(item, parsed) }))
    .filter((x) => x.score > 0);
  const queryTools = index.tools
    .map((item) => ({ item, score: scoreTool(item, parsed) }))
    .filter((x) => x.score > 0);
  const queryRepos = index.repos
    .map((item) => ({ item, score: scoreRepo(item, parsed) }))
    .filter((x) => x.score > 0);
  const queryEvents = index.events
    .map((item) => ({ item, score: scoreEvent(item, parsed, namesById) }))
    .filter((x) => x.score > 0);

  const models = sortModels(
    queryModels.filter((x) => modelMatchesFilters(x.item, state.filters, parsed)),
    state.sort,
    hasTokens,
  );
  const tools = sortTools(
    queryTools.filter((x) => toolMatchesFilters(x.item, state.filters, parsed)),
    state.sort,
    hasTokens,
  );
  const repos = sortRepos(
    queryRepos.filter((x) => repoMatchesFilters(x.item, state.filters, parsed)),
    state.sort,
    hasTokens,
  );
  const events = sortEvents(
    queryEvents.filter((x) => eventMatchesFilters(x.item, state.filters, parsed)),
    state.sort,
    hasTokens,
  );

  // Disjunctive facet counts: evaluate each facet group while omitting its own selection.
  const providerCounts = new Map<string, number>();
  for (const { item } of queryModels) {
    if (modelMatchesFilters(item, state.filters, parsed, "providers")) {
      const k = item.provider.toLowerCase();
      providerCounts.set(k, (providerCounts.get(k) ?? 0) + 1);
    }
  }

  const licenseCounts = new Map<string, number>();
  for (const { item } of queryModels) {
    if (modelMatchesFilters(item, state.filters, parsed, "licenseClasses")) {
      const k = classifyLicense(item.license);
      licenseCounts.set(k, (licenseCounts.get(k) ?? 0) + 1);
    }
  }

  const priceCounts = new Map<string, number>();
  for (const { item } of queryModels) {
    if (modelMatchesFilters(item, state.filters, parsed, "priceTiers")) {
      const k = classifyPriceTier(item);
      if (k) priceCounts.set(k, (priceCounts.get(k) ?? 0) + 1);
    }
  }

  const ctxCounts = new Map<string, number>();
  for (const { item } of queryModels) {
    if (modelMatchesFilters(item, state.filters, parsed, "contextTiers")) {
      const k = classifyContextTier(item.context);
      if (k) ctxCounts.set(k, (ctxCounts.get(k) ?? 0) + 1);
    }
  }

  const toolFlagCounts = new Map<string, number>();
  for (const { item } of queryTools) {
    if (toolMatchesFilters(item, state.filters, parsed, "toolFlags")) {
      if (item.oss) toolFlagCounts.set("oss", (toolFlagCounts.get("oss") ?? 0) + 1);
      if (item.free_tier) toolFlagCounts.set("free_tier", (toolFlagCounts.get("free_tier") ?? 0) + 1);
    }
  }

  const toolCatCounts = new Map<string, number>();
  for (const { item } of queryTools) {
    if (toolMatchesFilters(item, state.filters, parsed, "toolCategories")) {
      const k = item.category.toLowerCase();
      toolCatCounts.set(k, (toolCatCounts.get(k) ?? 0) + 1);
    }
  }

  const repoLangCounts = new Map<string, number>();
  const repoLangLabels = new Map<string, string>();
  for (const { item } of queryRepos) {
    if (item.language && repoMatchesFilters(item, state.filters, parsed, "repoLanguages")) {
      const k = item.language.toLowerCase();
      repoLangLabels.set(k, item.language);
      repoLangCounts.set(k, (repoLangCounts.get(k) ?? 0) + 1);
    }
  }

  const repoCatCounts = new Map<string, number>();
  for (const { item } of queryRepos) {
    if (repoMatchesFilters(item, state.filters, parsed, "repoCategories")) {
      const k = item.category.toLowerCase();
      repoCatCounts.set(k, (repoCatCounts.get(k) ?? 0) + 1);
    }
  }

  const eventTypeCounts = new Map<string, number>();
  for (const { item } of queryEvents) {
    if (eventMatchesFilters(item, state.filters, parsed, "eventTypes")) {
      const k = item.type.toLowerCase();
      eventTypeCounts.set(k, (eventTypeCounts.get(k) ?? 0) + 1);
    }
  }

  const facets: FacetGroups = {
    providers: buildOptions(providerCounts, state.filters.providers),
    licenseClasses: buildOptions(
      licenseCounts,
      state.filters.licenseClasses,
      (v) => labelForLicenseClass(v as LicenseClass),
      ["open", "proprietary"],
    ),
    priceTiers: buildOptions(
      priceCounts,
      state.filters.priceTiers,
      (v) => labelForPriceTier(v as PriceTier),
      ["free", "under-1", "1-to-5", "over-5"],
    ),
    contextTiers: buildOptions(
      ctxCounts,
      state.filters.contextTiers,
      (v) => labelForContextTier(v as ContextTier),
      ["1m", "200k", "under-200k"],
    ),
    toolFlags: buildOptions(
      toolFlagCounts,
      state.filters.toolFlags,
      (v) => labelForToolFlag(v as ToolFlag),
      ["oss", "free_tier"],
    ),
    toolCategories: buildOptions(toolCatCounts, state.filters.toolCategories),
    repoLanguages: buildOptions(
      repoLangCounts,
      state.filters.repoLanguages,
      (v) => repoLangLabels.get(v) ?? v,
    ),
    repoCategories: buildOptions(repoCatCounts, state.filters.repoCategories),
    eventTypes: buildOptions(eventTypeCounts, state.filters.eventTypes, formatEventTypeLabel),
  };

  const totalAll = models.length + tools.length + repos.length + events.length;
  const visibleTotal =
    effectiveTab === "all"
      ? totalAll
      : effectiveTab === "models"
        ? models.length
        : effectiveTab === "tools"
          ? tools.length
          : effectiveTab === "repos"
            ? repos.length
            : events.length;

  const relaxations: RelaxationSuggestion[] = [];
  if (visibleTotal === 0) {
    // 1. Check sibling tabs if user is scoped to a single tab and other tabs have hits
    if (effectiveTab !== "all" && totalAll > 0) {
      const tabCounts: Array<[EntityTab, string, number]> = [
        ["models", "Models", models.length],
        ["tools", "Tools", tools.length],
        ["repos", "Repos", repos.length],
        ["events", "Events", events.length],
      ];
      for (const [tab, label, count] of tabCounts) {
        if (tab !== effectiveTab && count > 0) {
          relaxations.push({
            kind: "switch_tab",
            label: `Switch to ${label}`,
            count,
            tab,
          });
        }
      }
    }

    // 2. Check removing each individual active filter
    const facetKeys: Array<[FacetKey, string]> = [
      ["providers", "Provider"],
      ["licenseClasses", "License"],
      ["priceTiers", "Price"],
      ["contextTiers", "Context"],
      ["toolFlags", "Tool access"],
      ["toolCategories", "Tool category"],
      ["repoLanguages", "Language"],
      ["repoCategories", "Repo category"],
      ["eventTypes", "Event type"],
    ];
    for (const [key, groupLabel] of facetKeys) {
      for (const val of state.filters[key]) {
        const relaxed = cloneFilters(state.filters);
        (relaxed[key] as string[]) = (relaxed[key] as string[]).filter((x) => x !== val);
        const relaxedCount = countMatchesForTab(queryModels, queryTools, queryRepos, queryEvents, relaxed, parsed, effectiveTab);
        if (relaxedCount > 0) {
          relaxations.push({
            kind: "remove_facet",
            label: `Remove ${groupLabel}: ${friendlyFacetValue(key, val)}`,
            count: relaxedCount,
            facetKey: key,
            facetValue: val,
          });
        }
      }
    }

    // 3. Check clearing all filters while keeping query text
    if (countActiveFilters(state.filters) > 1) {
      const clearedCount = countMatchesForTab(queryModels, queryTools, queryRepos, queryEvents, emptyFilters(), parsed, effectiveTab);
      if (clearedCount > 0) {
        relaxations.push({
          kind: "clear_filters",
          label: "Clear all filters",
          count: clearedCount,
        });
      }
    }
  }

  return {
    parsed,
    effectiveTab,
    models,
    tools,
    repos,
    events,
    totalAll,
    visibleTotal,
    facets,
    relaxations: relaxations.slice(0, 5),
    hasQueryOrFilters,
  };
}

function countMatchesForTab(
  queryModels: ScoredItem<SearchModel>[],
  queryTools: ScoredItem<SearchTool>[],
  queryRepos: ScoredItem<SearchRepo>[],
  queryEvents: ScoredItem<SearchEvent>[],
  filters: SearchFilters,
  parsed: ParsedQuery,
  tab: EntityTab,
): number {
  const m = tab === "all" || tab === "models" ? queryModels.filter((x) => modelMatchesFilters(x.item, filters, parsed)).length : 0;
  const t = tab === "all" || tab === "tools" ? queryTools.filter((x) => toolMatchesFilters(x.item, filters, parsed)).length : 0;
  const r = tab === "all" || tab === "repos" ? queryRepos.filter((x) => repoMatchesFilters(x.item, filters, parsed)).length : 0;
  const e = tab === "all" || tab === "events" ? queryEvents.filter((x) => eventMatchesFilters(x.item, filters, parsed)).length : 0;
  return m + t + r + e;
}

export function friendlyFacetValue(key: FacetKey, value: string): string {
  if (key === "licenseClasses") return labelForLicenseClass(value as LicenseClass);
  if (key === "priceTiers") return labelForPriceTier(value as PriceTier);
  if (key === "contextTiers") return labelForContextTier(value as ContextTier);
  if (key === "toolFlags") return labelForToolFlag(value as ToolFlag);
  if (key === "eventTypes") return formatEventTypeLabel(value);
  return value;
}

export function escapeHtml(s: string): string {
  return String(s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[c] as string));
}

export function highlightTokens(text: string, tokens: string[]): string {
  const str = String(text ?? "");
  const clean = tokens.filter((t) => t.length >= 1).sort((a, b) => b.length - a.length);
  if (clean.length === 0) return escapeHtml(str);
  const re = new RegExp(`(${clean.map(escapeRegExp).join("|")})`, "gi");
  let out = "";
  let last = 0;
  let m: RegExpExecArray | null;
  while ((m = re.exec(str)) !== null) {
    if (m.index > last) out += escapeHtml(str.slice(last, m.index));
    out += `<mark>${escapeHtml(m[0])}</mark>`;
    last = m.index + m[0].length;
    if (m[0].length === 0) break;
  }
  if (last < str.length) out += escapeHtml(str.slice(last));
  return out;
}

const VALID_TABS = new Set<EntityTab>(["all", "models", "tools", "repos", "events"]);
const VALID_SORTS = new Set<SortMode>(["relevance", "newest", "price-asc", "context-desc", "stars-desc"]);
const VALID_LICENSES = new Set<LicenseClass>(["open", "proprietary"]);
const VALID_PRICES = new Set<PriceTier>(["free", "under-1", "1-to-5", "over-5"]);
const VALID_CONTEXTS = new Set<ContextTier>(["1m", "200k", "under-200k"]);
const VALID_TOOL_FLAGS = new Set<ToolFlag>(["oss", "free_tier"]);

function readCsvParam(params: URLSearchParams, name: string): string[] {
  const raw = params.get(name);
  if (!raw) return [];
  return Array.from(new Set(raw.split(",").map((s) => s.trim().toLowerCase()).filter(Boolean)));
}

export function searchParamsToState(params: URLSearchParams): SearchState {
  const state = defaultState();
  state.q = params.get("q") ?? "";

  const tab = (params.get("tab") ?? "all").toLowerCase() as EntityTab;
  if (VALID_TABS.has(tab)) state.tab = tab;

  const sort = (params.get("sort") ?? "relevance").toLowerCase() as SortMode;
  if (VALID_SORTS.has(sort)) state.sort = sort;

  state.filters.providers = readCsvParam(params, "provider");
  state.filters.licenseClasses = readCsvParam(params, "license").filter((x): x is LicenseClass => VALID_LICENSES.has(x as LicenseClass));
  state.filters.priceTiers = readCsvParam(params, "price").filter((x): x is PriceTier => VALID_PRICES.has(x as PriceTier));
  state.filters.contextTiers = readCsvParam(params, "ctx").filter((x): x is ContextTier => VALID_CONTEXTS.has(x as ContextTier));
  state.filters.toolFlags = readCsvParam(params, "access").filter((x): x is ToolFlag => VALID_TOOL_FLAGS.has(x as ToolFlag));
  state.filters.toolCategories = readCsvParam(params, "tcat");
  state.filters.repoLanguages = readCsvParam(params, "lang");
  state.filters.repoCategories = readCsvParam(params, "rcat");
  state.filters.eventTypes = readCsvParam(params, "etype");

  return state;
}

export function stateToSearchParams(state: SearchState): URLSearchParams {
  const params = new URLSearchParams();
  if (state.q.trim()) params.set("q", state.q.trim());
  if (state.tab !== "all") params.set("tab", state.tab);
  if (state.sort !== "relevance") params.set("sort", state.sort);

  const setList = (key: string, vals: string[]) => {
    if (vals.length > 0) params.set(key, vals.join(","));
  };
  setList("provider", state.filters.providers);
  setList("license", state.filters.licenseClasses);
  setList("price", state.filters.priceTiers);
  setList("ctx", state.filters.contextTiers);
  setList("access", state.filters.toolFlags);
  setList("tcat", state.filters.toolCategories);
  setList("lang", state.filters.repoLanguages);
  setList("rcat", state.filters.repoCategories);
  setList("etype", state.filters.eventTypes);

  return params;
}
