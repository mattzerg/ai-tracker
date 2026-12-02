import type { APIRoute } from "astro";
import { entityById, loadSignalsIndex } from "../lib/data.ts";

// Publish the projected signals for pinned catalog entities, with their public names and kinds.
// Shape:
//   { schema_version, generated_at,
//     entities: { <id>: { signal_score, counts, mentions, updated_at,
//                         name?, kind? } } }

export const GET: APIRoute = () => {
  const index = loadSignalsIndex();
  const entities: Record<string, unknown> = {};
  if (index) {
    for (const [id, sig] of Object.entries(index.entities)) {
      const ent = entityById(id);
      entities[id] = ent ? { ...sig, name: ent.name, kind: ent.kind } : sig;
    }
  }
  const body = JSON.stringify({
    schema_version: 1,
    generated_at: index?.generated_at ?? new Date().toISOString(),
    entity_count: Object.keys(entities).length,
    entities,
  });
  return new Response(body, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "cache-control": "public, max-age=3600",
    },
  });
};
