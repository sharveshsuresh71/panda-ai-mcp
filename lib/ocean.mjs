// Ocean water system (from godot-ocean-waves, MIT). Copies the staged subset into generated projects under res://ocean/.
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const OCEAN_DIR = path.join(root, 'vendor', 'godot-ocean-waves-core', 'ocean');

// Returns { 'ocean/...': Buffer } for every staged file. Throws if the staged folder is missing.
export function oceanFiles(dir = OCEAN_DIR) {
  if (!existsSync(dir)) throw new Error('Ocean files are missing: vendor/godot-ocean-waves-core/ocean');
  const files = {};
  const walk = (d, rel) => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      const r = rel ? `${rel}/${e.name}` : e.name;
      if (e.isDirectory()) walk(full, r);
      else files[`ocean/${r}`] = readFileSync(full);
    }
  };
  walk(dir, '');
  return files;
}
