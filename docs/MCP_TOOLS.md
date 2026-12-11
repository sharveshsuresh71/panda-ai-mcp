# PANDA AI MCP tools (implemented)

All tools are called via `tools/call` on `/mcp`. Inputs are strict: unknown fields are rejected.

| Tool | Read-only | Purpose |
|---|---|---|
| `panda_status` | yes | Providers (configured yes/no only), genres, styles, quality profiles, tool lists |
| `panda_analyze_game_idea` | yes | `idea` → suggested genre, style, title, matched keywords, warnings |
| `panda_select_genre` | yes | `genre` id → genre details, or `idea` → candidate genres |
| `panda_set_visual_style` | yes | `style` (realistic/stylized), `quality` (LOW/MEDIUM/HIGH/ULTRA) → visual spec |
| `panda_generate_game_plan` | yes | `idea` (+ optional genre, style, quality, platform, use_ai) → structured plan |
| `panda_create_game_project` | no (creates output) | Same inputs → Godot 4 project as a base64 zip, with structural verification |

Errors are returned as `isError: true` tool results with a short message. Internal details are
not exposed.

Planned, not callable: `panda_generate_art_direction`, `panda_create_scene`, `panda_create_script`,
`panda_generate_environment`, `panda_generate_character`, `panda_generate_material`,
`panda_generate_terrain`, `panda_configure_physics`, `panda_create_animation`,
`panda_setup_navigation`, `panda_add_visual_effects`, `panda_optimize_model`, `panda_generate_lod`,
`panda_optimize_textures`, `panda_analyze_performance`, `panda_run_tests`, `panda_debug_project`,
`panda_prepare_export`, `panda_export_game`.
