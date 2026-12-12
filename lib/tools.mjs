import { createHash } from 'node:crypto';
import { GENRES, GENRE_IDS, getGenre } from './genres.mjs';
import { STYLES, QUALITY_PROFILES, STYLE_IDS, QUALITY_IDS, visualSpec } from './visual.mjs';
import { analyzeIdea, generatePlan } from './planner.mjs';
import { buildGodotProject, verifyProjectFiles } from './godot.mjs';
import { buildZip } from './zip.mjs';
import { providerStatus } from './providers.mjs';
import { ToolError } from './validate.mjs';
import { createGodotAiBridge, BRIDGE_PREFIX } from './godot_bridge.mjs';
import { projectSummary } from './projects.mjs';
import { simplifyObj } from './native.mjs';

const IDEA = { type: 'string', minLength: 10, maxLength: 2000, description: 'Free-text game idea' };
const GENRE = { type: 'string', enum: GENRE_IDS, description: 'Genre id, see panda_status' };
const STYLE = { type: 'string', enum: STYLE_IDS, default: 'realistic', description: 'Visual pipeline' };
const QUALITY = { type: 'string', enum: QUALITY_IDS, default: 'MEDIUM', description: 'Quality/export profile' };
const PLATFORM = { type: 'string', enum: ['windows', 'linux', 'macos', 'web'], default: 'windows' };
const USE_AI = { type: 'boolean', default: false, description: 'Refine text with a configured AI provider (server-side key)' };

// Tools named in the PANDA AI spec that are NOT implemented yet. They are
// listed honestly in panda_status and are never registered as callable tools.
export const PLANNED_TOOLS = [
  'panda_generate_art_direction', 'panda_create_scene', 'panda_create_script',
  'panda_generate_environment', 'panda_generate_character', 'panda_generate_material',
  'panda_generate_terrain', 'panda_configure_physics', 'panda_create_animation',
  'panda_setup_navigation', 'panda_add_visual_effects', 'panda_optimize_model',
  'panda_generate_lod', 'panda_optimize_textures', 'panda_analyze_performance',
  'panda_run_tests', 'panda_debug_project', 'panda_prepare_export', 'panda_export_game',
];

const slugify = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'panda-game';

