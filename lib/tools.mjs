import { createHash } from 'node:crypto';
import { GENRES, GENRE_IDS, getGenre } from './genres.mjs';
import { STYLES, QUALITY_PROFILES, STYLE_IDS, QUALITY_IDS, visualSpec } from './visual.mjs';
import { analyzeIdea, generatePlan } from './planner.mjs';
import { buildGodotProject, verifyProjectFiles } from './godot.mjs';
import { addonFiles, ADDON_IDS } from './addons.mjs';
import { buildZip } from './zip.mjs';
import { providerStatus } from './providers.mjs';
import { ToolError } from './validate.mjs';
import { createGodotAiBridge } from './godot_bridge.mjs';
import { createStdioMcpBridge } from './stdio_bridge.mjs';
import { evalSculta, SCULTA_MAX_CODE } from './sculta.mjs';
import { projectSummary } from './projects.mjs';
import { simplifyObj, buildNavmesh, simulatePhysics, sampleOzz, simulateEffekseer } from './native.mjs';
import { searchSkills, readSkill } from './skills.mjs';
import { reconstructScene } from './mapanything.mjs';
import { checkGodotProject } from './godot_runner.mjs';
import { tierStatus } from './tiers.mjs';
import { oceanFiles } from './ocean.mjs';
import { gamefactoryEntryPoints, gamefactoryGuide } from './gamefactory.mjs';
import { assetCatalogue } from './assets.mjs';
import { uploadStart, uploadChunk, uploadFinish, projectList, projectRead, projectWrite, projectDelete, projectExport, godotScreenshot, LIMITS } from './workspace.mjs';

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
      const external = await externalStatus(env);
      return {
        product: 'PANDA AI',
        version: '0.1.0',
        providers: providerStatus(env),
        genres: GENRES.map(({ id, label }) => ({ id, label })),
        styles: STYLE_IDS,
        qualityProfiles: QUALITY_IDS,
        implementedTools: TOOLS.map((t) => t.name),
        plannedTools: PLANNED_TOOLS,
        godotAi: external.godot,
        blenderMcp: external.blender,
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
    name: 'panda_navmesh_build',
    description: 'Build a walkable navigation mesh from a level mesh (OBJ text) with Recast. Returns the navmesh as OBJ plus polygon counts. Parameters are in world units (agent height and radius, max climb, max slope in degrees).',
    inputSchema: {
      type: 'object',
      properties: {
        obj: { type: 'string', minLength: 10, maxLength: 5_000_000, description: 'Level mesh OBJ text with v and f records' },
        cellSize: { type: 'number', minimum: 0.05, maximum: 2, default: 0.3 },
        cellHeight: { type: 'number', minimum: 0.05, maximum: 2, default: 0.2 },
        agentHeight: { type: 'number', minimum: 0.1, maximum: 10, default: 2.0 },
        agentRadius: { type: 'number', minimum: 0, maximum: 5, default: 0.6 },
        maxClimb: { type: 'number', minimum: 0, maximum: 5, default: 0.9 },
        maxSlope: { type: 'number', minimum: 1, maximum: 89, default: 45 },
      },
      required: ['obj'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => buildNavmesh(args),
    summarize: ({ obj: _obj, ...stats }) => JSON.stringify(stats, null, 2),
  },
  {
    name: 'panda_physics_simulate',
    description: 'Run a short Jolt Physics simulation: static boxes and dynamic spheres or boxes fall and settle. Returns final positions of the dynamic bodies (metres, Y up).',
    inputSchema: {
      type: 'object',
      properties: {
        bodies: {
          type: 'array',
          minItems: 1,
          maxItems: 128,
          description: 'Bodies to simulate',
          items: {
            type: 'object',
            additionalProperties: false,
            required: ['shape', 'motion', 'position'],
            properties: {
              shape: { type: 'string', enum: ['sphere', 'box'] },
              motion: { type: 'string', enum: ['static', 'dynamic'] },
              position: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'number' } },
              radius: { type: 'number', minimum: 0.001, maximum: 1000, description: 'Sphere radius (sphere only)' },
              halfExtents: { type: 'array', minItems: 3, maxItems: 3, items: { type: 'number', minimum: 0.001 }, description: 'Box half sizes (box only)' },
            },
          },
        },
        steps: { type: 'integer', minimum: 1, maximum: 36000, default: 180 },
        dt: { type: 'number', minimum: 0.001, maximum: 0.1, default: 0.016667 },
      },
      required: ['bodies'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async ({ bodies, steps, dt }) => {
      bodies.forEach((b, i) => {
        if (b.shape === 'sphere' && b.radius === undefined) throw new ToolError(`bodies[${i}].radius is required for a sphere`);
        if (b.shape === 'box' && b.halfExtents === undefined) throw new ToolError(`bodies[${i}].halfExtents is required for a box`);
      });
      return simulatePhysics({ bodies, steps, dt });
    },
    summarize: (out) => JSON.stringify(out, null, 2),
  },
  {
    name: 'panda_skills_search',
    description: 'Search the vendored gamedev agent skills (SKILL.md libraries) by keywords. Returns ids, names and short descriptions.',
    inputSchema: {
      type: 'object',
      properties: {
        query: { type: 'string', minLength: 1, maxLength: 200, description: 'Keywords, e.g. "unity input" or "scenario video"' },
        limit: { type: 'integer', minimum: 1, maximum: 100, default: 20 },
      },
      required: ['query'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => ({ results: searchSkills(args.query, args.limit ?? 20) }),
  },
  {
    name: 'panda_skill_read',
    description: 'Read one skill by id returned from panda_skills_search. Returns the SKILL.md text (capped at 200 KB).',
    inputSchema: {
      type: 'object',
      properties: { id: { type: 'string', minLength: 3, maxLength: 300, description: 'Skill id, e.g. skills/scenario-rodin' } },
      required: ['id'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => {
      const skill = readSkill(args.id);
      if (!skill) throw new ToolError('Unknown skill id. Use panda_skills_search first.');
      return skill;
    },
  },
  {
    name: 'panda_ozz_sample',
    description: 'Sample a skeletal animation with ozz-animation at a time (seconds; loops). Reads a skeleton .ozz and an animation .ozz from the bundled sample folder (for example robot_skeleton.ozz and robot_animation.ozz). Returns each joint\'s model-space position.',
    inputSchema: {
      type: 'object',
      properties: {
        skeleton: { type: 'string', minLength: 5, maxLength: 100, description: 'Skeleton file name, e.g. robot_skeleton.ozz' },
        animation: { type: 'string', minLength: 5, maxLength: 100, description: 'Animation file name, e.g. robot_animation.ozz' },
        time: { type: 'number', minimum: 0, maximum: 100000, default: 0, description: 'Time in seconds' },
      },
      required: ['skeleton', 'animation'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => sampleOzz(args),
  },
  {
    name: 'panda_sculta_eval',
    description: 'Build 3D parts with Sculta (headless polyhedral modeller) from Sculta pipe code, and return mesh checks per part: vertex and face counts, watertight, manifold errors, volume and size. Use it to check a model before exporting. Code is limited in size.',
    inputSchema: {
      type: 'object',
      properties: { code: { type: 'string', minLength: 1, maxLength: SCULTA_MAX_CODE, description: 'Sculta pipe code, e.g. the contents of a .sculta file' } },
      required: ['code'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => evalSculta(args),
  },
  {
    name: 'panda_effekseer_simulate',
    description: 'Simulate an Effekseer particle effect headless (no GPU) for a number of frames. Uses a bundled .efk test effect such as Laser02.efk or block.efk. Returns peak and final particle instance counts.',
    inputSchema: {
      type: 'object',
      properties: {
        effect: { type: 'string', minLength: 5, maxLength: 100, description: 'Effect file name, e.g. Laser02.efk' },
        frames: { type: 'integer', minimum: 1, maximum: 10000, default: 120, description: 'Frames to simulate (60 per second)' },
      },
      required: ['effect'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => simulateEffekseer(args),
  },
  {
    name: 'panda_map_anything_scene',
    description: 'Build a 3D scene (GLB) from a folder of photos with MapAnything, low-tier settings. Put photos in data/mapanything/input/<name>; the scene is written to data/mapanything/output/<name>.glb. Fewer views need less memory.',
    inputSchema: {
      type: 'object',
      properties: {
        input: { type: 'string', minLength: 1, maxLength: 64, description: 'Folder name inside data/mapanything/input' },
        maxViews: { type: 'integer', minimum: 1, maximum: 64, default: 8, description: 'Maximum photos to use (low tier default 8)' },
        device: { type: 'string', enum: ['auto', 'cpu', 'cuda'], default: 'auto' },
      },
      required: ['input'],
      additionalProperties: false,
    },
    handler: async (args) => reconstructScene(args),
  },
  {
    name: 'panda_godot_check',
    description: 'Run a headless Godot 4 check on a project in data/godot-projects/<name>: it checks each addon folder (plugin.cfg, GDExtension compatibility, plugin script). Needs Godot 4 installed; set GODOT_BIN to its path.',
    inputSchema: {
      type: 'object',
      properties: { project: { type: 'string', minLength: 1, maxLength: 64, description: 'Project folder name inside data/godot-projects' } },
      required: ['project'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => checkGodotProject(args),
  },
  {
    name: 'panda_tier_status',
    description: 'Show the GPU memory found on this machine, the best hardware tier (low, mid, high), and which local AI capabilities are allowed. Default tier is low.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    handler: async () => tierStatus(),
  },
  {
    name: 'panda_gamefactory',
    description: 'Read-only access to 3AGameFactory (vendored). Lists its asset and code pipeline entry points, and returns its agent guide (id setting-overview). It does not run generation: that needs model weights, cloud API keys and game engines.',
    inputSchema: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['list', 'guide'], default: 'list' },
        guide: { type: 'string', enum: ['setting-overview'], default: 'setting-overview' },
      },
      additionalProperties: false,
    },
    annotations: { readOnlyHint: true },
    handler: async (args) => (args.action === 'guide' ? gamefactoryGuide(args.guide ?? 'setting-overview') : { entryPoints: gamefactoryEntryPoints() }),
  },
  {
    name: 'panda_assets_list',
    description: 'List what a connected agent can use to build a game: Godot addons, the ocean water system, the particle simulator, guides, and the step-by-step workflow.',
    inputSchema: { type: 'object', properties: {}, additionalProperties: false },
    annotations: { readOnlyHint: true },
    handler: async () => assetCatalogue(),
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
    description: 'Generate a Godot 4 project (project.godot, main scene, player script, plan, export profile, README) and return it as a zip. Optional addons are copied in and enabled. Files are structurally verified; the project is NOT opened in Godot.',
    inputSchema: {
      type: 'object',
      properties: { idea: IDEA, genre: GENRE, style: STYLE, quality: QUALITY, platform: PLATFORM, use_ai: USE_AI, addons: { type: 'array', items: { type: 'string', enum: ADDON_IDS }, maxItems: ADDON_IDS.length, default: [], description: 'Godot addons to include: ' + ADDON_IDS.join(', ') }, ocean: { type: 'boolean', default: false, description: 'Include the ocean water system (res://ocean/). Add a water node in your scene to use it.' } },
      required: ['idea'],
      additionalProperties: false,
    },
    annotations: { readOnlyHint: false, destructiveHint: false },
    handler: async (args, { env }) => {
      const plan = await generatePlan({ ...args, useAI: args.use_ai, env });
      const addons = addonFiles(args.addons ?? []);
      const ocean = args.ocean ? oceanFiles() : {};
      const files = { ...buildGodotProject(plan, { plugins: addons.plugins }), ...addons.files, ...ocean };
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
  {
    name: 'panda_upload_start',
    description: 'Start uploading a project zip in parts (max 200 MB total, 8 MB per part). Send the parts with panda_upload_chunk, then call panda_upload_finish. Set replace to overwrite an existing project of the same name.',
    inputSchema: { type: 'object', properties: {
      project: { type: 'string', minLength: 2, maxLength: 64, description: 'Project folder name: lowercase letters, digits, "-" or "_"' },
      parts: { type: 'integer', minimum: 1, maximum: LIMITS.maxParts, description: 'Number of parts the zip is split into' },
      replace: { type: 'boolean', default: false },
      sha256: { type: 'string', description: 'Optional sha256 (hex) of the whole zip, checked at finish' },
    }, required: ['project', 'parts'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, title: 'Start project upload' },
    handler: async (args) => uploadStart(args),
  },
  {
    name: 'panda_upload_chunk',
    description: 'Send one part of a project zip (base64). Parts can arrive in any order; resend a part safely.',
    inputSchema: { type: 'object', properties: {
      uploadId: { type: 'string', minLength: 32, maxLength: 32 },
      index: { type: 'integer', minimum: 0, maximum: LIMITS.maxParts - 1 },
      data: { type: 'string', minLength: 4, maxLength: 11 * 1024 * 1024, description: 'Base64 of this part' },
    }, required: ['uploadId', 'index', 'data'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, title: 'Send upload part' },
    handler: async (args) => uploadChunk(args),
  },
  {
    name: 'panda_upload_finish',
    description: 'Join the parts, check the zip (project.godot present, safe paths, size limits) and unpack it into the project folder.',
    inputSchema: { type: 'object', properties: { uploadId: { type: 'string', minLength: 32, maxLength: 32 } }, required: ['uploadId'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, title: 'Finish project upload' },
    handler: async (args) => uploadFinish(args),
  },
  {
    name: 'panda_project_list',
    description: 'List the files in a project folder with their sizes.',
    inputSchema: { type: 'object', properties: { project: { type: 'string', minLength: 2, maxLength: 64 } }, required: ['project'], additionalProperties: false },
    annotations: { readOnlyHint: true, title: 'List project files' },
    handler: async (args) => projectList(args),
  },
  {
    name: 'panda_project_read',
    description: 'Read one file from a project. Text files (.gd, .tscn, .tres, .godot, .json, ...) come back as utf8; others as base64.',
    inputSchema: { type: 'object', properties: { project: { type: 'string', minLength: 2, maxLength: 64 }, path: { type: 'string', minLength: 1, maxLength: 300 } }, required: ['project', 'path'], additionalProperties: false },
    annotations: { readOnlyHint: true, title: 'Read project file' },
    handler: async (args) => projectRead(args),
  },
  {
    name: 'panda_project_write',
    description: 'Create or overwrite one file in a project. Paths must be relative, use "/", and stay inside the project. Use encoding "base64" for binary files such as .glb, .png or .ogg.',
    inputSchema: { type: 'object', properties: {
      project: { type: 'string', minLength: 2, maxLength: 64 },
      path: { type: 'string', minLength: 1, maxLength: 300 },
      content: { type: 'string', maxLength: 52428800 },
      encoding: { type: 'string', enum: ['utf8', 'base64'], default: 'utf8' },
    }, required: ['project', 'path', 'content'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: false, title: 'Write project file' },
    handler: async (args) => projectWrite(args),
  },
  {
    name: 'panda_project_delete',
    description: 'Delete one file from a project. Folders are kept.',
    inputSchema: { type: 'object', properties: { project: { type: 'string', minLength: 2, maxLength: 64 }, path: { type: 'string', minLength: 1, maxLength: 300 } }, required: ['project', 'path'], additionalProperties: false },
    annotations: { readOnlyHint: false, destructiveHint: true, title: 'Delete project file' },
    handler: async (args) => projectDelete(args),
  },
  {
    name: 'panda_project_export',
    description: 'Package the whole project as a zip (base64). Godot cache folders (.godot) are left out. Limit 200 MB.',
    inputSchema: { type: 'object', properties: { project: { type: 'string', minLength: 2, maxLength: 64 } }, required: ['project'], additionalProperties: false },
    annotations: { readOnlyHint: true, title: 'Export project zip' },
    handler: async (args) => projectExport(args),
  },
  {
    name: 'panda_godot_screenshot',
    description: 'Render the project main scene with real Godot and return a PNG so you can see it. Needs Godot 4 (GODOT_BIN); set PANDA_XVFB=1 on a server without a screen. Use frames to wait longer before the picture is taken.',
    inputSchema: { type: 'object', properties: {
      project: { type: 'string', minLength: 2, maxLength: 64 },
      frames: { type: 'integer', minimum: 1, maximum: 600, default: 60, description: 'Frames to render before saving' },
      name: { type: 'string', minLength: 1, maxLength: 40, default: 'shot' },
    }, required: ['project'], additionalProperties: false },
    annotations: { readOnlyHint: true, title: 'Screenshot project' },
    handler: async (args, { env }) => godotScreenshot({ ...args, env }),
    summarize: (out) => `Screenshot ${out.name}.png (${out.bytes} bytes) saved to ${out.path}`,
    toContent: (out, text) => [{ type: 'image', data: out.pngBase64, mimeType: 'image/png' }, { type: 'text', text }],
  },
];

export const TOOL_BY_NAME = Object.fromEntries(TOOLS.map((t) => [t.name, t]));
export { GENRES, STYLES, QUALITY_PROFILES };

// ---- external MCP bridges: godot-ai (HTTP) and mcp-for-blender (stdio) ----

const bridgeCache = new Map();

const BRIDGES = [
  {
    prefix: 'godot_',
    name: 'godot',
    configKey: (env) => (env.GODOT_AI_MCP_URL ? `http:${env.GODOT_AI_MCP_URL}` : null),
    create: (env) => createGodotAiBridge({ url: env.GODOT_AI_MCP_URL, token: env.GODOT_AI_HTTP_CAPABILITY || undefined, prefix: 'godot_' }),
    hint: 'Set GODOT_AI_MCP_URL to connect godot-ai.',
  },
  {
    prefix: 'blender_',
    name: 'blender',
    configKey: (env) => (env.BLENDER_MCP_COMMAND ? `stdio:${env.BLENDER_MCP_COMMAND}|${env.BLENDER_MCP_ARGS ?? ''}|${env.BLENDER_MCP_CWD ?? ''}` : null),
    create: (env) => createStdioMcpBridge({
      command: env.BLENDER_MCP_COMMAND,
      args: parseStringArray(env.BLENDER_MCP_ARGS, 'BLENDER_MCP_ARGS'),
      cwd: env.BLENDER_MCP_CWD || undefined,
      prefix: 'blender_',
    }),
    hint: 'Set BLENDER_MCP_COMMAND (and BLENDER_MCP_ARGS as a JSON array of strings) to connect mcp-for-blender.',
  },
];

function parseStringArray(raw, label) {
  if (!raw) return [];
  let value;
  try { value = JSON.parse(raw); } catch { throw new ToolError(`${label} is not valid JSON`); }
  if (!Array.isArray(value) || !value.every((x) => typeof x === 'string')) throw new ToolError(`${label} must be a JSON array of strings`);
  return value;
}

// After a bridge fails, wait before trying it again, so a server that won't start
// is not restarted on every request.
const RETRY_AFTER_MS = 30_000;
const failedAt = new WeakMap();

function recentlyFailed(bridge, now = Date.now()) {
  const t = failedAt.get(bridge);
  return t !== undefined && now - t < RETRY_AFTER_MS;
}

// One bridge per distinct configuration, so each child process or connection is reused.
function bridgeFor(spec, env) {
  const key = spec.configKey(env);
  if (!key) return null;
  if (!bridgeCache.has(key)) bridgeCache.set(key, spec.create(env));
  return bridgeCache.get(key);
}

const toBridgeTool = (bridge, upstream) => ({
  ...upstream,
  passthrough: true, // the external server validates its own arguments
  handler: (args) => bridge.callTool(upstream.upstreamName, args),
});

// All callable tools for this environment. A bridge that is down contributes no tools,
// so panda's own tools keep working.
export async function listAllTools(env = process.env) {
  const extra = [];
  for (const spec of BRIDGES) {
    const bridge = bridgeFor(spec, env);
    if (!bridge) continue;
    if (recentlyFailed(bridge)) continue;
    try {
      for (const t of await bridge.listTools()) extra.push(toBridgeTool(bridge, t));
    } catch {
      failedAt.set(bridge, Date.now()); // unreachable: its tools are left out; panda_status explains why
    }
  }
  return [...TOOLS, ...extra];
}

// Resolve one tool by name. Bridge tools are looked up only when the name has a bridge prefix.
export async function resolveTool(name, env = process.env) {
  if (TOOL_BY_NAME[name]) return TOOL_BY_NAME[name];
  const spec = BRIDGES.find((s) => name.startsWith(s.prefix));
  if (!spec) return null;
  const bridge = bridgeFor(spec, env);
  if (!bridge || recentlyFailed(bridge)) return null;
  try {
    const upstream = (await bridge.listTools()).find((t) => t.name === name);
    return upstream ? toBridgeTool(bridge, upstream) : null;
  } catch (err) {
    failedAt.set(bridge, Date.now());
    throw err;
  }
}

// Status of every configured bridge, keyed by short name ("godot", "blender").
export async function externalStatus(env = process.env) {
  const out = {};
  for (const spec of BRIDGES) {
    const bridge = bridgeFor(spec, env);
    if (!bridge) { out[spec.name] = { configured: false, hint: spec.hint }; continue; }
    if (recentlyFailed(bridge)) { out[spec.name] = { configured: true, state: 'unreachable', reason: 'failed recently; retrying shortly' }; continue; }
    out[spec.name] = await bridge.status();
    if (out[spec.name].state !== 'connected') failedAt.set(bridge, Date.now());
  }
  return out;
}

// Stops any stdio child processes started for bridges (used on shutdown and in tests).
export function closeExternalBridges() {
  for (const bridge of bridgeCache.values()) bridge.close?.();
  bridgeCache.clear();
}
