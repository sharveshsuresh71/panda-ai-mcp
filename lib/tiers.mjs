// Hardware tiers for local AI projects. Default is low. A project only runs on a tier the GPU can hold.
// Memory numbers come from each project's README: hunyuan3d-2 needs 6 GB for shape, 16 GB for shape + texture.
import { execFileSync } from 'node:child_process';
import { ToolError } from './validate.mjs';

export const TIERS = ['low', 'mid', 'high'];
const TIER_VRAM_MB = { low: 0, mid: 6144, high: 16384 };

// Which tier each capability needs. "untested" means the number is from the README, not measured here.
export const CAPABILITIES = {
  'gamefactory-cloud': { tier: 'low', note: 'Hosted model APIs (needs internet and an API key)' },
  'hunyuan3d-shape': { tier: 'mid', note: 'Shape only, mini model, --low_vram_mode (README: 6 GB)' },
  'hunyuan3d-shape-texture': { tier: 'high', note: 'Shape plus texture (README: 16 GB)' },
  'map-anything-low': { tier: 'low', note: 'Up to 8 views, CPU fallback; more views need more memory' },
};

export function detectVramMB(run = execFileSync) {
  try {
    const out = String(run('nvidia-smi', ['--query-gpu=memory.total', '--format=csv,noheader,nounits'], { encoding: 'utf8', timeout: 5000 }));
    const mb = out.split('\n').map((l) => Number.parseInt(l, 10)).filter(Number.isFinite);
    return mb.length ? Math.max(...mb) : 0;
  } catch {
    return 0; // no NVIDIA GPU or no driver: treat as low tier
  }
}

export function tierForVram(vramMB) {
  if (vramMB >= TIER_VRAM_MB.high) return 'high';
  if (vramMB >= TIER_VRAM_MB.mid) return 'mid';
  return 'low';
}

// Returns the tier to use. "auto" picks the best the GPU supports. A higher request than the GPU allows is refused.
export function resolveTier(requested = 'auto', vramMB) {
  const best = tierForVram(vramMB);
  if (requested === 'auto') return best;
  if (!TIERS.includes(requested)) throw new ToolError(`Unknown tier "${requested}". Use low, mid, high or auto.`);
  if (TIERS.indexOf(requested) > TIERS.indexOf(best)) {
    throw new ToolError(`The ${requested} tier needs about ${TIER_VRAM_MB[requested]} MB of GPU memory. This machine has ${vramMB} MB, so the best tier here is ${best}.`);
  }
  return requested;
}

export function tierStatus(run) {
  const vramMB = detectVramMB(run);
  const best = tierForVram(vramMB);
  return {
    vramMB,
    bestTier: best,
    capabilities: Object.entries(CAPABILITIES).map(([id, c]) => ({ id, ...c, allowed: TIERS.indexOf(c.tier) <= TIERS.indexOf(best) })),
  };
}
