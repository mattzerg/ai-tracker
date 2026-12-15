import type { APIRoute, GetStaticPaths } from "astro";
import { eventsForEntity, loadMcpServers } from "../../lib/data.ts";
import type { McpServer } from "../../../schemas/index.ts";

export const getStaticPaths: GetStaticPaths = () =>
  loadMcpServers().map((s) => ({ params: { id: s.id }, props: { server: s } }));

export const GET: APIRoute = ({ props }) => {
  const server = (props as { server: McpServer }).server;
  const body = JSON.stringify({ ...server, events: eventsForEntity(server.id) }, null, 2);
  return new Response(body, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
    },
  });
};
