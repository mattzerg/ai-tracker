# ai-tracker — Agent Guide

`AGENTS.md` is the canonical, provider-neutral repository guide. `CLAUDE.md` is a filesystem symlink to `AGENTS.md` — edit `AGENTS.md` only and never create a duplicate instruction body.

## Overview

`ai-tracker` is an open-data, machine-readable directory and changelog for AI models, tools, and developer repositories (built with Astro static output, Zod schemas, a Cloudflare Worker for `/submit` and `/upvote`, and a companion `mcp-server/` package).

This repository (`ai-tracker-standalone-github`) is the **public standalone distribution**. Private maintainer inputs (`data/intake-candidates/`, `data/repo-candidates/`, `data/concord-summary.json`, and `scripts/public-leak-patterns.json`) live only in the private monorepo and are excluded from this tree.

## Directory Layout

- `data/models/` — canonical model JSON records (`<provider>__<id>.json`)
- `data/tools/` — canonical tool JSON records (`<slug>.json`)
- `data/repos/` — canonical developer repo JSON records (`github__<owner>_<repo>.json`)
- `data/events/` — append-only timeline events (`<YYYY-MM-DD>__<entity>__<type>.json`)
- `data/signals/index.json` & `data/influencers.json` — public-safe aggregate signal & influencer indexes
- `schemas/` — Zod schemas (`model.ts`, `tool.ts`, `repo.ts`, `event.ts`, `signals.ts`, `candidate-intake.ts`)
- `scripts/` — verification (`verify-refs.ts`, `verify-sources.ts`, `verify-headers.ts`, `verify-quality.ts`, `smoke.ts`, `check-links.ts`), `public-records.ts`, and `ingest/` sources
- `src/` — Astro pages, JSON/Markdown entity twins, OG image generators, search/quality/public-catalog libraries
- `worker/` — Cloudflare Worker (`wrangler.toml`, KV-backed `/submit`, `/upvote`, `/votes`)
- `mcp-server/` — `ai-tracker-mcp` stdio MCP server package

## Canonical Verification Commands

Run all local checks from the repo root before committing:

```bash
pnpm test              # Vitest unit/schema/worker/public-catalog suite
pnpm typecheck         # astro check && tsc --noEmit
pnpm verify:all        # verify:refs && verify:sources && verify:headers && verify:quality
pnpm verify:health     # typecheck && astro build && smoke && check:links
pnpm public:records               # confirm all data/ files match src/lib/public-records.json SHA-256 pins
```

Other common local tasks:

```bash
pnpm ingest:dry                  # dry-run ingest sources into tmp/ingest-report.json (no data/ writes)
pnpm events:backfill-releases    # create missing released events for models/tools with a released date
pnpm cache:sweep                 # prune stale OG PNG cache files under tmp/png-cache
```

## Public Allowlist & Privacy Contract

Every build reads catalog records through `src/lib/public-catalog.ts`:
1. **Path allowlist**: only `models/`, `tools/`, `repos/`, `events/`, `signals/index.json`, and `influencers.json` are readable.
2. **SHA-256 record pins**: `src/lib/public-records.json` pins every publishable record path and SHA-256 digest. Unpinned or modified records fail the build until explicitly reviewed and approved.
3. **Field projection & leak guards**: `PUBLIC_SHAPES` strips unlisted keys (only `models:refusal_risk` and `models:token_multiplier` are expected dropped keys on the current catalog), and `assertNotInstagramSourced` / `assertNoPrivateValues` block private markers, emails, local paths, and keys.

## Gotchas

- **Pin-check gate on `data/` edits**: Editing or adding any file under `data/{models,tools,repos,events}/`, `data/signals/index.json`, or `data/influencers.json` breaks `astro build` and `public-catalog.test.ts` until you inspect the diff and run `pnpm public:records --approve data/<path>` (omit `--` before `--approve`, because `scripts/public-records.ts` checks `args[0] === "--approve"`; never bulk-approve blindly).
- **`released` date requires a matching `released` event**: `verify:refs` fails if any model or tool sets a non-null `released` date without a matching `data/events/<date>__<id>__released.json` record; run `pnpm events:backfill-releases` (and pin the new event file).
- **`PUBLIC_SHAPES` dropped-keys test is exact**: `src/lib/public-catalog.test.ts` asserts that `droppedKeys` across the entire pinned catalog equals exactly `["models:refusal_risk", "models:token_multiplier"]`. Adding any new field to a catalog JSON requires updating `PUBLIC_SHAPES` in `src/lib/public-catalog.ts` first.
- **Public-repo test boundary**: Private monorepo files (`data/intake-candidates/self-email-miner.json`, `scripts/public-leak-patterns.json`, `data/repo-candidates/`) are intentionally omitted here; keep schema/guard unit tests deterministic via inline/temp fixtures and gate real-private-file checks on `existsSync`.
- **Sync `node_modules` after monorepo imports**: Monorepo sync commits can update `package.json` and `pnpm-lock.yaml` (e.g. `fast-check`) without updating local `node_modules`; run `pnpm install --frozen-lockfile` if imports or `typecheck` fail.
- **Authoritative docs beat OpenRouter on pricing & windows**: `mergeModel` never overwrites existing non-null `pricing` from supplementary sources, and OpenRouter exposes `:batch`/`:tee` variants and `0/0` rates on per-song models (`lyria-3-*`) plus heuristic `max_completion_tokens`. Always verify pricing, deprecation/retirement status, and output limits against first-party docs (`platform.claude.com`, `ai.google.dev`, `api-docs.deepseek.com`, `docs.mistral.ai`, `docs.x.ai`).
- **`verify:headers` hits live Pages**: `pnpm verify:headers` fetches `https://ai-tracker-dxu.pages.dev` (override via `BASE=...`). Requires network access.
- **No unapproved push or deploy**: Keep commits local unless explicitly instructed to push or run `./deploy.sh` / Wrangler deploy.
