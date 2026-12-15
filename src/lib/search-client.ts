// Browser controller for /search. Uses the pure search-engine.ts module for all
// matching, ranking, disjunctive facet counts, URL sync, and zero-result recovery.
// Zero inline event handlers (script-src-attr 'none' safe) and try/catch around
// history.replaceState (opaque-origin CSP sandbox safe).

import { categoryColor } from "./categoryColors.ts";
import { providerColor } from "./providerColors.ts";
import {
  QUICK_SEARCHES,
  buildNamesMap,
  classifyLicense,
  cloneFilters,
  countActiveFilters,
  defaultState,
  emptyFilters,
  escapeHtml,
  executeSearch,
  formatContextCompact,
  formatEventTypeLabel,
  formatPriceCompact,
  formatStarsCompact,
  friendlyFacetValue,
  highlightTokens,
  relativeDateLabel,
  searchParamsToState,
  stateToSearchParams,
  type EntityTab,
  type FacetKey,
  type FacetOption,
  type RelaxationSuggestion,
  type SearchEvent,
  type SearchExecutionResult,
  type SearchIndex,
  type SearchModel,
  type SearchRepo,
  type SearchState,
  type SearchTool,
  type SortMode,
} from "./search-engine.ts";

const ALL_VIEW_PREVIEW_LIMIT = 6;
const SINGLE_TAB_PAGE_SIZE = 50;
const FACET_COLLAPSED_LIMIT = 6;

const TAB_META: Array<{ id: EntityTab; label: string }> = [
  { id: "all", label: "All" },
  { id: "models", label: "Models" },
  { id: "tools", label: "Tools" },
  { id: "repos", label: "Repos" },
  { id: "events", label: "Events" },
];

interface FacetGroupConfig {
  key: FacetKey;
  title: string;
  tabs: EntityTab[];
  colorDot?: "provider";
}

const FACET_CONFIGS: FacetGroupConfig[] = [
  { key: "providers", title: "Model provider", tabs: ["all", "models"], colorDot: "provider" },
  { key: "licenseClasses", title: "Model license", tabs: ["all", "models"] },
  { key: "priceTiers", title: "Input price", tabs: ["all", "models"] },
  { key: "contextTiers", title: "Context window", tabs: ["all", "models"] },
  { key: "toolFlags", title: "Tool access", tabs: ["all", "tools"] },
  { key: "toolCategories", title: "Tool category", tabs: ["tools"] },
  { key: "repoLanguages", title: "Repo language", tabs: ["all", "repos"] },
  { key: "repoCategories", title: "Repo category", tabs: ["repos"] },
  { key: "eventTypes", title: "Event type", tabs: ["all", "events"] },
];

function track(event: string, props: Record<string, unknown>): void {
  try {
    window.aitrack?.(event, props);
  } catch {
    /* analytics never breaks search */
  }
}

function eventPillClass(type: string): string {
  const t = type.toLowerCase();
  if (t === "released" || t === "launched" || t === "ga") return "ep-release";
  if (t.includes("price")) return "ep-price";
  if (t.includes("deprecat") || t.includes("retir") || t.includes("sunset")) return "ep-warn";
  return "ep-neutral";
}

function dedupeEventSummary(summary: string, entityName: string): string {
  const s = (summary ?? "").trim();
  const n = (entityName ?? "").trim();
  if (n && s.toLowerCase().startsWith(n.toLowerCase())) {
    const rest = s.slice(n.length).replace(/^[\s:—–-]+/, "").trim();
    if (rest.length >= 12) return rest.charAt(0).toUpperCase() + rest.slice(1);
  }
  return s;
}