export const TOOLS = [
  {
    name: 'panda_status',
    description: 'Report PANDA AI status: configured AI providers (names only, never keys), genres, styles, quality profiles, implemented and planned tools.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    handler: async (_args, { env }) => {
      const bridge = godotBridge(env);
      return {
        product: 'PANDA AI',
        version: '0.1.0',
        providers: providerStatus(env),
        genres: GENRES.map(({ id, label }) => ({ id, label })),
        styles: STYLE_IDS,
        qualityProfiles: QUALITY_IDS,
        implementedTools: TOOLS.map((t) => t.name),
        plannedTools: PLANNED_TOOLS,
        godotAi: bridge ? await bridge.status() : { configured: false, hint: 'Set GODOT_AI_MCP_URL to connect godot-ai.' },
        vendoredProjects: (({ total, present, incomplete, missing, lfsPlaceholdersOnDisk }) => ({ total, present, incomplete, missing, lfsPlaceholdersOnDisk }))(projectSummary()),
        execution: {
          godotProjectFiles: 'available',
          godotStructuralVerification: 'available',
          godotEditorVerification: 'not_run_on_this_host',
          nativeBuilds: 'not_available',
          assetPipeline: 'planned',
        },
      };
    },
  },
  {
    name: 'panda_projects',
    description: 'List every vendored project (Godot addons, MCP servers, 3D models, native libraries) with its kind, runtime, whether its files are present on disk, how many LFS placeholder files it still has, and its bridge status.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    handler: async () => projectSummary(),
  },
  {
    name: 'panda_mesh_simplify',
    description: 'Simplify a triangle mesh (OBJ text) to about `ratio` of its triangles with meshoptimizer, then optimize its vertex cache. Runs the real native library; returns the new OBJ and triangle counts.',
    inputSchema: {
      type: 'object',
      properties: {
        obj: { type: 'string', minLength: 10, maxLength: 5_000_000, description: 'OBJ mesh text with v and f records' },
        ratio: { type: 'number', minimum: 0.01, maximum: 1, default: 0.5, description: 'Target fraction of triangles to keep' },
        error: { type: 'number', minimum: 0, maximum: 1, default: 0.01, description: 'Maximum allowed simplification error' },
      },
      required: ['obj'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async ({ obj, ratio, error }) => simplifyObj({ obj, ratio, error }),
    summarize: ({ obj: _obj, ...stats }) => JSON.stringify(stats, null, 2),
  },
  {
    name: 'panda_analyze_game_idea',
    description: 'Analyse a free-text game idea: suggested genre, candidate genres with matched keywords, suggested visual style and a working title.',
    inputSchema: { type: 'object', properties: { idea: IDEA }, required: ['idea'], additionalProperties: false },
    annotations: { readOnlyHint: true },
    handler: async ({ idea }) => analyzeIdea(idea),
  },
  {
    name: 'panda_select_genre',
    description: 'Return details for a genre (by id), or suggest genres for an idea when no genre id is given.',
    inputSchema: { type: 'object', properties: { genre: GENRE, idea: IDEA }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    handler: async ({ genre, idea }) => {
      if (genre) return getGenre(genre);
      if (idea) return { candidates: analyzeIdea(idea).genreCandidates };
      throw new ToolError('Provide either "genre" or "idea".');
    },
  },
  {
    name: 'panda_set_visual_style',
    description: 'Return the full visual specification (palette, lighting, materials, shading, environment) for a realistic or stylized pipeline at a quality profile.',
    inputSchema: { type: 'object', properties: { style: STYLE, quality: QUALITY }, additionalProperties: false },
    annotations: { readOnlyHint: true },
    handler: async ({ style, quality }) => visualSpec(style, quality),
  },
  {
    name: 'panda_generate_game_plan',
    description: 'Turn a game idea into a structured plan: genre, core loop, pillars, systems, scenes, asset plan, milestones and risks. Optionally refined by Groq or Gemini when configured.',
    inputSchema: {
      type: 'object',
      properties: { idea: IDEA, genre: GENRE, style: STYLE, quality: QUALITY, platform: PLATFORM, use_ai: USE_AI },
      required: ['idea'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args, { env }) => generatePlan({ ...args, useAI: args.use_ai, env }),
  },
  {
    name: 'panda_create_game_project',
    description: 'Generate a Godot 4 project (project.godot, main scene, player script, plan, export profile, README) and return it as a zip. Files are structurally verified; the project is NOT opened in Godot.',
    inputSchema: {
      type: 'object',
      properties: { idea: IDEA, genre: GENRE, style: STYLE, quality: QUALITY, platform: PLATFORM, use_ai: USE_AI },
      required: ['idea'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    handler: async (args, { env }) => {
      const plan = await generatePlan({ ...args, useAI: args.use_ai, env });
      const files = buildGodotProject(plan);
      const check = verifyProjectFiles(files);
      if (!check.passed) throw new ToolError(`Generated project failed verification: ${check.problems.join('; ')}`);
      const zip = buildZip(files);
      const slug = slugify(plan.title);
      return {
        status: 'completed',
        title: plan.title,
        slug,
        generatedBy: plan.generatedBy,
        files: Object.entries(files).map(([path, content]) => ({
          path,
          bytes: typeof content === 'string' ? Buffer.byteLength(content) : content.length,
          sha256: createHash('sha256').update(content).digest('hex'),
        })),
        verification: { structural: 'passed', godotEditor: 'not_run' },
        zipFilename: `${slug}.zip`,
        zip_bytes: zip.length,
        zip_base64: Buffer.from(zip).toString('base64'),
      };
    },
    summarize: (out) => JSON.stringify({ ...out, zip_base64: `<${out.zip_bytes} bytes, base64 omitted from text; see structuredContent>` }, null, 2),
  },
];

export const TOOL_BY_NAME = Object.fromEntries(TOOLS.map((t) => [t.name, t]));
export { GENRES, STYLES, QUALITY_PROFILES };

// ---- godot-ai bridge: one client per configured URL, tools added at runtime ----

const bridges = new Map();

export function godotBridge(env = process.env) {
  const url = env.GODOT_AI_MCP_URL;
  if (!url) return null;
  if (!bridges.has(url)) bridges.set(url, createGodotAiBridge({ url }));
  return bridges.get(url);
}

const toBridgeTool = (bridge, upstream) => ({
  ...upstream,
  passthrough: true, // godot-ai validates its own arguments
  handler: (args) => bridge.callTool(upstream.upstreamName, args),
});

// All callable tools for this environment. If godot-ai is down, its tools are
// simply left out of the list, and panda's own tools still work.
export async function listAllTools(env = process.env) {
  const bridge = godotBridge(env);
  if (!bridge) return TOOLS;
  try {
    return [...TOOLS, ...(await bridge.listTools()).map((t) => toBridgeTool(bridge, t))];
  } catch {
    return TOOLS;
  }
}

// Resolve one tool by name. Bridge tools are looked up only when the name has the godot_ prefix.
export async function resolveTool(name, env = process.env) {
  if (TOOL_BY_NAME[name]) return TOOL_BY_NAME[name];
  if (!name.startsWith(BRIDGE_PREFIX)) return null;
  const bridge = godotBridge(env);
  if (!bridge) return null;
  const upstream = (await bridge.listTools()).find((t) => t.name === name);
  return upstream ? toBridgeTool(bridge, upstream) : null;
}
