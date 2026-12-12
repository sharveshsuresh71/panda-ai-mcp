// Registry of every vendored project in vendor/. Each entry says what the project is,
// which file proves it is present, and how panda-ai reaches it. Status is read from
// disk on each call, so nothing here claims a project works: "present" only means the
// files are there. Running a project still needs its own bridge (see README).
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const VENDOR_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', 'vendor');
const LFS_HEADER = 'version https://git-lfs.github.com/spec/v1';

export const PROJECTS = [
  { id: 'godot-ai', kind: 'mcp-server', runtime: 'python', marker: 'pyproject.toml', bridge: 'godot_*', summary: 'MCP server that drives a live Godot editor' },
  { id: 'effekseer-godot-addon', kind: 'godot-addon-source', runtime: 'godot', marker: 'addons', summary: 'Full Effekseer for Godot 4 source addon (all platforms). Panda copies only the Windows files, from effekseer-godot-windows' },
  { id: 'effekseer-godot-windows', kind: 'godot-addon-prebuilt', runtime: 'godot', marker: 'addons', summary: 'Effekseer for Godot 4 (1.80.5.1), Windows files only. Used by the effekseer addon' },
  { id: 'godot-ocean-waves-core', kind: 'ocean-subset', runtime: 'godot', marker: 'ocean', summary: 'Ocean water subset (from godot-ocean-waves, MIT). Used by the ocean option' },
  { id: 'godot-ocean-waves', kind: 'reference', runtime: 'godot', marker: 'project.godot', summary: 'Ocean waves demo project. Reference only: not copied into generated games' },
  { id: 'waterways', kind: 'godot-addon', runtime: 'godot', marker: 'addons', summary: 'Water system for Godot' },
  { id: 'phantom-camera', kind: 'godot-addon', runtime: 'godot', marker: 'addons', summary: 'Camera control addon for Godot' },
  { id: 'dialogic', kind: 'godot-addon', runtime: 'godot', marker: 'addons', summary: 'Dialogue and visual novel system for Godot' },
  { id: 'scatter', kind: 'godot-addon', runtime: 'godot', marker: 'addons', summary: 'Procedural scatter (Proton Scatter) for Godot' },
  { id: 'godot-spatial-gardener', kind: 'godot-addon', runtime: 'godot', marker: 'project.godot', summary: 'Foliage and spatial editing tool for Godot' },
  { id: 'godot-voxel', kind: 'godot-module', runtime: 'godot', marker: 'README.md', summary: 'Voxel terrain module for Godot' },
  { id: 'terrain3d', kind: 'godot-addon', runtime: 'godot', marker: 'README.md', summary: 'Terrain3D heightmap terrain for Godot' },
  { id: 'godot-rapier-physics', kind: 'godot-addon', runtime: 'godot', marker: 'README.md', summary: 'Rapier physics engine for Godot' },
  { id: 'sculta', kind: 'tool', runtime: 'node', marker: 'package.json', summary: 'Sculpting tool with SKILL.md' },
  { id: 'gamefactory', kind: 'pipeline', runtime: 'python', marker: 'README.md', summary: 'AI game-asset pipeline with per-engine adapters' },
  { id: 'hunyuan3d-2', kind: '3d-model', runtime: 'python', marker: 'setup.py', summary: 'Hunyuan3D-2 text/image to 3D generation' },
  { id: 'unirig', kind: '3d-model', runtime: 'python', marker: 'README.md', summary: 'UniRig automatic rigging for 3D models' },
  { id: 'map-anything', kind: '3d-model', runtime: 'python', marker: 'pyproject.toml', summary: 'Scene and map reconstruction from images' },
  { id: 'mcp-for-blender', kind: 'mcp-server', runtime: 'python', marker: 'pyproject.toml', summary: 'MCP server that drives Blender' },
  { id: 'polyhaven-assets', kind: 'blender-side', runtime: 'none', marker: 'README.md', summary: 'Installed in Blender by the user. Not wired in PANDA' },
  { id: 'awesome-gamedev-agent-skills', kind: 'skills', runtime: 'none', marker: 'README.md', summary: 'Curated gamedev agent skills' },
  { id: 'skills', kind: 'skills', runtime: 'node', marker: 'package.json', summary: 'Skill library' },
  { id: 'jolt-physics', kind: 'native-library', runtime: 'cpp', marker: 'README.md', summary: 'Jolt Physics C++ library' },
  { id: 'recast-navigation', kind: 'native-library', runtime: 'cpp', marker: 'CMakeLists.txt', summary: 'Recast/Detour navigation C++ library' },
  { id: 'meshoptimizer', kind: 'native-library', runtime: 'cpp', marker: 'CMakeLists.txt', summary: 'Mesh optimization C/C++ library' },
  { id: 'ozz-animation', kind: 'native-library', runtime: 'cpp', marker: 'CMakeLists.txt', summary: 'Ozz skeletal animation C++ library' },
  { id: 'effekseer', kind: 'native-library', runtime: 'cpp', marker: 'CMakeLists.txt', summary: 'Effekseer particle effects library' },
];

// Counts files whose content is still a Git LFS pointer (real binary not present).
function countLfsStubs(dir, limit = 5000) {
  let stubs = 0;
  let seen = 0;
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      if (name === '.git' || seen > limit) continue;
      const p = path.join(d, name);
      if (statSync(p).isDirectory()) { walk(p); continue; }
      seen += 1;
      if (statSync(p).size > 200) continue;
      if (readFileSync(p, 'utf8').startsWith(LFS_HEADER)) stubs += 1;
    }
  };
  walk(dir);
  return stubs;
}

export function projectStatus(vendorDir = VENDOR_DIR) {
  return PROJECTS.map((p) => {
    const dir = path.join(vendorDir, p.id);
    if (!existsSync(dir)) return { ...p, state: 'missing' };
    const markerPresent = existsSync(path.join(dir, p.marker));
    if (!markerPresent) return { ...p, state: 'incomplete', lfsPlaceholders: countLfsStubs(dir) };
    return { ...p, state: 'present', lfsPlaceholders: countLfsStubs(dir) };
  });
}

const SCAN_TTL_MS = 60_000;
const scanCache = new Map();

export function projectSummary(vendorDir = VENDOR_DIR) {
  const hit = scanCache.get(vendorDir);
  if (hit && Date.now() - hit.at < SCAN_TTL_MS) return hit.value;
  const value = buildSummary(vendorDir);
  scanCache.set(vendorDir, { at: Date.now(), value });
  return value;
}

function buildSummary(vendorDir) {
  const rows = projectStatus(vendorDir);
  const count = (state) => rows.filter((r) => r.state === state).length;
  return {
    total: rows.length,
    present: count('present'),
    incomplete: count('incomplete'),
    missing: count('missing'),
    lfsPlaceholdersOnDisk: rows.reduce((n, r) => n + (r.lfsPlaceholders ?? 0), 0),
    projects: rows.map(({ id, kind, runtime, state, bridge, summary, lfsPlaceholders }) => ({ id, kind, runtime, state, bridge: bridge ?? null, summary, lfsPlaceholders: lfsPlaceholders ?? 0 })),
  };
}
