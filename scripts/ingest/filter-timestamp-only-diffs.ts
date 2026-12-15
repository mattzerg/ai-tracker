#!/usr/bin/env node
// Target repo path: scripts/ingest/filter-timestamp-only-diffs.ts
//
// Strips volatile timestamp / last-seen metadata keys from modified JSON files
// under data/ and compares each file against HEAD. Any file whose only change
// is a volatile timestamp (such as `generated_at` in
// `data/repo-candidates/github-repos.json`) is reverted via `git checkout --`
// so nightly ingest never creates noise commits.
//
// Substantive entity date fields (`created_at`, `pushed_at`, `released`, `date`,
// `as_of`, `followers_as_of`) are intentionally preserved.
//
// Zero external runtime dependencies: runs under Node 24+ (`node ...`) or `tsx`.

import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const CATALOG_PATHS = [
  "data/models",
  "data/tools",
  "data/repos",
  "data/events",
  "data/repo-candidates",
] as const;

// Exact volatile timestamp / last-seen keys stripped before comparing.
// Verified against current repo data/ files:
//   - data/repo-candidates/github-repos.json -> top-level `generated_at`
//   - data/signals/*.json, data/intake-candidates/*.json, data/concord-summary.json,
//     data/evals/*.json, data/environment-health/*.json -> `generated_at`, `updated_at`
//   - defensive last-seen / poll keys -> `last_seen`, `last_seen_at`, `checked_at`, `fetched_at`
export const VOLATILE_TIMESTAMP_KEYS = new Set([
  "generated_at",
  "last_seen",
  "last_seen_at",
  "checked_at",
  "fetched_at",
  "updated_at",
]);

export interface FilterResult {
  repoRoot: string;
  restoredTimestampOnly: string[];
  realCatalogChanges: string[];
  nonCatalogChanges: string[];
  shouldCommit: boolean;
}

export function stripVolatileTimestamps(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map((item) => stripVolatileTimestamps(item));
  }
  if (value !== null && typeof value === "object") {
    const out: Record<string, unknown> = {};
    const keys = Object.keys(value as Record<string, unknown>).sort();
    for (const key of keys) {
      if (VOLATILE_TIMESTAMP_KEYS.has(key)) continue;
      out[key] = stripVolatileTimestamps((value as Record<string, unknown>)[key]);
    }
    return out;
  }
  return value;
}

export function canonicalStrippedJson(rawJson: string): string {
  return JSON.stringify(stripVolatileTimestamps(JSON.parse(rawJson)));
}

function isCatalogPath(relPath: string): boolean {
  return CATALOG_PATHS.some((prefix) => relPath === prefix || relPath.startsWith(`${prefix}/`));
}

function git(repoRoot: string, args: string[]): string {
  return execFileSync("git", args, {
    cwd: repoRoot,
    encoding: "utf8",
    maxBuffer: 64 * 1024 * 1024,
  });
}

function tryGitShowHead(repoRoot: string, gitRelPath: string): string | null {
  try {
    return git(repoRoot, ["show", `HEAD:${gitRelPath}`]);
  } catch {
    return null;
  }
}

function stripPrefix(gitPath: string, prefix: string): string {
  if (prefix && gitPath.startsWith(prefix)) return gitPath.slice(prefix.length);
  return gitPath;
}

export function filterTimestampOnlyDiffs(repoRoot: string): FilterResult {
  const root = resolve(repoRoot);
  const prefix = git(root, ["rev-parse", "--show-prefix"]).trim();
  const modifiedRaw = git(root, ["diff", "--name-only", "--", "data/"]).trim();
  const modifiedGitPaths = modifiedRaw ? modifiedRaw.split(/\r?\n/).filter(Boolean) : [];

  const restoredTimestampOnly: string[] = [];
  const realCatalogChanges: string[] = [];
  const nonCatalogChanges: string[] = [];

  for (const gitRelPath of modifiedGitPaths) {
    const relPath = stripPrefix(gitRelPath, prefix);
    const absPath = resolve(root, relPath);
    let reverted = false;

    if (relPath.endsWith(".json") && existsSync(absPath)) {
      const headContent = tryGitShowHead(root, gitRelPath);
      if (headContent !== null) {
        try {
          const workContent = readFileSync(absPath, "utf8");
          if (canonicalStrippedJson(headContent) === canonicalStrippedJson(workContent)) {
            git(root, ["checkout", "--", relPath]);
            restoredTimestampOnly.push(relPath);
            reverted = true;
          }
        } catch {
          // If JSON cannot be parsed, keep the diff as a real change so verify/review catches it.
        }
      }
    }

    if (!reverted) {
      if (isCatalogPath(relPath)) realCatalogChanges.push(relPath);
      else nonCatalogChanges.push(relPath);
    }
  }

  // Include new untracked files added under the 5 catalog/candidate directories.
  const untrackedRaw = git(root, [
    "ls-files",
    "--others",
    "--exclude-standard",
    "--",
    ...CATALOG_PATHS,
  ]).trim();
  const untrackedFiles = untrackedRaw ? untrackedRaw.split(/\r?\n/).filter(Boolean) : [];
  for (const rawRel of untrackedFiles) {
    const relPath = stripPrefix(rawRel, prefix);
    if (!realCatalogChanges.includes(relPath)) {
      realCatalogChanges.push(relPath);
    }
  }

  realCatalogChanges.sort();
  restoredTimestampOnly.sort();
  nonCatalogChanges.sort();

  return {
    repoRoot: root,
    restoredTimestampOnly,
    realCatalogChanges,
    nonCatalogChanges,
    shouldCommit: realCatalogChanges.length > 0,
  };
}

function getFlag(argv: string[], name: string): string | undefined {
  const prefix = `--${name}=`;
  const inline = argv.find((a) => a.startsWith(prefix));
  if (inline) return inline.slice(prefix.length);
  const idx = argv.indexOf(`--${name}`);
  return idx >= 0 ? argv[idx + 1] : undefined;
}

function main(): void {
  const argv = process.argv.slice(2);
  const repoRoot = getFlag(argv, "repo") ?? process.cwd();
  const asJson = argv.includes("--json");
  const result = filterTimestampOnlyDiffs(repoRoot);

  if (asJson) {
    console.log(JSON.stringify(result, null, 2));
    return;
  }

  for (const f of result.restoredTimestampOnly) {
    console.log(`restored timestamp-only diff: ${f}`);
  }
  for (const f of result.realCatalogChanges) {
    console.log(`real catalog/candidate change: ${f}`);
  }
  if (result.nonCatalogChanges.length > 0) {
    for (const f of result.nonCatalogChanges) {
      console.log(`ignored non-catalog change: ${f}`);
    }
  }
  console.log(
    `summary: restored=${result.restoredTimestampOnly.length}, real_catalog_changes=${result.realCatalogChanges.length}, should_commit=${result.shouldCommit}`,
  );
}

const isEntrypoint =
  process.argv[1] && resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url));

if (isEntrypoint) {
  main();
}
