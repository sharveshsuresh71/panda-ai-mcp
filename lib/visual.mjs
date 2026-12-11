// Visual art direction (realistic and stylized pipelines) and quality profiles.
// Quality profiles are tuned for the RTX 3050 6GB laptop target. ULTRA is a
// budget, not a promise: large scenes can exceed 6GB VRAM.

export const STYLES = {
  realistic: {
    id: 'realistic',
    label: 'Realistic / Cinematic',
    palette: ['#2F3B4C', '#6B7F8E', '#C9B8A0', '#E6E1D6', '#3E5C3A'],
    lighting: 'Natural sun with soft shadows, sky ambient fill and atmospheric fog',
    materials: 'PBR materials: albedo, roughness, metallic and normal-mapped detail',
    shading: 'Physically based shading with grounded, real-world proportions',
    cameraNotes: 'Third-person or first-person; subtle depth of field in cinematics',
    postProcessing: ['filmic tonemapping', 'ambient occlusion (quality dependent)'],
    environment: { background: '#8FAED6', ambient: '#A9B4C2', ground: '#5E6B4F', fogDensity: 0.004 },
    assetRules: ['Real-world scale in metres', 'Texture sets capped by quality profile'],
  },
  stylized: {
    id: 'stylized',
    label: 'Stylized / Artistic',
    palette: ['#FF6B6B', '#FFD93D', '#6BCB77', '#4D96FF', '#9D4EDD'],
    lighting: 'Warm key light with coloured rim light and flat ambient; no harsh shadows',
    materials: 'Hand-painted textures with flat or gradient ramps and low roughness variation',
    shading: 'Toon-ramp shading with bold, readable silhouettes',
    cameraNotes: 'Wide, readable framing with exaggerated proportions',
    postProcessing: ['outline pass', 'saturation boost'],
    environment: { background: '#A8E6FF', ambient: '#FFF4D6', ground: '#7BC96F', fogDensity: 0 },
    assetRules: ['Silhouettes readable at 20 m', 'At most four colours per material'],
  },
};

export const QUALITY_PROFILES = {
  LOW: {
    id: 'LOW', shadows: false, renderingMethod: 'mobile', renderScale: 0.75,
    textureMaxSize: 512, lodLevels: 3, drawCallBudget: 800, vramBudgetMB: 1024, targetFps: 60,
    description: 'Integrated graphics and low VRAM',
  },
  MEDIUM: {
    id: 'MEDIUM', shadows: true, renderingMethod: 'forward_plus', renderScale: 1.0,
    textureMaxSize: 1024, lodLevels: 3, drawCallBudget: 1500, vramBudgetMB: 2048, targetFps: 60,
    description: 'Baseline for the RTX 3050 6GB laptop',
  },
  HIGH: {
    id: 'HIGH', shadows: true, renderingMethod: 'forward_plus', renderScale: 1.0,
    textureMaxSize: 2048, lodLevels: 4, drawCallBudget: 2500, vramBudgetMB: 3584, targetFps: 60,
    description: 'Stronger GPUs with 8GB+ VRAM',
  },
  ULTRA: {
    id: 'ULTRA', shadows: true, renderingMethod: 'forward_plus', renderScale: 1.0,
    textureMaxSize: 4096, lodLevels: 5, drawCallBudget: 4000, vramBudgetMB: 5120, targetFps: 60,
    description: 'Budget for high-end GPUs; may exceed 6GB VRAM on large scenes',
  },
};

export const QUALITY_IDS = Object.keys(QUALITY_PROFILES);
export const STYLE_IDS = Object.keys(STYLES);

export function visualSpec(styleId, qualityId = 'MEDIUM') {
  const style = STYLES[styleId];
  const quality = QUALITY_PROFILES[qualityId];
  if (!style || !quality) throw new Error('Unknown style or quality');
  return { ...style, quality };
}

// Godot Color(...) literal from a #RRGGBB string.
export function godotColor(hex) {
  const n = parseInt(hex.slice(1), 16);
  const c = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => (v / 255).toFixed(3));
  return `Color(${c[0]}, ${c[1]}, ${c[2]}, 1)`;
}