export function initSearchPage(): void {
  const root = document.getElementById("search-app");
  if (!root) return;

  const siteBase = root.dataset.siteBase ?? "";
  const input = document.getElementById("q") as HTMLInputElement | null;
  const clearInputBtn = document.getElementById("q-clear") as HTMLButtonElement | null;
  const tabsEl = document.getElementById("scope-tabs");
  const sortEl = document.getElementById("sort-select") as HTMLSelectElement | null;
  const mobileFilterBtn = document.getElementById("mobile-filters-btn") as HTMLButtonElement | null;
  const facetRail = document.getElementById("facet-rail");
  const statusEl = document.getElementById("status-line");
  const chipsEl = document.getElementById("active-chips");
  const quickBarEl = document.getElementById("quick-searches");
  const resultsEl = document.getElementById("results-body");
  const inventoryEl = document.getElementById("catalog-inventory");

  if (!input || !tabsEl || !sortEl || !facetRail || !statusEl || !chipsEl || !quickBarEl || !resultsEl) {
    return;
  }

  let DATA: SearchIndex | null = null;
  let NAMES = new Map<string, string>();
  let state: SearchState = searchParamsToState(new URLSearchParams(location.search));
  let expandedFacets = new Set<FacetKey>();
  let showAllSingleTab = false;
  let mobileFiltersOpen = false;
  let selectedIndex = -1;
  let lastResult: SearchExecutionResult | null = null;

  input.value = state.q;
  sortEl.value = state.sort;

  function syncUrl(): void {
    const url = new URL(location.href);
    const nextParams = stateToSearchParams(state);
    url.search = nextParams.toString();
    try {
      history.replaceState({}, "", url);
    } catch {
      /* opaque-origin CSP sandbox disallows history.replaceState */
    }
  }

  function updateClearButton(): void {
    if (!clearInputBtn) return;
    clearInputBtn.hidden = input!.value.length === 0;
  }

  function syncSortOptions(effectiveTab: EntityTab): void {
    const opts = Array.from(sortEl!.options);
    for (const opt of opts) {
      const v = opt.value as SortMode;
      const disabled =
        (v === "price-asc" && effectiveTab !== "all" && effectiveTab !== "models") ||
        (v === "context-desc" && effectiveTab !== "all" && effectiveTab !== "models") ||
        (v === "stars-desc" && effectiveTab !== "all" && effectiveTab !== "repos");
      opt.disabled = disabled;
    }
    const currentOpt = opts.find((o) => o.value === state.sort);
    if (currentOpt?.disabled) {
      state.sort = "relevance";
    }
    sortEl!.value = state.sort;
  }

  function renderTabs(res: SearchExecutionResult): void {
    const countMap: Record<EntityTab, number> = {
      all: res.totalAll,
      models: res.models.length,
      tools: res.tools.length,
      repos: res.repos.length,
      events: res.events.length,
    };
    tabsEl!.innerHTML = TAB_META.map((t) => {
      const active = res.effectiveTab === t.id;
      const count = countMap[t.id];
      return `<button type="button" role="tab" class="scope-tab${active ? " is-active" : ""}" data-tab="${t.id}" aria-selected="${active ? "true" : "false"}">` +
        `<span>${t.label}</span><span class="tab-count">${count.toLocaleString()}</span></button>`;
    }).join("");
  }

  function renderFacetRail(res: SearchExecutionResult): void {
    const activeCount = countActiveFilters(state.filters);
    if (mobileFilterBtn) {
      mobileFilterBtn.textContent = activeCount > 0 ? `Filters (${activeCount})` : "Filters";
      mobileFilterBtn.setAttribute("aria-expanded", mobileFiltersOpen ? "true" : "false");
    }
    facetRail!.classList.toggle("is-open", mobileFiltersOpen);

    const visibleGroups = FACET_CONFIGS.filter((cfg) => {
      if (!cfg.tabs.includes(res.effectiveTab)) return false;
      const options = res.facets[cfg.key];
      return options.length > 0;
    });

    const groupsHtml = visibleGroups.map((cfg) => {
      const options: FacetOption[] = res.facets[cfg.key];
      const expanded = expandedFacets.has(cfg.key);
      const shown = expanded ? options : options.slice(0, FACET_COLLAPSED_LIMIT);
      const hiddenCount = options.length - shown.length;

      const itemsHtml = shown.map((opt) => {
        const dot = cfg.colorDot === "provider"
          ? `<span class="facet-dot" style="background:${escapeHtml(providerColor(opt.value))}" aria-hidden="true"></span>`
          : "";
        return `<button type="button" class="facet-opt${opt.active ? " is-active" : ""}" data-facet-key="${cfg.key}" data-facet-val="${escapeHtml(opt.value)}" aria-pressed="${opt.active ? "true" : "false"}">` +
          `<span class="facet-check" aria-hidden="true">${opt.active ? "✓" : ""}</span>` +
          `${dot}<span class="facet-label">${escapeHtml(opt.label)}</span>` +
          `<span class="facet-count">${opt.count}</span></button>`;
      }).join("");

      const toggleMore = hiddenCount > 0
        ? `<button type="button" class="facet-more" data-expand-facet="${cfg.key}">Show ${hiddenCount} more</button>`
        : (expanded && options.length > FACET_COLLAPSED_LIMIT
            ? `<button type="button" class="facet-more" data-expand-facet="${cfg.key}">Show less</button>`
            : "");

      return `<details class="facet-group" open>` +
        `<summary>${escapeHtml(cfg.title)}</summary>` +
        `<div class="facet-list">${itemsHtml}</div>${toggleMore}</details>`;
    }).join("");

    facetRail!.innerHTML =
      `<div class="facet-rail-head">` +
        `<span class="facet-rail-title">Filters${activeCount > 0 ? ` <span class="facet-badge">${activeCount}</span>` : ""}</span>` +
        (activeCount > 0 ? `<button type="button" class="facet-reset" data-action="clear-filters">Reset</button>` : "") +
      `</div>` +
      (groupsHtml || `<p class="facet-empty">No filters available for this view.</p>`);
  }

  function renderActiveChips(): void {
    const chips: Array<{ key: FacetKey; val: string; label: string }> = [];
    const groups: Array<[FacetKey, string]> = [
      ["providers", "Provider"],
      ["licenseClasses", "License"],
      ["priceTiers", "Price"],
      ["contextTiers", "Context"],
      ["toolFlags", "Access"],
      ["toolCategories", "Tool"],
      ["repoLanguages", "Language"],
      ["repoCategories", "Repo"],
      ["eventTypes", "Event"],
    ];
    for (const [key, prefix] of groups) {
      for (const val of state.filters[key]) {
        chips.push({ key, val, label: `${prefix}: ${friendlyFacetValue(key, val)}` });
      }
    }
    if (chips.length === 0) {
      chipsEl!.hidden = true;
      chipsEl!.innerHTML = "";
      return;
    }
    chipsEl!.hidden = false;
    chipsEl!.innerHTML =
      chips.map((c) =>
        `<button type="button" class="filter-chip" data-remove-key="${c.key}" data-remove-val="${escapeHtml(c.val)}">` +
        `<span>${escapeHtml(c.label)}</span><span class="chip-x" aria-hidden="true">×</span></button>`,
      ).join("") +
      `<button type="button" class="chips-clear" data-action="clear-filters">Clear all</button>`;
  }

  function renderQuickSearches(res: SearchExecutionResult): void {
    if (res.hasQueryOrFilters) {
      quickBarEl!.hidden = true;
      quickBarEl!.innerHTML = "";
      return;
    }
    quickBarEl!.hidden = false;
    quickBarEl!.innerHTML =
      `<span class="quick-label">Try:</span>` +
      QUICK_SEARCHES.map((term) =>
        `<button type="button" class="quick-chip" data-quick-query="${escapeHtml(term)}">${escapeHtml(term)}</button>`,
      ).join("");
  }

  function renderModelRow(m: SearchModel, tokens: string[], rank: number): string {
    const dot = providerColor(m.provider);
    const licClass = classifyLicense(m.license);
    const licBadge = licClass === "open"
      ? `<span class="meta-pill pill-open">${escapeHtml(m.license)}</span>`
      : `<span class="meta-pill pill-muted">${escapeHtml(m.license)}</span>`;
    const tags = (m.tags ?? []).slice(0, 4).map((t) => `<span class="tag-pill">${highlightTokens(t, tokens)}</span>`).join("");
    const price = formatPriceCompact(m.input_price, m.output_price);
    const ctx = formatContextCompact(m.context);
    const href = `${siteBase}/models/${escapeHtml(m.id)}`;
    const compareHref = `${siteBase}/compare?models=${encodeURIComponent(m.id)}`;

    return `<article class="result-row" data-kind="model" data-rank="${rank}">` +
      `<div class="row-main">` +
        `<div class="row-title-line">` +
          `<span class="entity-dot" style="background:${escapeHtml(dot)}" aria-hidden="true"></span>` +
          `<a class="row-title" href="${href}" data-result-link="model">${highlightTokens(m.name, tokens)}</a>` +
          `<span class="kind-badge kind-model">Model</span>` +
        `</div>` +
        `<div class="row-meta-line">` +
          `<span class="row-provider">${highlightTokens(m.provider, tokens)}</span>` +
          licBadge +
          tags +
        `</div>` +
      `</div>` +
      `<div class="row-metrics">` +
        `<div class="metric metric-price"><span class="metric-val">${escapeHtml(price)}</span><span class="metric-sub">in / out</span></div>` +
        `<div class="metric metric-ctx"><span class="metric-val">${escapeHtml(ctx)}</span><span class="metric-sub">context</span></div>` +
        `<div class="metric metric-date"><span class="metric-val">${escapeHtml(m.released ?? "—")}</span><span class="metric-sub">released</span></div>` +
        `<a class="row-action" href="${compareHref}" data-result-link="compare" title="Compare ${escapeHtml(m.name)}">Compare →</a>` +
      `</div>` +
    `</article>`;
  }

  function renderToolRow(t: SearchTool, tokens: string[], rank: number): string {
    const dot = categoryColor(t.category);
    const tags = (t.tags ?? []).slice(0, 4).map((tg) => `<span class="tag-pill">${highlightTokens(tg, tokens)}</span>`).join("");
    const href = `${siteBase}/tools/${escapeHtml(t.id)}`;
    const builtCount = t.built_on?.length ?? 0;

    return `<article class="result-row" data-kind="tool" data-rank="${rank}">` +
      `<div class="row-main">` +
        `<div class="row-title-line">` +
          `<span class="entity-dot" style="background:${escapeHtml(dot)}" aria-hidden="true"></span>` +
          `<a class="row-title" href="${href}" data-result-link="tool">${highlightTokens(t.name, tokens)}</a>` +
          `<span class="kind-badge kind-tool">Tool</span>` +
        `</div>` +
        `<div class="row-meta-line">` +
          `<span class="row-provider">${highlightTokens(t.vendor, tokens)}</span>` +
          `<span class="meta-pill pill-muted">${highlightTokens(t.category, tokens)}</span>` +
          tags +
        `</div>` +
      `</div>` +
      `<div class="row-metrics">` +
        (t.oss ? `<span class="flag-pill flag-oss">OSS</span>` : "") +
        (t.free_tier ? `<span class="flag-pill flag-free">Free tier</span>` : "") +
        (builtCount > 0 ? `<div class="metric"><span class="metric-val">${builtCount} ${builtCount === 1 ? "model" : "models"}</span><span class="metric-sub">built on</span></div>` : "") +
      `</div>` +
    `</article>`;
  }

  function renderRepoRow(r: SearchRepo, tokens: string[], rank: number): string {
    const tags = (r.tags ?? []).slice(0, 4).map((tg) => `<span class="tag-pill">${highlightTokens(tg, tokens)}</span>`).join("");
    const href = `${siteBase}/repos/${escapeHtml(r.id)}`;
    const stars = formatStarsCompact(r.stars);
    const pushedDate = r.pushed_at ? r.pushed_at.slice(0, 10) : "";
    const pushedRel = pushedDate ? relativeDateLabel(pushedDate) : "";

    return `<article class="result-row" data-kind="repo" data-rank="${rank}">` +
      `<div class="row-main">` +
        `<div class="row-title-line">` +
          `<a class="row-title" href="${href}" data-result-link="repo">${highlightTokens(r.full_name, tokens)}</a>` +
          `<span class="kind-badge kind-repo">Repo</span>` +
          (r.archived ? `<span class="meta-pill pill-warn">Archived</span>` : "") +
        `</div>` +
        `<div class="row-meta-line">` +
          `<span class="meta-pill pill-muted">${highlightTokens(r.category, tokens)}</span>` +
          (r.license ? `<span class="meta-pill pill-open">${escapeHtml(r.license)}</span>` : "") +
          tags +
        `</div>` +
      `</div>` +
      `<div class="row-metrics">` +
        `<div class="metric metric-stars-col"><span class="metric-val metric-stars">★ ${escapeHtml(stars)}</span><span class="metric-sub">stars</span></div>` +
        `<div class="metric metric-lang"><span class="metric-val">${r.language ? highlightTokens(r.language, tokens) : "—"}</span><span class="metric-sub">language</span></div>` +
        `<div class="metric metric-date"><span class="metric-val" title="${escapeHtml(pushedDate)}">${escapeHtml(pushedRel || pushedDate || "—")}</span><span class="metric-sub">pushed</span></div>` +
      `</div>` +
    `</article>`;
  }

  function renderEventRow(e: SearchEvent, tokens: string[], rank: number): string {
    const entityName = e.entity_name || NAMES.get(e.entity) || e.entity;
    const slug = e.slug || `${e.date}__${e.entity}__${e.type}`;
    const href = `${siteBase}/events/${escapeHtml(slug)}`;
    const summary = dedupeEventSummary(e.summary, entityName);
    const rel = relativeDateLabel(e.date);

    return `<article class="result-row result-row-event" data-kind="event" data-rank="${rank}">` +
      `<div class="row-main">` +
        `<div class="row-title-line">` +
          `<span class="event-pill ${eventPillClass(e.type)}">${highlightTokens(formatEventTypeLabel(e.type), tokens)}</span>` +
          `<a class="row-title" href="${href}" data-result-link="event">${highlightTokens(entityName, tokens)}</a>` +
        `</div>` +
        `<p class="event-summary">${highlightTokens(summary, tokens)}</p>` +
      `</div>` +
      `<div class="row-metrics">` +
        `<div class="metric metric-date"><span class="metric-val">${escapeHtml(e.date)}</span><span class="metric-sub">${escapeHtml(rel)}</span></div>` +
      `</div>` +
    `</article>`;
  }

  function renderBucketSection(
    tab: Exclude<EntityTab, "all">,
    title: string,
    totalCount: number,
    rowsHtml: string,
    isAllView: boolean,
    shownCount: number,
  ): string {
    if (totalCount === 0) return "";
    const viewAllBtn = isAllView && totalCount > shownCount
      ? `<button type="button" class="bucket-more-btn" data-switch-tab="${tab}">View all ${totalCount.toLocaleString()} ${tab} →</button>`
      : "";
    const showAllPagination = !isAllView && totalCount > shownCount
      ? `<div class="bucket-footer"><button type="button" class="show-more-rows" data-action="show-all-rows">Show all ${totalCount.toLocaleString()} results</button></div>`
      : "";

    return `<section class="bucket-card" aria-label="${escapeHtml(title)}">` +
      `<header class="bucket-head">` +
        `<div class="bucket-title-group"><h2>${escapeHtml(title)}</h2><span class="bucket-count">${totalCount.toLocaleString()}</span></div>` +
        viewAllBtn +
      `</header>` +
      `<div class="bucket-rows">${rowsHtml}</div>` +
      showAllPagination +
    `</section>`;
  }

  function renderZeroState(res: SearchExecutionResult): string {
    const qLabel = state.q.trim() ? ` for “${escapeHtml(state.q.trim())}”` : "";
    const relaxHtml = res.relaxations.length > 0
      ? `<div class="zero-actions">` +
          res.relaxations.map((r: RelaxationSuggestion) => {
            if (r.kind === "switch_tab" && r.tab) {
              return `<button type="button" class="relax-btn" data-relax="switch-tab" data-tab="${r.tab}">${escapeHtml(r.label)} <span class="relax-n">${r.count}</span></button>`;
            }
            if (r.kind === "remove_facet" && r.facetKey && r.facetValue) {
              return `<button type="button" class="relax-btn" data-relax="remove-facet" data-facet-key="${r.facetKey}" data-facet-val="${escapeHtml(r.facetValue)}">${escapeHtml(r.label)} <span class="relax-n">${r.count}</span></button>`;
            }
            return `<button type="button" class="relax-btn" data-relax="clear-filters">${escapeHtml(r.label)} <span class="relax-n">${r.count}</span></button>`;
          }).join("") +
        `</div>`
      : "";

    const quickHtml = `<div class="zero-suggestions">` +
      `<span class="quick-label">Try searching:</span>` +
      QUICK_SEARCHES.slice(0, 6).map((term) =>
        `<button type="button" class="quick-chip" data-quick-query="${escapeHtml(term)}" data-from-zero="1">${escapeHtml(term)}</button>`,
      ).join("") +
    `</div>`;

    return `<section class="zero-card" role="status">` +
      `<h2>No matches${qLabel}</h2>` +
      `<p>No entries matched your current search and filter combination.</p>` +
      relaxHtml +
      `<div class="zero-reset-row">` +
        `<button type="button" class="button" data-action="reset-everything">Reset search &amp; filters</button>` +
      `</div>` +
      quickHtml +
    `</section>`;
  }

  function renderResults(res: SearchExecutionResult): void {
    const tokens = res.parsed.tokens;
    const isAllView = res.effectiveTab === "all";
    const limit = isAllView ? ALL_VIEW_PREVIEW_LIMIT : (showAllSingleTab ? 500 : SINGLE_TAB_PAGE_SIZE);

    if (res.hasQueryOrFilters) {
      const qPart = state.q.trim() ? ` for “${state.q.trim()}”` : "";
      const scopePart = isAllView ? "" : ` in ${res.effectiveTab}`;
      statusEl!.textContent = `${res.visibleTotal.toLocaleString()} ${res.visibleTotal === 1 ? "match" : "matches"}${qPart}${scopePart}`;
    } else {
      statusEl!.textContent = `Browsing ${res.totalAll.toLocaleString()} tracked entries — filter on the left or start typing above`;
    }

    if (res.visibleTotal === 0) {
      resultsEl!.innerHTML = renderZeroState(res);
      selectedIndex = -1;
      return;
    }

    let sections = "";
    if (isAllView || res.effectiveTab === "models") {
      const slice = res.models.slice(0, limit);
      sections += renderBucketSection(
        "models",
        res.hasQueryOrFilters ? "Models" : "Latest models",
        res.models.length,
        slice.map((x, i) => renderModelRow(x.item, tokens, i + 1)).join(""),
        isAllView,
        slice.length,
      );
    }
    if (isAllView || res.effectiveTab === "repos") {
      const slice = res.repos.slice(0, limit);
      sections += renderBucketSection(
        "repos",
        res.hasQueryOrFilters ? "Repos" : "Top tracked repos",
        res.repos.length,
        slice.map((x, i) => renderRepoRow(x.item, tokens, i + 1)).join(""),
        isAllView,
        slice.length,
      );
    }
    if (isAllView || res.effectiveTab === "tools") {
      const slice = res.tools.slice(0, limit);
      sections += renderBucketSection(
        "tools",
        res.hasQueryOrFilters ? "Tools" : "Tracked tools",
        res.tools.length,
        slice.map((x, i) => renderToolRow(x.item, tokens, i + 1)).join(""),
        isAllView,
        slice.length,
      );
    }
    if (isAllView || res.effectiveTab === "events") {
      const slice = res.events.slice(0, limit);
      sections += renderBucketSection(
        "events",
        res.hasQueryOrFilters ? "Events" : "Latest changes",
        res.events.length,
        slice.map((x, i) => renderEventRow(x.item, tokens, i + 1)).join(""),
        isAllView,
        slice.length,
      );
    }

    resultsEl!.innerHTML = sections;
    selectedIndex = -1;
  }

  function updateRowSelection(nextIdx: number): void {
    const rows = Array.from(resultsEl!.querySelectorAll<HTMLElement>(".result-row"));
    if (rows.length === 0) {
      selectedIndex = -1;
      return;
    }
    for (const r of rows) r.classList.remove("is-selected");
    if (nextIdx < 0) {
      selectedIndex = -1;
      return;
    }
    const clamped = Math.max(0, Math.min(rows.length - 1, nextIdx));
    selectedIndex = clamped;
    const row = rows[clamped];
    row.classList.add("is-selected");
    row.scrollIntoView({ block: "nearest" });
  }

  function render(): void {
    if (!DATA) return;
    updateClearButton();
    const res = executeSearch(DATA, state);
    lastResult = res;
    syncSortOptions(res.effectiveTab);
    renderTabs(res);
    renderFacetRail(res);
    renderActiveChips();
    renderQuickSearches(res);
    renderResults(res);
  }

  function commitAndRender(): void {
    syncUrl();
    render();
  }

  function toggleFacet(key: FacetKey, val: string): void {
    const next = cloneFilters(state.filters);
    const arr = next[key] as string[];
    const idx = arr.indexOf(val);
    if (idx >= 0) arr.splice(idx, 1);
    else arr.push(val);
    state.filters = next;
    showAllSingleTab = false;
    commitAndRender();
    track("search_filter_change", {
      action: "facet",
      facet: key,
      results: lastResult?.visibleTotal ?? 0,
    });
  }

  // ---- Input & debounce -------------------------------------------------------
  let renderTimer: ReturnType<typeof setTimeout> | null = null;
  let trackTimer: ReturnType<typeof setTimeout> | null = null;

  input.addEventListener("input", () => {
    state.q = input.value;
    showAllSingleTab = false;
    updateClearButton();
    if (renderTimer) clearTimeout(renderTimer);
    renderTimer = setTimeout(() => commitAndRender(), 60);

    if (trackTimer) clearTimeout(trackTimer);
    trackTimer = setTimeout(() => {
      const trimmed = state.q.trim();
      if (trimmed.length >= 2 && lastResult) {
        track("search_query", {
          len: trimmed.length,
          results: lastResult.visibleTotal,
          zero: lastResult.visibleTotal === 0,
          tab: lastResult.effectiveTab,
          filters: countActiveFilters(state.filters),
        });
      }
    }, 900);
  });

  if (clearInputBtn) {
    clearInputBtn.addEventListener("click", () => {
      state.q = "";
      input.value = "";
      showAllSingleTab = false;
      commitAndRender();
      input.focus();
      track("search_filter_change", { action: "clear", facet: "query", results: lastResult?.visibleTotal ?? 0 });
    });
  }

  // ---- Tabs, Sort, Mobile Filter Drawer ---------------------------------------
  tabsEl.addEventListener("click", (e) => {
    const btn = (e.target as HTMLElement | null)?.closest<HTMLButtonElement>("[data-tab]");
    if (!btn) return;
    const nextTab = btn.dataset.tab as EntityTab;
    if (nextTab === state.tab) return;
    state.tab = nextTab;
    showAllSingleTab = false;
    commitAndRender();
    track("search_filter_change", { action: "tab", facet: nextTab, results: lastResult?.visibleTotal ?? 0 });
  });

  sortEl.addEventListener("change", () => {
    state.sort = sortEl.value as SortMode;
    showAllSingleTab = false;
    commitAndRender();
    track("search_filter_change", { action: "sort", facet: state.sort, results: lastResult?.visibleTotal ?? 0 });
  });

  if (mobileFilterBtn) {
    mobileFilterBtn.addEventListener("click", () => {
      mobileFiltersOpen = !mobileFiltersOpen;
      facetRail.classList.toggle("is-open", mobileFiltersOpen);
      mobileFilterBtn.setAttribute("aria-expanded", mobileFiltersOpen ? "true" : "false");
    });
  }

  // ---- Delegated Clicks: Facets, Chips, Quick Queries, Results, Zero Recovery -
  root.addEventListener("click", (e) => {
    const target = e.target as HTMLElement | null;
    if (!target) return;

    const facetBtn = target.closest<HTMLButtonElement>("[data-facet-key][data-facet-val]");
    if (facetBtn && !facetBtn.dataset.relax) {
      toggleFacet(facetBtn.dataset.facetKey as FacetKey, facetBtn.dataset.facetVal!);
      return;
    }

    const expandBtn = target.closest<HTMLButtonElement>("[data-expand-facet]");
    if (expandBtn) {
      const k = expandBtn.dataset.expandFacet as FacetKey;
      if (expandedFacets.has(k)) expandedFacets.delete(k);
      else expandedFacets.add(k);
      render();
      return;
    }

    const chipBtn = target.closest<HTMLButtonElement>("[data-remove-key][data-remove-val]");
    if (chipBtn) {
      toggleFacet(chipBtn.dataset.removeKey as FacetKey, chipBtn.dataset.removeVal!);
      return;
    }

    const clearFiltersBtn = target.closest<HTMLButtonElement>('[data-action="clear-filters"]');
    if (clearFiltersBtn) {
      state.filters = emptyFilters();
      showAllSingleTab = false;
      commitAndRender();
      track("search_filter_change", { action: "clear", facet: "all", results: lastResult?.visibleTotal ?? 0 });
      return;
    }

    const resetAllBtn = target.closest<HTMLButtonElement>('[data-action="reset-everything"]');
    if (resetAllBtn) {
      state = defaultState();
      input.value = "";
      showAllSingleTab = false;
      commitAndRender();
      input.focus();
      track("search_zero_recovery", { action: "clear_all" });
      return;
    }

    const switchTabBtn = target.closest<HTMLButtonElement>("[data-switch-tab]");
    if (switchTabBtn) {
      state.tab = switchTabBtn.dataset.switchTab as EntityTab;
      showAllSingleTab = false;
      commitAndRender();
      track("search_filter_change", { action: "tab", facet: state.tab, results: lastResult?.visibleTotal ?? 0 });
      return;
    }

    const showAllBtn = target.closest<HTMLButtonElement>('[data-action="show-all-rows"]');
    if (showAllBtn) {
      showAllSingleTab = true;
      render();
      return;
    }

    const quickBtn = target.closest<HTMLButtonElement>("[data-quick-query]");
    if (quickBtn) {
      const q = quickBtn.dataset.quickQuery ?? "";
      const fromZero = quickBtn.dataset.fromZero === "1";
      state.q = q;
      if (fromZero) state.filters = emptyFilters();
      input.value = q;
      showAllSingleTab = false;
      commitAndRender();
      track(fromZero ? "search_zero_recovery" : "search_filter_change", {
        action: "quick_query",
        facet: "quick",
        results: lastResult?.visibleTotal ?? 0,
      });
      return;
    }

    const relaxBtn = target.closest<HTMLButtonElement>("[data-relax]");
    if (relaxBtn) {
      const mode = relaxBtn.dataset.relax;
      if (mode === "switch-tab" && relaxBtn.dataset.tab) {
        state.tab = relaxBtn.dataset.tab as EntityTab;
        commitAndRender();
        track("search_zero_recovery", { action: "switch_tab" });
      } else if (mode === "remove-facet" && relaxBtn.dataset.facetKey && relaxBtn.dataset.facetVal) {
        toggleFacet(relaxBtn.dataset.facetKey as FacetKey, relaxBtn.dataset.facetVal);
        track("search_zero_recovery", { action: "relax_facet" });
      } else if (mode === "clear-filters") {
        state.filters = emptyFilters();
        commitAndRender();
        track("search_zero_recovery", { action: "clear_all" });
      }
      return;
    }

    const resultLink = target.closest<HTMLAnchorElement>("[data-result-link]");
    if (resultLink) {
      const row = resultLink.closest<HTMLElement>(".result-row");
      track("search_result_click", {
        kind: resultLink.dataset.resultLink || row?.dataset.kind || "unknown",
        rank: Number(row?.dataset.rank || 0),
        tab: lastResult?.effectiveTab ?? state.tab,
        has_query: state.q.trim().length > 0,
        has_filters: countActiveFilters(state.filters) > 0,
      });
    }
  });

  // ---- Keyboard navigation (ArrowDown / ArrowUp / Enter / Escape) -------------
  document.addEventListener("keydown", (e) => {
    const active = document.activeElement;
    const isSelect = active?.tagName === "SELECT";
    if (isSelect) return;

    if (e.key === "ArrowDown") {
      const rows = resultsEl.querySelectorAll(".result-row");
      if (rows.length === 0) return;
      e.preventDefault();
      updateRowSelection(selectedIndex + 1);
    } else if (e.key === "ArrowUp") {
      if (selectedIndex <= 0) {
        updateRowSelection(-1);
        input.focus();
        return;
      }
      e.preventDefault();
      updateRowSelection(selectedIndex - 1);
    } else if (e.key === "Enter" && selectedIndex >= 0) {
      const rows = Array.from(resultsEl.querySelectorAll<HTMLElement>(".result-row"));
      const link = rows[selectedIndex]?.querySelector<HTMLAnchorElement>("a.row-title");
      if (link) {
        e.preventDefault();
        link.click();
      }
    } else if (e.key === "Escape") {
      if (selectedIndex >= 0) {
        updateRowSelection(-1);
      } else if (active === input && input.value) {
        state.q = "";
        input.value = "";
        commitAndRender();
      }
    }
  });

  // ---- Fetch /api/search.json -------------------------------------------------
  fetch(`${siteBase}/api/search.json`)
    .then((r) => {
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return r.json() as Promise<SearchIndex>;
    })
    .then((data) => {
      DATA = data;
      NAMES = buildNamesMap(data);
      if (inventoryEl) {
        inventoryEl.textContent =
          `${data.models.length} models · ${data.tools.length} tools · ${data.repos.length} repos · ${data.events.length} events`;
      }
      render();
    })
    .catch((err: Error) => {
      statusEl.textContent = `Failed to load catalog index: ${err.message}`;
    });
}
