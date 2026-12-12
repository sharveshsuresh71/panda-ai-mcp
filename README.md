# PANDA AI

Web-based 3D game generation platform with a remote MCP endpoint. Describe a game,
get a structured plan, art direction and a downloadable **Godot 4** project. Connect
Claude Code, Cursor or Codex to the same endpoint and call the same tools from your editor.

## What works today

| Area | Status |
|---|---|
| Web UI (workspace, MCP Center) | Working |
| Remote MCP endpoint (Streamable HTTP, JSON responses) | Working |
| `panda_status`, `panda_analyze_game_idea`, `panda_select_genre`, `panda_set_visual_style` | Working |
| `panda_generate_game_plan` (deterministic planner, optional Groq/Gemini refinement) | Working |
| `panda_create_game_project` (Godot 4 project zip, structural verification) | Working |
| Realistic and stylized visual specs, LOW/MEDIUM/HIGH/ULTRA profiles | Working (specs and budgets; not GPU-tested) |
| Opening and running the project in Godot | **Not done here.** Run it yourself in Godot 4.3+. |
| Other tools in the spec (scenes, scripts, terrain, physics, LOD, textures, export…) | **Planned, not registered.** They are listed in `panda_status` and never return fake success. |
| Blender / asset pipeline, native builds, executable export | Planned |
| Genre-specific gameplay | Planned metadata only. Every genre gets the same base scene. |

The spec's rule against fake success is followed: only tools that do real work are
callable. Verification is structural (the main scene exists, referenced resources exist).
A project is not claimed to build or run until you open it in Godot.

## Architecture

```
browser (React/Vite)  ──POST /mcp──▶  lib/mcp.mjs  (JSON-RPC, stateless)
                                        │
                                        ├─ lib/tools.mjs     tool registry + schemas
                                        ├─ lib/validate.mjs  strict input validation
                                        ├─ lib/planner.mjs   idea → plan
                                        ├─ lib/providers.mjs Groq / Gemini adapters (server-side keys)
                                        ├─ lib/godot.mjs     Godot 4 files + verification
                                        └─ lib/zip.mjs       packaging (fflate)

server/index.mjs   Node server: serves dist/ + /mcp (self-hosted)
api/mcp.mjs        serverless entry (Vercel-style) for the same /mcp handler
```

The MCP handler is stateless, so it runs on any serverless platform. The browser calls
the same `/mcp` endpoint as external clients, so there is one code path.

## Run locally

```bash
npm install
cp .env.example .env        # optional: add provider keys
npm run build
npm start                   # http://localhost:8787  (MCP at /mcp)
```

For development with hot reload, run `npm start` in one terminal and `npm run dev` in
another. Vite proxies `/mcp` to the API server.

Tests: `npm test` (52 tests, including the Jolt physics simulation, the Recast navmesh builder, the Blender stdio bridge, the native mesh simplifier and the godot-ai bridge against a fake server and the project registry: validation, planning, Godot generation and verification, zip,
MCP protocol, auth, key redaction).

## godot-ai bridge

Set `GODOT_AI_MCP_URL` to a running godot-ai MCP server (for example `http://127.0.0.1:8000/mcp`).
panda-ai then exposes godot-ai's tools as `godot_*` tools on the same `/mcp` endpoint.

- godot-ai drives a live Godot editor, so its tools return real results only while the editor is open with the godot-ai plugin.
- If godot-ai is unreachable, its tools are left out of `tools/list`, and calling one returns a clear tool error. Nothing is faked.
- `panda_status` reports the bridge state (`connected` or `unreachable`) and how many tools it found.

## Native helpers (real wiring)

`npm run build:native` compiles `native/meshopt_cli.cpp` against the vendored meshoptimizer sources (needs `g++`). The helper runs through `lib/native.mjs` with no temporary files, and `panda_mesh_simplify` exposes it over MCP. It reduces an OBJ mesh to a target ratio of triangles and optimizes the vertex cache. Built binaries are not committed.

## Blender bridge (mcp-for-blender)

Set `BLENDER_MCP_COMMAND` (for example `python`) and `BLENDER_MCP_ARGS` (a JSON array such as `["-m","blender_mcp"]`). panda-ai starts that server as a child process and talks to it over stdio, then exposes its tools as `blender_*`. Blender must be open with the mcp-for-blender addon enabled and its socket server started. If the server can't start, the tools are left out and `panda_status` shows why.

## Navigation mesh (Recast)

`panda_navmesh_build` builds a walkable navmesh from a level mesh (OBJ) with Recast. It uses the same native-build step as the other helpers, so `npm run build:native` builds both `meshopt_cli` and `recast_cli`. Parameters are in world units: agent height and radius, max climb, and max slope.

## Physics (Jolt)

`panda_physics_simulate` runs a short Jolt Physics simulation. Static boxes and dynamic spheres or boxes fall and settle, and the tool returns where the dynamic bodies end up. The build compiles all of `vendor/jolt-physics` in parallel, so the first `npm run build:native` takes a few minutes.

## Vendored projects

`vendor/` holds 24 projects. `panda_projects` (read-only) lists each one with its kind, runtime, and whether its files are on disk. Its status says only that files are present. It doesn't say the project runs. Running a project needs its own bridge, and `godot-ai` is the only one wired so far.

## Connect a client

