import { readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  candidateIntakeQueueSchema,
  eventSchema,
  mcpServerSchema,
  modelSchema,
  repoCandidateQueueSchema,
  repoSchema,
  skillSchema,
  toolSchema,
} from "../schemas/index.ts";

const ROOT = resolve(import.meta.dirname, "..");
const D = (sub: string) => join(ROOT, "data", sub);

function loadJson(dir: string) {
  let files: string[];
  try { files = readdirSync(dir).filter((f) => f.endsWith(".json")); }
  catch { return [] as { file: string; data: unknown }[]; }
  return files.map((f) => ({ file: f, data: JSON.parse(readFileSync(join(dir, f), "utf8")) as unknown }));
}

let errors = 0;
const fail = (msg: string) => { console.error(`✗ ${msg}`); errors++; };

const models = loadJson(D("models")).map(({ file, data }) => {
  const r = modelSchema.safeParse(data);
  if (!r.success) { fail(`models/${file}: ${r.error.message}`); return null; }
  return { file, ...r.data };
}).filter((x): x is NonNullable<typeof x> => x != null);

const tools = loadJson(D("tools")).map(({ file, data }) => {
  const r = toolSchema.safeParse(data);
  if (!r.success) { fail(`tools/${file}: ${r.error.message}`); return null; }
  return { file, ...r.data };
}).filter((x): x is NonNullable<typeof x> => x != null);

const repos = loadJson(D("repos")).map(({ file, data }) => {
  const r = repoSchema.safeParse(data);
  if (!r.success) { fail(`repos/${file}: ${r.error.message}`); return null; }
  return { file, ...r.data };
}).filter((x): x is NonNullable<typeof x> => x != null);

const mcpServers = loadJson(D("mcp-servers")).map(({ file, data }) => {
  const r = mcpServerSchema.safeParse(data);
  if (!r.success) { fail(`mcp-servers/${file}: ${r.error.message}`); return null; }
  return { file, ...r.data };
}).filter((x): x is NonNullable<typeof x> => x != null);

const skills = loadJson(D("skills")).map(({ file, data }) => {
  const r = skillSchema.safeParse(data);
  if (!r.success) { fail(`skills/${file}: ${r.error.message}`); return null; }
  return { file, ...r.data };
}).filter((x): x is NonNullable<typeof x> => x != null);

const repoCandidateQueues = loadJson(D("repo-candidates")).map(({ file, data }) => {
  const r = repoCandidateQueueSchema.safeParse(data);
  if (!r.success) { fail(`repo-candidates/${file}: ${r.error.message}`); return null; }
  return { file, ...r.data };
}).filter((x): x is NonNullable<typeof x> => x != null);

const candidateIntakeQueues = loadJson(D("intake-candidates")).map(({ file, data }) => {
  const r = candidateIntakeQueueSchema.safeParse(data);
  if (!r.success) { fail(`intake-candidates/${file}: ${r.error.message}`); return null; }
  return { file, ...r.data };
}).filter((x): x is NonNullable<typeof x> => x != null);

const events = loadJson(D("events")).map(({ file, data }) => {
  const r = eventSchema.safeParse(data);
  if (!r.success) { fail(`events/${file}: ${r.error.message}`); return null; }
  return { file, ...r.data };
}).filter((x): x is NonNullable<typeof x> => x != null);

const ids = new Set<string>([
  ...models.map((m) => m.id),
  ...tools.map((t) => t.id),
  ...repos.map((r) => r.id),
  ...mcpServers.map((s) => s.id),
  ...skills.map((sk) => sk.id),
]);

const repoIdSet = new Set(repos.map((r) => r.id));
const toolIdSet = new Set(tools.map((t) => t.id));
for (const t of tools) {
  if (t.repo_id && !repoIdSet.has(t.repo_id)) fail(`tools/${t.file}: repo_id ${t.repo_id} not found in data/repos/`);
}
for (const r of repos) {
  if (r.tool_id && !toolIdSet.has(r.tool_id)) fail(`repos/${r.file}: tool_id ${r.tool_id} not found in data/tools/`);
}

for (const e of events) {
  if (!ids.has(e.entity)) fail(`events/${e.file}: entity ${e.entity} not found`);
}

const seen = new Map<string, string>();
for (const m of models) {
  if (seen.has(m.id)) fail(`models/${m.file}: duplicate id ${m.id} (also in ${seen.get(m.id)})`);
  seen.set(m.id, m.file);
}
for (const t of tools) {
  if (seen.has(t.id)) fail(`tools/${t.file}: duplicate id ${t.id} (also in ${seen.get(t.id)})`);
  seen.set(t.id, t.file);
}
for (const r of repos) {
  if (seen.has(r.id)) fail(`repos/${r.file}: duplicate id ${r.id} (also in ${seen.get(r.id)})`);
  seen.set(r.id, r.file);
}
for (const s of mcpServers) {
  if (seen.has(s.id)) fail(`mcp-servers/${s.file}: duplicate id ${s.id} (also in ${seen.get(s.id)})`);
  seen.set(s.id, s.file);
}
for (const sk of skills) {
  if (seen.has(sk.id)) fail(`skills/${sk.file}: duplicate id ${sk.id} (also in ${seen.get(sk.id)})`);
  seen.set(sk.id, sk.file);
}

