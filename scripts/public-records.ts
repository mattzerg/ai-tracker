// Review tool for the public record allowlist (src/lib/public-records.json).
//
//   node --import tsx scripts/public-records.ts              # report drift, exit 1 if any
//   node --import tsx scripts/public-records.ts --approve data/repos/<id>.json [...]
//   node --import tsx scripts/public-records.ts --retire data/repos/<id>.json [...]
//
// The build publishes a catalog file only when its path and SHA-256 are pinned.
// After a promotion (C5) or an export refresh (C3), run the report, read each
// listed file and its git diff, then approve the reviewed paths by name. There
// is deliberately no "approve everything" switch. --approve runs the same field
// projection and private-value guards as the build and refuses a record that
// fails them; it prints the fields that will be dropped from the public copy.
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import {
  PUBLIC_DIRS,
  PUBLIC_FILES,
  PUBLIC_SHAPES,
  droppedKeys,
  isPublicPath,
  projectPublic,
  sha256,
  type Pins,
} from "../src/lib/public-catalog.ts";

const ROOT = resolve(import.meta.dirname, "..");
const DATA = join(ROOT, "data");
const PIN_FILE = join(ROOT, "src/lib/public-records.json");

const args = process.argv.slice(2);
const mode = args[0] === "--approve" || args[0] === "--retire" ? args[0] : "--check";
const pins: Pins = JSON.parse(readFileSync(PIN_FILE, "utf8"));

function onDisk(): string[] {
  const found: string[] = PUBLIC_FILES.filter(path => existsSync(join(DATA, path)));
  for (const dir of PUBLIC_DIRS) {
    if (!existsSync(join(DATA, dir))) continue;
    for (const name of readdirSync(join(DATA, dir))) {
      if (isPublicPath(`${dir}/${name}`)) found.push(`${dir}/${name}`);
    }
  }
  return found.sort();
}

function toDataPath(arg: string): string {
  const path = relative(DATA, resolve(arg)).split("\\").join("/");
  if (!isPublicPath(path)) throw new Error(`not a public data path: ${arg}`);
  return path;
}

function save(next: Pins): void {
  const sorted = Object.fromEntries(Object.keys(next).sort().map(key => [key, next[key]]));
  writeFileSync(PIN_FILE, JSON.stringify(sorted, null, 2) + "\n");
}

if (mode === "--check") {
  const present = onDisk();
  const unpinned = present.filter(path => !Object.hasOwn(pins, path));
  const changed = present.filter(path => Object.hasOwn(pins, path) && sha256(readFileSync(join(DATA, path))) !== pins[path]);
  const missing = Object.keys(pins).filter(path => !present.includes(path));
  const counts = PUBLIC_DIRS.map(dir => `${dir} ${Object.keys(pins).filter(path => path.startsWith(dir + "/")).length}`);
  console.log(`public-records: ${Object.keys(pins).length} pins (${counts.join(", ")}, files ${PUBLIC_FILES.filter(path => Object.hasOwn(pins, path)).length})`);
  for (const [label, list] of [["not pinned (excluded from the public build)", unpinned], ["changed since review (stops the build)", changed], ["pinned but missing on disk (stops the build)", missing]] as const) {
    if (list.length) console.log(`\n${label}: ${list.length}\n` + list.map(path => `  data/${path}`).join("\n"));
  }
  if (unpinned.length + changed.length + missing.length) {
    console.error("\n✗ public-records: review the files above, then --approve or --retire them by path.");
    process.exit(1);
  }
  console.log("✓ public-records: every public catalog file matches its reviewed pin.");
} else {
  const paths = args.slice(1).map(toDataPath);
  if (!paths.length) {
    console.error(`${mode} needs one or more explicit data file paths.`);
    process.exit(2);
  }
  const next: Pins = { ...pins };
  if (mode === "--retire") {
    for (const path of paths) {
      delete next[path];
      console.log(`retired  data/${path}`);
    }
  } else {
    // Entities first, so an event approved in the same call can see its new entity.
    const order = (path: string) => (path.startsWith("events/") || path === "signals/index.json" ? 1 : 0);
    const ordered = [...paths].sort((a, b) => order(a) - order(b));
    const raws = new Map(ordered.map(path => [path, readFileSync(join(DATA, path))]));
    for (const path of ordered) next[path] = sha256(raws.get(path)!);
    for (const path of ordered) {
      const raw = JSON.parse(raws.get(path)!.toString("utf8"));
      projectPublic(path, raw, next); // throws on Instagram rows, private values, unlisted entities
      const shape = PUBLIC_SHAPES[path.split("/")[0]];
      const dropped = shape ? droppedKeys(raw, shape) : [];
      console.log(`approved data/${path}${dropped.length ? `  (not published: ${dropped.join(", ")})` : ""}`);
    }
  }
  save(next);
  console.log(`\nwrote ${relative(ROOT, PIN_FILE)} (${Object.keys(next).length} pins). Rebuild and rerun \`pnpm public:records\` / \`pnpm verify:health\`.`);
}
