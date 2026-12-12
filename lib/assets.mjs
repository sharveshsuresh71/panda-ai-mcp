// Read-only catalogue of what an agent can use when it builds a game: addons, ocean water, particles, guides.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADDON_IDS } from './addons.mjs';
import { OCEAN_DIR } from './ocean.mjs';
import { EFFEKSEER_CLI } from './native.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export function assetCatalogue(base = root) {
  const ocean = existsSync(path.join(base, 'vendor', 'godot-ocean-waves-core', 'ocean', 'assets', 'water', 'water.gd'));
  return {
    addons: ADDON_IDS.map((id) => ({ id, use: `create_game_project with addons: ["${id}"]` })),
    ocean: { available: ocean, use: 'create_game_project with ocean: true (adds res://ocean/)' },
    particles: { available: existsSync(EFFEKSEER_CLI), use: 'effekseer_simulate with a bundled .efk (Laser02.efk, block.efk)' },
    guides: [
      { id: 'setting-overview', use: 'panda_gamefactory action guide' },
      { id: 'skills', use: 'panda_skills_search then panda_skill_read' },
    ],
    verify: { use: 'godot_check on a project in data/godot-projects (needs GODOT_BIN)' },
    workflow: [
      'Read the guides (panda_gamefactory, panda_skills_search).',
      'Pick addons and ocean for the game, then call panda_create_game_project.',
      'Run panda_godot_check on the project if Godot is installed.',
    ],
  };
}
