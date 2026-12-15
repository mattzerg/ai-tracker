# ai-tracker-mcp

MCP server for [ai-tracker](https://ai-tracker-dxu.pages.dev) — query the canonical AI models, tools, developer repos, MCP servers, and agent skills timeline directly from Claude Desktop, Claude Code, Antigravity, Codex, or any MCP-compatible client.

## What you get (v0.2.0)

12 read-only tools against the public ai-tracker site or a local `file://` export (no API key needed):

| Tool | Returns |
|---|---|
| `search_models` | Filter models by query, provider, min context, max input/output price |
| `search_tools` | Filter tools by query, category, OSS-only, free-tier-only |
| `search_repos` | Filter tracked AI GitHub repos by query, category, language, active status, stars |
| `search_mcp_servers` | Filter tracked MCP servers by query, transport (`stdio`/`streamable-http`), or radar ring |
| `search_skills` | Filter tracked agent skills by query, compatible agent (`claude-code`/`codex`/`antigravity`/`cursor`), or radar ring |
| `recommend_model` | Rank top models for a `task_kind` under optional provider, context, and price constraints |
| `compare_models` | Side-by-side comparison of 2–6 models on pricing, tiers, context, benchmarks, speed, and capabilities |
| `get_entity` | Full record + events for one model, tool, repo, MCP server, or skill |
| `get_timeline` | Chronological event list for one entity |
| `get_changes` | Windowed market changes grouped by event type since an ISO date |
| `get_security_profile` | `radar_ring`, license, OpenSSF scorecard, agent-scan verdict, and permissions |
| `recent_events` | Cross-entity feed of releases, price changes, deprecations, etc. — newest first |

Search uses `/api/search.json` (Schema v2); detail tools fetch per-entity JSON twins on demand and cache for 5 minutes.

## Install & Build

```bash
cd mcp-server
pnpm install
pnpm build
pnpm test
```

## Configure

```bash
claude mcp add ai-tracker -- node /absolute/path/to/ai-tracker/mcp-server/dist/index.js
```

## Environment

| Variable | Default | Purpose |
|---|---|---|
| `AI_TRACKER_BASE` | `https://ai-tracker-dxu.pages.dev` | Override base URL (`https://...` or `file:///path/to/dist`) |
| `AI_TRACKER_MCP_TELEMETRY_LOG` | *(unset)* | Optional local JSONL path for per-tool call latency & status telemetry |

## License

Project-authored structured records and curated metadata are dedicated under CC0 1.0 Universal (see [LICENSE-DATA](../LICENSE-DATA)); third-party source material remains under its original terms. Tool source MIT.
