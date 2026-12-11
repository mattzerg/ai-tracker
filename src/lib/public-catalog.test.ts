import { existsSync, mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  PUBLIC_DIRS,
  PUBLIC_FILES,
  PUBLIC_SHAPES,
  assertNoPrivateValues,
  droppedKeys,
  isPublicPath,
  project,
  projectPublic,
  publicFiles,
  publicRecord,
  sha256,
  type Pins,
} from "./public-catalog.ts";
import pinned from "./public-records.json";

const data = resolve(import.meta.dirname, "../../data");
const CANARY = "C12_PRIVATE_CANARY";
const readJson = (path: string) => JSON.parse(readFileSync(join(data, path), "utf8"));

/** A throwaway data root holding `files`, plus pins that approve exactly those files. */
function plant(files: Record<string, unknown>): { root: string; pins: Pins } {
  const root = mkdtempSync(join(tmpdir(), "public-records-"));
  const pins: Pins = {};
  for (const [path, value] of Object.entries(files)) {
    mkdirSync(join(root, path, ".."), { recursive: true });
    const bytes = Buffer.from(JSON.stringify(value));
    writeFileSync(join(root, path), bytes);
    pins[path] = sha256(bytes);
  }
  return { root, pins };
}

const repo = () => readJson("repos/" + publicFiles("repos")[0]);
const model = () => readJson("models/" + publicFiles("models")[0]);

