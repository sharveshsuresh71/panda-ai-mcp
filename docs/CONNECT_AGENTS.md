# Connect your agent to PANDA AI

PANDA runs as an MCP server at `/mcp`. Any MCP-capable agent (Claude Code, Codex, Gemini CLI or another) can connect, read its guides, use its assets, and create a Godot project.

## 1. Start PANDA

```
set PANDA_MCP_TOKEN=choose-a-long-random-secret
npm start
```

PANDA listens on http://localhost:8787/mcp. Use a token in production; without one, anyone who can reach the server can call the tools.

## 2. Add PANDA to your agent

Use the URL and token from step 1. Check the exact syntax against your agent's current docs, since agent versions change.

**Claude Code** (`.mcp.json` in your project):

```json
{
  "mcpServers": {
    "panda-ai": {
      "type": "http",
      "url": "http://localhost:8787/mcp",
      "headers": { "Authorization": "Bearer ${PANDA_MCP_TOKEN}" }
    }
  }
}
```

**Codex** (`~/.codex/config.toml`, HTTP server):

```toml
[mcp_servers.panda-ai]
url = "http://localhost:8787/mcp"
bearer_token_env_var = "PANDA_MCP_TOKEN"
```

**Gemini CLI** (`~/.gemini/settings.json`):

```json
{
  "mcpServers": {
    "panda-ai": {
      "httpUrl": "http://localhost:8787/mcp",
      "headers": { "Authorization": "Bearer your-token" }
    }
  }
}
```

If the agent runs on another computer, replace `localhost` with an address that computer can reach, and keep the token secret.

## 3. The workflow your agent follows

1. `panda_assets_list`: see the addons, ocean water, particles and guides.
2. `panda_gamefactory` (action `guide`) and `panda_skills_search` / `panda_skill_read`: read the rules and skills.
3. `panda_create_game_project`: pass `addons` (for example `["terrain3d", "waterways"]`) and `ocean: true` to build a Godot 4 project. It returns the project as a zip.
4. `panda_godot_check`: run a headless check on the project, if Godot 4 is installed (set `GODOT_BIN`).

## What works without extra setup

Planning, the Godot project generator, addons, ocean water, skill guides, particle checks, and the project check (once Godot is set up).

## What needs your PC

- Blender tools (set `BLENDER_MCP_COMMAND` and `BLENDER_MCP_ARGS`)
- The Godot project check (set `GODOT_BIN`)
- 3D generation (Hunyuan3D-2 and gamefactory generation are not wired yet)
