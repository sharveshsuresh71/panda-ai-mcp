# PANDA AI: guide for agents

Read this file first. It tells you which tool to use, where things live, and the steps to build a game. You don't need to read the rest of the repo.

## Connect
PANDA is an MCP server at `/mcp`. Set `PANDA_MCP_TOKEN` on the server and send it as a Bearer token. Setup for Claude Code, Codex and Gemini CLI: `docs/CONNECT_AGENTS.md`.

## Steps to build a game
1. `panda_assets_list`: see addons, ocean water, particles and guides.
2. `panda_gamefactory` (action `guide`) and `panda_skills_search` / `panda_skill_read`: read rules only when needed.
3. `panda_analyze_game_idea` → `panda_select_genre` → `panda_set_visual_style` → `panda_generate_game_plan`: plan the game.
4. `panda_create_game_project`: build the Godot 4 project. Pass `addons` and `ocean: true` when the game needs them.
5. `panda_godot_check`: headless check of the project (needs Godot 4 and `GODOT_BIN`).

## Choose by game type
| Game need | Use |
|---|---|
| Outdoor terrain | `terrain3d` addon |
| Water, rivers, lakes | `waterways` addon, or `ocean: true` for open sea |
| Foliage and props | `scatter`, `spatial-gardener` addons |
| Camera control | `phantom-camera` addon |
| Dialogue or visual novel | `dialogic` addon |
| Physics (Rapier) | `godot-rapier` addon |
| Particle effects | `effekseer` addon; check with `panda_effekseer_simulate` |
| Walkable navigation | `panda_navmesh_build` (Recast) |
| Physics check | `panda_physics_simulate` (Jolt) |
| Animation sample | `panda_ozz_sample` (ozz) |
| Mesh cleanup | `panda_mesh_simplify` (meshoptimizer) |
| Mesh validity check | `panda_sculta_eval` (Sculta code) |
| Photos to 3D scene | `panda_map_anything_scene` (low tier, needs Python and model) |

## Hardware tiers
`panda_tier_status` reports the GPU memory and which tier is allowed. Default is **low**. Mid and high need local GPU models that aren't running yet.

## Locations
- `lib/`: tool code (`tools.mjs` is the list of tools)
- `vendor/`: vendored projects (addons in `vendor/*/`, Windows addon files in `vendor/effekseer-godot-windows`, ocean subset in `vendor/godot-ocean-waves-core/ocean`)
- `native/`: C++ helpers built by `npm run build:native`
- `data/mapanything/input` and `data/godot-projects/`: your local inputs and generated projects (not in git)
- `docs/`: connection guide and tool notes

## Rules for agents
- Keep the list of addon ids exact: use only ids from `panda_assets_list`.
- File inputs take plain names inside the allowed folders. Paths are refused.
- Generation and checks that need a GPU, Godot, or Blender only work on the user's machine. Say so when they fail.
- Don't write game logic into vendored folders. Write it into the generated project.

## Current tools
- `panda_status`
- `panda_projects`
- `panda_mesh_simplify`
- `panda_navmesh_build`
- `panda_physics_simulate`
- `panda_skills_search`
- `panda_skill_read`
- `panda_ozz_sample`
- `panda_sculta_eval`
- `panda_effekseer_simulate`
- `panda_map_anything_scene`
- `panda_godot_check`
- `panda_tier_status`
- `panda_gamefactory`
- `panda_assets_list`
- `panda_analyze_game_idea`
- `panda_select_genre`
- `panda_set_visual_style`
- `panda_generate_game_plan`
- `panda_create_game_project`
- `panda_upload_start`
- `panda_upload_chunk`
- `panda_upload_finish`
- `panda_project_list`
- `panda_project_read`
- `panda_project_write`
- `panda_project_delete`
- `panda_project_export`
- `panda_godot_screenshot`

## Working on a project (Claude builds, PANDA holds the files)
1. Upload a project zip (max 200 MB) in parts: `panda_upload_start` (say how many parts), then `panda_upload_chunk` for each part (base64, 8 MB max each, any order), then `panda_upload_finish`. The zip needs `project.godot` at the top level or in one folder.
2. Read and change files: `panda_project_list`, `panda_project_read`, `panda_project_write` (use `encoding: "base64"` for .glb, .png, .ogg), `panda_project_delete`. Paths are relative with "/", and nothing may leave the project or touch `.godot`.
3. Check your work with `panda_godot_check`, and see it with `panda_godot_screenshot` (returns a PNG). On a server without a screen, set `PANDA_XVFB=1`.
4. When done, `panda_project_export` returns the project as a zip (base64).