describe("public catalog: record level", () => {
  it("rejects private records even inside a catalog directory", () => {
    const root = mkdtempSync(join(tmpdir(), "public-records-"));
    mkdirSync(join(root, "models"));
    const name = publicFiles("models")[0];
    const planted = { ...model(), lineage: { source: "instagram", private_note: CANARY } };
    // An unpinned file, and a pinned file whose bytes changed, are both refused.
    for (const file of ["unreviewed.json", name]) {
      writeFileSync(join(root, "models", file), JSON.stringify(planted));
      expect(() => publicRecord(root, "models/" + file)).toThrow(/Unlisted|review provenance/);
    }
  });

  it("has no publication input for any private or unknown data path", () => {
    const excluded = [
      "candidate-inbox", "intake-candidates", "repo-candidates", "evals", "tool-trials",
      "tool-trial-results", "environment-health", "continuous-improvement", "rollout-state",
      "tuning-reports", "signals", "unknown",
    ];
    for (const dir of excluded) {
      expect(publicFiles(dir)).toEqual([]);
      // Even a reviewer-approved pin cannot open a directory that is not on the list.
      const { root, pins } = plant({ [dir + "/test.json"]: { id: "test", note: CANARY } });
      expect(publicFiles(dir, pins)).toEqual([]);
      expect(() => publicRecord(root, dir + "/test.json", pins)).toThrow(/Unlisted public path/);
    }
    for (const path of [
      "intake-candidates/self-email-miner.json", "signals/discovery-queue.json", "concord-summary.json",
      "continuous-improvement/rollout.json", "environment-health/latest.json",
      "evals/source-canary-results-latest.json", "models/../intake-candidates/self-email-miner.json",
      "models/nested/x.json", "models/x.txt",
    ]) {
      expect(isPublicPath(path), path).toBe(false);
      expect(() => projectPublic(path, {})).toThrow(/Unlisted public path/);
    }
    // Every real file under data/ is either pinned or outside the public list.
    const every = readdirSync(data, { recursive: true, withFileTypes: true })
      .filter(entry => entry.isFile())
      .map(entry => join(entry.parentPath, entry.name).slice(data.length + 1));
    const publishable = every.filter(isPublicPath);
    const nonPublic = every.filter(path => !isPublicPath(path));
    expect(publishable.sort()).toEqual(Object.keys(pinned).sort());
    for (const path of nonPublic) {
      expect(Object.hasOwn(pinned, path), path).toBe(false);
      expect(() => publicRecord(data, path)).toThrow(/Unlisted public path/);
    }
    // Gate monorepo-only assertion on a maintainer file outside data/ so an accidental leak
    // of data/intake-candidates or data/repo-candidates into a public export fails loud.
    const isMaintainerMonorepo = existsSync(resolve(import.meta.dirname, "../../scripts/public-leak-patterns.json"));
    if (isMaintainerMonorepo) {
      expect(every.length).toBeGreaterThan(publishable.length);
    } else {
      // Sanitized public exports must not ship any non-public data files.
      expect(nonPublic).toEqual([]);
    }
  });

  it("refuses an Instagram-sourced row even when a reviewer pinned it", () => {
    const base = repo();
    const cases: Record<string, unknown>[] = [
      { ...base, sources: ["https://www.instagram.com/p/C12canary/"] },
      { ...base, homepage: "https://instagram.com/somebody" },
      { ...base, provenance: [{ source: "ig-media-candidates", note: CANARY }] },
      { ...base, tags: [...base.tags, "ig_reel"] },
      { ...base, lineage: { platform: "Instagram" } },
    ];
    for (const row of cases) {
      const { root, pins } = plant({ [`repos/${base.id}.json`]: row });
      expect(() => publicRecord(root, `repos/${base.id}.json`, pins)).toThrow(/Instagram-sourced/);
    }
  });

  it("refuses private values in a kept field of a pinned record", () => {
    const base = repo();
    const genericValues = [
      "Seen in self-email mining",
      "notes at /Users/someone/Obsidian/Zerg/idea.md",
      "contact person@example.org for access",
      "-----BEGIN OPENSSH PRIVATE KEY-----",
    ];
    for (const description of genericValues) {
      const { root, pins } = plant({ [`repos/${base.id}.json`]: { ...base, description } });
      expect(() => publicRecord(root, `repos/${base.id}.json`, pins)).toThrow(/Private value/);
    }

    // Verify maintainer leak-pattern file loading explicitly even in public checkouts
    // where scripts/public-leak-patterns.json is omitted.
    const fakeMaintainerRoot = mkdtempSync(join(tmpdir(), "leak-patterns-"));
    try {
      mkdirSync(join(fakeMaintainerRoot, "scripts"), { recursive: true });
      writeFileSync(
        join(fakeMaintainerRoot, "scripts/public-leak-patterns.json"),
        JSON.stringify({
          _comment: "private marker should be ignored",
          "keychain cmd": ["find", "generic", "password"].join("-"),
          "private queue": ["repo", "candidates"].join("_"),
          "local server": "127" + "\\.0\\.0\\.1",
        }),
      );
      for (const description of [
        "run security " + ["find", "generic", "password"].join("-") + " -s key",
        "copied from the " + ["repo", "candidates"].join("_") + " queue",
        "served by http://127.0.0.1:8001 during a trial",
      ]) {
        expect(() => assertNoPrivateValues({ ...base, description }, `repos/${base.id}.json`, fakeMaintainerRoot))
          .toThrow(/Private value/);
      }
      expect(() => assertNoPrivateValues({ ...base, description: "mentions _comment only" }, `repos/${base.id}.json`, fakeMaintainerRoot))
        .not.toThrow();
    } finally {
      rmSync(fakeMaintainerRoot, { recursive: true, force: true });
    }

    // Also run against the live maintainer pattern list when present (monorepo).
    const liveLeakPatterns = resolve(import.meta.dirname, "../../scripts/public-leak-patterns.json");
    if (existsSync(liveLeakPatterns)) {
      for (const description of [
        "run security " + ["find", "generic", "password"].join("-") + " -s key",
        "copied from the " + ["repo", "candidates"].join("_") + " queue",
        "served by http://127.0.0.1:8001 during a trial",
      ]) {
        const { root, pins } = plant({ [`repos/${base.id}.json`]: { ...base, description } });
        expect(() => publicRecord(root, `repos/${base.id}.json`, pins)).toThrow(/Private value/);
      }
    }
  });

  it("ties a pinned path to its own record and events to pinned entities", () => {
    const base = repo();
    const other = { ...base, id: "github__someone_else" };
    const { root, pins } = plant({ [`repos/${base.id}.json`]: other });
    expect(() => publicRecord(root, `repos/${base.id}.json`, pins)).toThrow(/does not match its pinned path/);

    const event = readJson("events/" + publicFiles("events")[0]);
    const orphan = plant({ "events/x.json": { ...event, entity: "github__unlisted_repo" } });
    expect(() => publicRecord(orphan.root, "events/x.json", orphan.pins)).toThrow(/unlisted entity/);
  });

  it("limits signals to pinned entities and reviewed newsletter sources", () => {
    const index = readJson("signals/index.json");
    const [id, entry] = Object.entries<any>(index.entities)[0];
    const withEntities = (entities: unknown) => plant({ "signals/index.json": { ...index, entities } });
    const pinsFor = (pins: Pins) => ({ ...pinned, ...pins });

    const stranger = withEntities({ "github__unlisted_repo": entry });
    expect(() => publicRecord(stranger.root, "signals/index.json", pinsFor(stranger.pins))).toThrow(/Unlisted signal entity/);

    for (const mention of [
      { source: "bookmark", type: "bookmarked" },
      { source: "self-email", type: "shared" },
      { source: "newsletter:private-list", type: "newsletter" },
    ]) {
      const planted = withEntities({ [id]: { ...entry, mentions: [mention] } });
      expect(() => publicRecord(planted.root, "signals/index.json", pinsFor(planted.pins))).toThrow(/Unreviewed public signal source/);
    }

    const extra = withEntities({
      [id]: { ...entry, counts: { ...entry.counts, bookmarked: 3 }, raw_context: CANARY, mentions: [{ ...entry.mentions[0], subject: CANARY }] },
    });
    const out = JSON.stringify(publicRecord(extra.root, "signals/index.json", pinsFor(extra.pins)));
    expect(out).not.toContain(CANARY);
    expect(out).not.toContain("bookmarked");
  });
});