- **Claude Code:** `claude mcp add --transport http panda-ai https://YOUR-DOMAIN/mcp`
- **Cursor:** add `{"mcpServers":{"panda-ai":{"url":"https://YOUR-DOMAIN/mcp"}}}` to `.cursor/mcp.json`
- **Codex:** add `[mcp_servers.panda_ai]` with `url = "https://YOUR-DOMAIN/mcp"` to `~/.codex/config.toml`

Client syntax changes between versions. Check your client's MCP docs if a command is rejected.

## Deploy

- **Static frontend:** build with `npm run build` and host `dist/` on any static host.
- **MCP:** deploy `api/mcp.mjs` as a serverless function on a platform that supports Node 18+
  (Vercel, Netlify Functions or similar), mapped to `/mcp`. Or run `npm start` on any host.
- Set `PANDA_MCP_TOKEN` in production. Without it, the endpoint is open.
- Set `TRUST_PROXY` to the number of proxies in front of the server (usually `1`). The client IP is taken from the `X-Forwarded-For` entry that your proxy added. Leave it unset if there is no proxy.

**Production gaps to close before launch:**
- Rate limiting is in-memory per instance. Use a shared store (Redis or Postgres) for multiple instances.
- Authentication is a single shared bearer token. User accounts, per-user projects, usage records and audit logs need a database (PostgreSQL recommended) and are not implemented.
- The Node server does not return a clean 413 for oversized bodies; it closes the connection instead.
- No HTTPS/domain configuration is included.

## Security notes

- Provider keys are read from server environment variables only. They are never sent to the
  browser, returned by any tool, or logged. `panda_status` reports only whether a key is set.
- The model is sent user text as data inside a delimited block, and its output is accepted
  only if each field matches a strict shape. Unknown fields are ignored.
- Tool inputs are validated and unknown fields are rejected.
- No shell execution is exposed through MCP.
- Generated zips are returned in the response and are not stored.

## Spec items not yet implemented

The spec asks for Tailwind CSS. The UI uses plain CSS to avoid an extra dependency at this stage.
It also calls for the official MCP TypeScript SDK. The protocol handler is hand-written (about
150 lines) to keep dependencies minimal. Migrate to the SDK when the planned tools land.

### ozz-animation sampling

`panda_ozz_sample` samples a skeletal animation at a time using the vendored ozz-animation runtime. It reads only the bundled sample `.ozz` files (plain names, no paths) and returns model-space joint positions. Built by `npm run build:native` into `native/bin/ozz_cli`.

### Windows setup

Run `setup-windows.ps1` from the repo folder in PowerShell. It checks tools, restores LFS binaries, installs packages, builds native CLIs, runs tests, typecheck and build.

```
powershell -ExecutionPolicy Bypass -File .\setup-windows.ps1
```

### Skill libraries

`panda_skills_search` and `panda_skill_read` search and read the vendored SKILL.md files (read-only, ids only, no raw paths).

### Effekseer particles

`panda_effekseer_simulate` runs an Effekseer `.efk` effect headless (no GPU) and reports particle counts. It uses the bundled test effects, such as `Laser02.efk` or `block.efk`. Built by `npm run build:native` into `native/bin/effekseer_cli`.

## godot-ai: running it with PANDA

`vendor/godot-ai` is the upstream godot-ai server at tag v4.5.3 (with its `.git` restored).
Start it with both capability tokens (it refuses to start with only one):

```bash
export GODOT_AI_HTTP_CAPABILITY=$(python3 -c "import secrets;print(secrets.token_urlsafe(48))")
export GODOT_AI_WS_TOKEN=$(python3 -c "import secrets;print(secrets.token_hex(32))")
cd vendor/godot-ai && python -m godot_ai --transport streamable-http --port 8000
```

Then set `GODOT_AI_MCP_URL=http://127.0.0.1:8000/mcp` and the same `GODOT_AI_HTTP_CAPABILITY` in PANDA's
environment. `panda_status` reports `godot.state: connected`, and its tools appear as `godot_*`.
Editor-only tools still need the Godot editor open with the godot-ai plugin.

## Claude Desktop: build and check a game

Claude Desktop connects to PANDA as a custom connector. Add the `/mcp` URL of your deployed server
(HTTPS, with the token once Clerk is wired in). Then Claude can run the project tools below.

Typical session:
1. Claude uploads your game zip in parts: `panda_upload_start`, `panda_upload_chunk`, `panda_upload_finish`.
   The limit is 200 MB per project, and each part is at most 8 MB.
2. Claude reads and edits files with `panda_project_list`, `panda_project_read`, `panda_project_write`,
   and `panda_project_delete`. Paths can't leave the project folder or touch `.godot`.
3. Claude checks the work with `panda_godot_check` (headless load) and `panda_godot_screenshot`
   (a real Godot render, returned as an image Claude can look at).
4. Claude returns the finished project with `panda_project_export`, which gives a zip.

Requirements for the checks and screenshots:
- Godot 4 on the server, with `GODOT_BIN` pointing at it (4.3 or newer; tested with 4.7.2).
- On a server without a screen, install `xvfb` and set `PANDA_XVFB=1`.
- Uploads and screenshots are stored under `data/uploads/` and `data/screenshots/`, which are not committed.

Limits: a project is at most 200 MB uncompressed, a single file at most 50 MB, and a project at most
5000 files. Unfinished uploads expire after 24 hours.
