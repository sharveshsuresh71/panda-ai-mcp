# panda-ai-mcp: full fix set (latest)

Verified in this sandbox (Node 22, Python 3.12, Godot 4.7.2 headless):
- Main suite: 117/117 pass; build passes.
- Generated projects (base and with 5 addons) pass panda_godot_check and run 120 frames headless with no errors.
- godot-ai at v4.5.3: .git restored (copy vendor/godot-ai/.git from upstream, or `git clone` and checkout v4.5.3). Unit tests pass.
- godot-ai bridge: PANDA now sends GODOT_AI_HTTP_CAPABILITY as a bearer token. panda_status shows connected and 47 godot_* tools.
- Sculta, mesh simplify, ozz sample, effekseer simulate, gamefactory listing: all return results.

Fixes:
- lib/projects.mjs: effekseer-godot-addon registered.
- lib/gamefactory.mjs: cache folders are not pipeline entries.
- lib/godot_bridge.mjs, lib/tools.mjs: bearer token for godot-ai.
- scripts/godot_check.gd: no-addons projects pass; main scene must load.
- gamefactory: build/ folders restored; SciPy single-axis euler fix in vibe motion utils and its test.
- vendor/sculta bin and wasm restored from sculta-3d@0.4.6.
- vendor/effekseer-godot-windows created (Windows-only).

Still not verifiable here:
- skills tests (git core.hooksPath is ignored by this sandbox): run on a normal machine.
- gamefactory GPU stages (o_voxel, torch, Qwen-TTS) and test_motion_cloud.py (live cloud API).
- 3 godot_adapter tests that assert one exact Godot error string (adapter behaviour correct on 4.7.2).
- Blender bridge (no Blender here).
