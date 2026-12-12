// Godot addons that Panda can copy into a generated project.
// Only addons that load cleanly in Godot 4.7.2 (headless load test) are listed.
// Files are copied byte-for-byte from vendor/; vendor/ is never modified.
import { readdirSync, readFileSync, statSync, lstatSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ToolError } from './validate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const VENDOR_DIR = path.join(root, 'vendor');
export const ADDONS = {
  // Windows x86_64 only (see vendor/prebuilt/terrain3d-windows/README.md).
  terrain3d: { src: 'prebuilt/terrain3d-windows/addons/terrain_3d', folder: 'terrain_3d', plugin: 'plugin.cfg' },
  'phantom-camera': {
    src: 'phantom-camera/addons/phantom_camera', folder: 'phantom_camera', plugin: 'plugin.cfg',
    // Copies only (vendor/ is untouched). The update checker assigns GitHub's reply to a typed Array,
    // which errors when GitHub returns an error object (for example a rate-limit reply).
    patches: [{ file: 'scripts/panel/updater/update_button.gd', from: 'var response: Array = JSON.parse_string', to: 'var response = JSON.parse_string' }],
  },
  dialogic: { src: 'dialogic/addons/dialogic', folder: 'dialogic', plugin: 'plugin.cfg' },
  'godot-rapier': { src: 'prebuilt/rapier-windows/addons/godot-rapier3d', folder: 'godot-rapier3d', plugin: null },
  waterways: { src: 'prebuilt/waterways-godot4/addons/waterways', folder: 'waterways', plugin: 'plugin.cfg' },
  effekseer: { src: 'effekseer-godot-windows/addons/effekseer', folder: 'effekseer', plugin: 'plugin.cfg' },
  scatter: { src: 'scatter/addons/proton_scatter', folder: 'proton_scatter', plugin: 'plugin.cfg' },
  'spatial-gardener': { src: 'prebuilt/spatial-gardener-godot47/addons/dreadpon.spatial_gardener', folder: 'dreadpon.spatial_gardener', plugin: 'plugin.cfg' },
};
export const ADDON_IDS = Object.keys(ADDONS);
export const MAX_ADDON_BYTES = 80 * 1024 * 1024; // large enough for a Windows DLL addon, still bounded

function walk(dir, base, out) {
  for (const name of readdirSync(dir)) {
    const full = path.join(dir, name);
    const st = lstatSync(full);
    if (st.isSymbolicLink()) continue; // never follow links out of the addon
    if (st.isDirectory()) walk(full, base, out);
    else if (st.isFile()) out.push({ full, rel: path.relative(base, full).split(path.sep).join('/') });
  }
  return out;
}

function applyPatches(bytes, rel, patches) {
  const hit = patches.filter((p) => p.file === rel);
  if (!hit.length) return bytes;
  let text = Buffer.from(bytes).toString('utf8');
  for (const p of hit) {
    const count = text.split(p.from).length - 1;
    if (count !== 1) throw new ToolError(`Addon patch for ${rel} matched ${count} times; expected 1`);
    text = text.replace(p.from, p.to);
  }
  return new Uint8Array(Buffer.from(text, 'utf8'));
}

// Returns { files: { 'addons/<folder>/...': Uint8Array }, plugins: ['res://addons/<folder>/plugin.cfg'] }
export function addonFiles(ids = [], vendorDir = VENDOR_DIR) {
  const files = {};
  const plugins = [];
  let total = 0;
  for (const id of ids) {
    const spec = ADDONS[id];
    if (!spec) throw new ToolError(`Unknown addon "${id}". Available: ${ADDON_IDS.join(', ')}`);
    const base = path.join(vendorDir, spec.src);
    for (const f of walk(base, base, [])) {
      total += statSync(f.full).size;
      if (total > MAX_ADDON_BYTES) throw new ToolError(`Addons are larger than ${MAX_ADDON_BYTES / 1048576} MB in total`);
      files[`addons/${spec.folder}/${f.rel}`] = applyPatches(readFileSync(f.full), f.rel, spec.patches ?? []);
    }
    if (spec.plugin) plugins.push(`res://addons/${spec.folder}/${spec.plugin}`);
  }
  return { files, plugins };
}
