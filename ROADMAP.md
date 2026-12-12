# Roadmap: AI model integrations

Status values: **planned** (decided, no code yet), **research** (checking terms and feasibility), **done**.

## Wan video generation (local, free)

- **Status:** planned
- **What:** open-weights text-to-video model, run on the user's own GPU. No API bill.
- **Tool name:** `wan_generate_video`
- **Plan:** Python script using `diffusers` with the Wan 2.1 1.3B model and CPU offloading. Runs as a child process, like the Blender bridge. A setup script downloads the weights; weights are not stored in git.
- **Hardware:** RTX 3050 with 6 GB VRAM is the minimum. Expect minutes per short clip.
- **Risks:** low resolution and short clips; output is reference material, not game-ready assets. Check the license of the exact version before shipping output.
- **Tests:** run without a GPU, against a fake pipeline. Real generation is tested on the user's machine.

## Higgsfield (hosted, paid)

- **Status:** research
- **What:** a hosted AI video and image generation service. It is not free. Use requires an account and an API key, if API access is offered.
- **Before any code:** confirm API availability and pricing, and read the terms of use. Confirm whether generated output may be used in a shipped game.
- **Plan if approved:** a `higgsfield_*` tool set. The API key is read from an environment variable and never committed.

## Other models (not yet scoped)

- 3D generation (Hunyuan3D-2, UniRig): already vendored; wrappers are planned once a GPU test machine is confirmed.
- Blender automation: done (`blender_*` tools, via mcp-for-blender).
- Godot automation: partial (`godot_*` tools, via godot-ai, needs a running editor).