describe("public catalog: field level", () => {
  it("projects nested fields and never copies an object through a scalar", () => {
    const row = { name: "public", links: { docs: "url", lineage: CANARY }, notes: [{ id: 1, hidden: true }], private: true };
    const shape = { name: true, links: { docs: true }, notes: [{ id: true }] } as const;
    expect(project(row, shape)).toEqual({ name: "public", links: { docs: "url" }, notes: [{ id: 1 }] });
    expect(droppedKeys(row, shape)).toEqual(["links.lineage", "notes[].hidden", "private"]);
    expect(() => project({ name: row }, shape)).toThrow(/scalar/);
    // Source key order survives projection, so rendered tables keep their order.
    expect(Object.keys(project({ links: {}, private: 1, name: "x" }, shape) as object)).toEqual(["links", "name"]);
  });

  it("drops planted private fields at every depth of every record kind", () => {
    const lineage = { source_email_id: "1a0a92b2f8eef2eb", idea_ref: "Ideas/private.md", note: CANARY };
    const event = readJson("events/" + publicFiles("events")[0]);
    const tool = readJson("tools/" + publicFiles("tools")[0]);
    const planted: Record<string, any> = {
      [`models/${model().id}.json`]: {
        ...model(), provenance: [lineage], trial_result: { verdict: CANARY }, tuning_report: CANARY,
        links: { ...model().links, internal_doc: CANARY }, benchmarks: { ...model().benchmarks, private_eval: 0.5 },
      },
      [`tools/${tool.id}.json`]: {
        ...tool, evaluations: [{ verdict: CANARY }], canonical_match: { path: CANARY },
        pricing_tiers: [{ name: "Pro", monthly_usd: 20, internal_cost: 3, seller_note: CANARY }],
      },
      [`repos/${repo().id}.json`]: { ...repo(), candidate_id: CANARY, environment_health: { status: CANARY }, rollout_state: CANARY },
      "events/planted.json": {
        ...event, lineage, review: { by: CANARY }, delta: { field: "price", from: 1, to: 2, reviewer: CANARY },
        analyst_note: { author: "matt", date: "2026-01-01", text: "ok", draft: CANARY },
      },
    };
    for (const [path, row] of Object.entries(planted)) {
      const out = JSON.stringify(projectPublic(path, row));
      expect(out, path).not.toContain(CANARY);
      expect(out, path).not.toMatch(/provenance|lineage|source_email_id|idea_ref|trial_result|tuning_report|private_eval|internal_cost|candidate_id|environment_health|rollout_state|evaluations|canonical_match/);
    }
    // An object hidden in a scalar slot (event delta) stops the build instead of passing through.
    expect(() => projectPublic("events/planted.json", { ...event, delta: { field: "x", from: { private: CANARY }, to: 1 } })).toThrow(/scalar/);
  });

  it("drops only the two router-only model fields from the current catalog", () => {
    const dropped = new Set<string>();
    for (const dir of PUBLIC_DIRS) {
      for (const file of publicFiles(dir)) {
        for (const key of droppedKeys(readJson(`${dir}/${file}`), PUBLIC_SHAPES[dir])) dropped.add(`${dir}:${key}`);
      }
    }
    for (const key of droppedKeys(readJson("influencers.json"), PUBLIC_SHAPES["influencers.json"])) dropped.add("influencers:" + key);
    // Anything else appearing here is a new field that needs an explicit decision.
    expect([...dropped].sort()).toEqual(["models:refusal_risk", "models:token_multiplier"]);
    expect(PUBLIC_FILES).toEqual(["signals/index.json", "influencers.json"]);
    const fable = publicRecord(data, "models/anthropic__claude-fable-5-1.json");
    expect(fable).not.toHaveProperty("refusal_risk");
    expect(fable).not.toHaveProperty("token_multiplier");
  });
});