const seenCandidates = new Map<string, string>();
for (const q of repoCandidateQueues) {
  for (const candidate of q.candidates) {
    if (seen.has(candidate.id)) {
      fail(`repo-candidates/${q.file}: candidate ${candidate.id} is already tracked in ${seen.get(candidate.id)}; remove it from data/repo-candidates/${q.file}`);
    }
    if (seenCandidates.has(candidate.id)) {
      fail(`repo-candidates/${q.file}: duplicate candidate id ${candidate.id} (also in ${seenCandidates.get(candidate.id)})`);
    }
    seenCandidates.set(candidate.id, q.file);
  }
}

const seenIntakeIds = new Map<string, string>();
const seenIntakeUrls = new Map<string, string>();
for (const q of candidateIntakeQueues) {
  for (const candidate of q.candidates) {
    if (seenIntakeIds.has(candidate.id)) {
      fail(`intake-candidates/${q.file}: duplicate candidate id ${candidate.id} (also in ${seenIntakeIds.get(candidate.id)})`);
    }
    if (seenIntakeUrls.has(candidate.url)) {
      fail(`intake-candidates/${q.file}: duplicate candidate URL ${candidate.url} (also in ${seenIntakeUrls.get(candidate.url)})`);
    }
    seenIntakeIds.set(candidate.id, q.file);
    seenIntakeUrls.set(candidate.url, q.file);
  }
}

// Every entity with a release date must have a `released` event matching that
// date. Catches drift between model.released and the events log — easy to
// introduce when adding a model by hand without running events:backfill-releases.
const releaseEventKeys = new Set(
  events.filter((e) => e.type === "released").map((e) => `${e.entity}__${e.date}`),
);
for (const m of models) {
  if (!m.released) continue;
  if (!releaseEventKeys.has(`${m.id}__${m.released}`)) {
    fail(`models/${m.file}: released ${m.released} but no matching released event (run pnpm events:backfill-releases)`);
  }
}
for (const t of tools) {
  if (!t.released) continue;
  if (!releaseEventKeys.has(`${t.id}__${t.released}`)) {
    fail(`tools/${t.file}: released ${t.released} but no matching released event (run pnpm events:backfill-releases)`);
  }
}

// Soft-warn on tool/repo overlap. Tools and repos are different entity kinds —
// a tool is a productized surface (signup, pricing, UX); a repo is the code
// itself. They can legitimately coexist (e.g., `claude-code` the product +
// `anthropic/claude-code` the repo). But during initial corpus growth, many
// repos start life duplicating an existing tool — surface those for review.
function repoToolSlug(fullName: string): string[] {
  // Normalize "owner/name" into the tool-id slugs that might collide.
  const [owner, name] = fullName.toLowerCase().split("/");
  return [
    `${owner}-${name}`.replace(/_/g, "-"),
    name.replace(/_/g, "-"),
  ];
}
const toolIds = new Set(tools.map((t) => t.id));
const overlaps: string[] = [];
for (const r of repos) {
  if (r.tool_id && toolIds.has(r.tool_id)) continue; // explicitly cross-linked coexistence
  for (const slug of repoToolSlug(r.full_name)) {
    if (toolIds.has(slug)) {
      overlaps.push(`repos/${r.file} (${r.full_name}) ↔ tools/${slug}.json`);
      break;
    }
  }
}
if (overlaps.length > 0) {
  console.warn(`\n⚠ tool/repo overlap (${overlaps.length}) — repos that share a slug with an existing tool. Each entity is valid in isolation; flagged for review:`);
  for (const o of overlaps) console.warn(`  · ${o}`);
}

if (errors > 0) {
  console.error(`\n${errors} reference error(s).`);
  process.exit(1);
}
const repoCandidateCount = repoCandidateQueues.reduce((sum, q) => sum + q.candidates.length, 0);
const intakeCandidateCount = candidateIntakeQueues.reduce((sum, q) => sum + q.candidates.length, 0);
console.log(`✓ verify-refs: ${models.length} models, ${tools.length} tools, ${repos.length} repos, ${mcpServers.length} mcp-servers, ${skills.length} skills, ${repoCandidateCount} repo candidates, ${intakeCandidateCount} typed intake candidates, ${events.length} events, all references resolve.`);
