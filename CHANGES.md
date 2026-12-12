# Step 1: Claude project workspace

Copy these files over the same paths in your repo, then commit:

    git add lib test AGENTS.md README.md .gitignore
    git commit -m "feat: project workspace tools (split zip upload, file tools, export, screenshots)"
    git push

## New tools (9)
- panda_upload_start / panda_upload_chunk / panda_upload_finish: upload a project zip in parts
  (200 MB total, 8 MB per part, any order, optional sha256, expires after 24 h).
- panda_project_list / panda_project_read / panda_project_write / panda_project_delete: edit files
  inside a project. Paths are checked: no "..", no absolute paths, no symlinks, .godot and .panda reserved.
- panda_project_export: whole project as a zip (base64).
- panda_godot_screenshot: real Godot render of the main scene, returned as a PNG image.
  Needs GODOT_BIN; set PANDA_XVFB=1 on a server without a screen.

## Tests
- test/workspace.test.mjs: 11 tests (names, paths, symlinks, zip checks, limits, round trip)
  plus a real Godot screenshot test that runs when GODOT_BIN is set.
- Full suite: 129 tests, 128 pass, 1 skipped (the screenshot test, when GODOT_BIN is not set).
- Verified with Godot 4.7.2 on Xvfb: the upload, screenshot and export path works end to end.

## Not in this step
- Clerk login (not wired in yet; the bearer token still protects /mcp).
- Neon storage (not built).
- Import of GLB models (panda_import_model) and gameplay generation.