describe("public catalog: endpoints", () => {
  it("renders the public endpoint handlers against the pinned source catalog", async () => {
    vi.stubGlobal("__TRACKER_PUBLIC_BUILD__", true);
    vi.stubEnv("BASE_URL", "/ai-tracker");
    vi.resetModules();
    try {
      const context = {} as Parameters<typeof import("../pages/signals.json.ts").GET>[0];
      const sited = { ...context, site: new URL("https://zergai.com") };
      const dump = await (await (await import("../pages/dump/all.json.ts")).GET(context)).json();
      const search = await (await (await import("../pages/api/search.json.ts")).GET(context)).json();
      const signals = await (await (await import("../pages/signals.json.ts")).GET(context)).json();
      const boards = await (await (await import("../pages/leaderboards.json.ts")).GET(context)).json();
      expect(Object.keys(dump).sort()).toEqual(["events", "generated_at", "models", "repos", "tools"]);
      for (const kind of ["models", "tools", "repos", "events"]) {
        const count = readdirSync(join(data, kind)).filter(f => f.endsWith(".json")).length;
        expect(dump[kind]).toHaveLength(count);
        expect(search[kind]).toHaveLength(count);
      }
      const ids = new Set([...dump.models, ...dump.tools, ...dump.repos].map(row => row.id));
      const sourceIds = Object.keys(readJson("signals/index.json").entities);
      expect(Object.keys(signals.entities).sort()).toEqual(sourceIds.sort());
      expect(signals.entity_count).toBe(sourceIds.length);
      for (const id of sourceIds) expect(ids.has(id)).toBe(true);
      for (const board of boards.boards) {
        for (const row of board.rows) {
          expect(row.href).toMatch(/^\/ai-tracker\//);
          if (row.id) expect(ids.has(row.id)).toBe(true);
        }
      }
      expect(boards.boards.length).toBeGreaterThan(0);

      // Feeds, llms.txt and the Markdown twins carry the mount and no queue data.
      const text = async (module: { GET: Function }, ctx: unknown = sited) => (await module.GET(ctx)).text();
      const feed = await text(await import("../pages/feed.xml.ts"));
      const atom = await text(await import("../pages/atom.xml.ts"));
      const llms = await text(await import("../pages/llms.txt.ts"));
      const llmsFull = await text(await import("../pages/llms-full.txt.ts"));
      expect(feed).toContain("https://zergai.com/ai-tracker/feed.xml");
      expect(atom).toContain("https://zergai.com/ai-tracker/");
      expect(llms).toContain(`${dump.models.length} models · ${dump.tools.length} tools · ${dump.repos.length} repos · ${dump.events.length} events`);
      const twin = await import("../pages/models/[id].md.ts");
      const first = (twin.getStaticPaths as Function)()[0];
      const markdown = await text(twin, { ...sited, props: first.props, params: first.params });
      for (const body of [feed, atom, llms, llmsFull, markdown, JSON.stringify(dump), JSON.stringify(search)]) {
        expect(body).not.toMatch(/repo.candidates|review.queue|refusal_risk|token_multiplier|self-email|instagram/i);
        expect(body).not.toMatch(/https:\/\/zergai\.com\/(?!ai-tracker[/"<\s])\w/);
      }

      const queue = await (await (await import("../pages/repos/candidates.json.ts")).GET(context)).json();
      expect(queue.candidates).toEqual([]);
      const concord = await (await (await import("../pages/concord.json.ts")).GET(context)).json();
      expect(concord).not.toHaveProperty("models");
    } finally {
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      vi.resetModules();
    }
  });
});
