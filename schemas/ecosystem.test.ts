import { describe, expect, it } from "vitest";
import { mcpServerSchema, securitySchema, skillSchema, toolSchema } from "./index.ts";

describe("ecosystem & security schemas", () => {
  it("validates security metadata and optional radar_ring on tools", () => {
    const parsed = toolSchema.parse({
      kind: "tool",
      id: "demo-mcp",
      name: "Demo MCP",
      vendor: "demo",
      category: "mcp",
      released: "2026-12-01",
      oss: true,
      free_tier: true,
      links: { homepage: "https://example.com" },
      sources: ["https://example.com"],
      radar_ring: "trial",
      security: {
        openssf_scorecard: 7.4,
        license_spdx: "MIT",
        last_commit_days: 3,
        agent_scan_verdict: "pass",
        runs_code_on_install: false,
        permission_footprint: ["read:fs"],
      },
    });
    expect(parsed.radar_ring).toBe("trial");
    expect(parsed.security?.agent_scan_verdict).toBe("pass");
  });

  it("validates skillSchema and mcpServerSchema", () => {
    const sk = skillSchema.parse({
      kind: "skill",
      id: "skill__kepano_obsidian-skills",
      name: "obsidian-skills",
      source_repo: "https://github.com/kepano/obsidian-skills",
      installs: 42000,
      compatible_agents: ["claude-code", "codex", "antigravity"],
      sources: ["https://github.com/kepano/obsidian-skills"],
      radar_ring: "adopt",
    });
    expect(sk.kind).toBe("skill");

    const mcp = mcpServerSchema.parse({
      kind: "mcp-server",
      id: "mcp__context7",
      registry_name: "io.context7/mcp",
      name: "Context7",
      transport: ["stdio", "streamable-http"],
      sources: ["https://registry.modelcontextprotocol.io"],
      security: securitySchema.parse({ agent_scan_verdict: "pass" }),
    });
    expect(mcp.kind).toBe("mcp-server");
  });
});
