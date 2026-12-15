import type { APIRoute } from "astro";
import { loadEvents, loadMcpServers, loadModels, loadRepos, loadSkills, loadTools } from "../../lib/data.ts";

export const GET: APIRoute = () => {
  const body = JSON.stringify(
    {
      generated_at: new Date().toISOString(),
      models: loadModels(),
      tools: loadTools(),
      repos: loadRepos(),
      mcp_servers: loadMcpServers(),
      skills: loadSkills(),
      events: loadEvents(),
    },
    null,
    2,
  );
  return new Response(body, {
    headers: {
      "content-type": "application/json; charset=utf-8",
      "access-control-allow-origin": "*",
    },
  });
};
