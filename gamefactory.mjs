// Read-only access to the vendored 3AGameFactory (vendor/gamefactory). Lists its pipeline entry points
// and reads its agent guide. It does NOT run generation: that needs model weights, cloud API keys and engines.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ToolError } from './validate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const GF_ROOT = path.join(root, 'vendor', 'gamefactory');
const GUIDE_MAX = 12_000;

// The only guide files this tool will read. Ids are fixed names, never paths.
const GUIDES = {
  'setting-overview': 'agent_skills/setting_overview.md',
};

export function gamefactoryEntryPoints(base = GF_ROOT) {
  if (!existsSync(base)) throw new ToolError('gamefactory is not in this checkout (vendor/gamefactory).');
  const entries = [];
  for (const group of ['pipeline/assets_gen', 'pipeline/code_gen']) {
    const dir = path.join(base, group);
    if (!existsSync(dir)) continue;
    for (const name of readdirSync(dir).sort()) {
      const sub = path.join(dir, name);
      if (name.startsWith('.') || name.startsWith('_')) continue; // caches (__pycache__, .pytest_cache) are not entry points
      if (!statSync(sub).isDirectory()) continue;
      entries.push({ id: `${group.split('/')[1]}/${name}`, script: `${group}/${name}/run.py`, runnable: existsSync(path.join(sub, 'run.py')) });
    }
  }
  return entries;
}

export function gamefactoryGuide(id, base = GF_ROOT) {
  const rel = GUIDES[id];
  if (!rel) throw new ToolError(`Unknown guide "${id}". Available: ${Object.keys(GUIDES).join(', ')}`);
  const file = path.join(base, rel);
  if (!existsSync(file)) throw new ToolError('gamefactory guide is missing from this checkout.');
  const text = readFileSync(file, 'utf8');
  return { id, truncated: text.length > GUIDE_MAX, text: text.slice(0, GUIDE_MAX) };
}
