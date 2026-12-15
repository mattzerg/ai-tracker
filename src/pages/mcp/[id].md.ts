import type { APIRoute, GetStaticPaths } from "astro";
import { eventsForEntity, loadMcpServers } from "../../lib/data.ts";
import type { McpServer } from "../../../schemas/index.ts";

export const getStaticPaths: GetStaticPaths = () =>
  loadMcpServers().map((s) => ({ params: { id: s.id }, props: { server: s } }));

export const GET: APIRoute = ({ props }) => {
  const s = (props as { server: McpServer }).server;
  const events = eventsForEntity(s.id);
  const lines = [
    `# ${s.name}`,
    "",
    `**Canonical ID:** ${s.id}`,
    `**Registry Name:** ${s.registry_name}`,
    `**Category:** ${s.category}`,
    `**Transports:** ${s.transport.join(", ")}`,
    `**License:** ${s.license ?? "n/a"}`,
    `**Radar Ring:** ${s.radar_ring ?? "assess"}`,
    s.description ? `\n${s.description}` : "",
    "",
    "## Sources",
    ...s.sources.map((src) => `- ${src}`),
  ];
  if (events.length) {
    lines.push("", "## Timeline", ...events.map((e) => `- ${e.date} — **${e.type}** — ${e.summary}`));
  }
  return new Response(`${lines.join("\n")}\n`, {
    headers: {
      "content-type": "text/markdown; charset=utf-8",
      "access-control-allow-origin": "*",
    },
  });
};
