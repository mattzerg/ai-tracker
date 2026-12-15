import { execFileSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { filterTimestampOnlyDiffs } from "./filter-timestamp-only-diffs.ts";

const tmpDirs: string[] = [];
afterEach(() => {
  for (const d of tmpDirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("filterTimestampOnlyDiffs (D1 nested checkout)", () => {
  it("handles both timestamp-only restore and real changes when app is a git subfolder", () => {
    const outer = mkdtempSync(join(tmpdir(), "aitr-d1-"));
    tmpDirs.push(outer);
    const app = join(outer, "ai-tracker");
    mkdirSync(join(app, "data", "models"), { recursive: true });
    mkdirSync(join(app, "data", "repo-candidates"), { recursive: true });

    const tsFile = join(app, "data", "repo-candidates", "github-repos.json");
    const realFile = join(app, "data", "models", "openai__test.json");
    writeFileSync(tsFile, JSON.stringify({ generated_at: "2026-12-01T00:00:00Z", candidates: [] }, null, 2) + "\n");
    writeFileSync(realFile, JSON.stringify({ id: "openai__test", pricing: { input_per_mtok: 2 } }, null, 2) + "\n");

    execFileSync("git", ["init"], { cwd: outer });
    execFileSync("git", ["config", "user.name", "Test"], { cwd: outer });
    execFileSync("git", ["config", "user.email", "test@example.com"], { cwd: outer });
    execFileSync("git", ["add", "-A"], { cwd: outer });
    execFileSync("git", ["commit", "-m", "init"], { cwd: outer });

    writeFileSync(tsFile, JSON.stringify({ generated_at: "2026-12-14T00:00:00Z", candidates: [] }, null, 2) + "\n");
    const r1 = filterTimestampOnlyDiffs(app);
    expect(r1.shouldCommit).toBe(false);
    expect(r1.restoredTimestampOnly).toEqual(["data/repo-candidates/github-repos.json"]);
    expect(readFileSync(tsFile, "utf8")).toContain("2026-12-01T00:00:00Z");

    writeFileSync(realFile, JSON.stringify({ id: "openai__test", pricing: { input_per_mtok: 1 } }, null, 2) + "\n");
    const r2 = filterTimestampOnlyDiffs(app);
    expect(r2.shouldCommit).toBe(true);
    expect(r2.realCatalogChanges).toEqual(["data/models/openai__test.json"]);
  });
});
