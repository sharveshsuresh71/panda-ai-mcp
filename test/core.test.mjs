import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync, strFromU8 } from 'fflate';
import { validateArgs, ValidationError } from '../lib/validate.mjs';
import { analyzeIdea, generatePlan } from '../lib/planner.mjs';
import { buildGodotProject, verifyProjectFiles } from '../lib/godot.mjs';
import { buildZip } from '../lib/zip.mjs';
import { handleMcpRequest } from '../lib/mcp.mjs';
import { completeJSON, configuredOrder } from '../lib/providers.mjs';
import { visualSpec, godotColor } from '../lib/visual.mjs';

const rpc = (method, params, id = 1) => JSON.stringify({ jsonrpc: '2.0', id, method, params });
const call = (name, args, env = {}) => handleMcpRequest({ rawBody: rpc('tools/call', { name, arguments: args }), env });

test('validator rejects unknown fields, bad enums and short strings', () => {
  const schema = { type: 'object', properties: { g: { type: 'string', enum: ['a', 'b'] }, s: { type: 'string', minLength: 5 } }, additionalProperties: false };
  assert.throws(() => validateArgs(schema, { g: 'a', s: 'xxxxx', extra: 1 }), ValidationError);
  assert.throws(() => validateArgs(schema, { g: 'z', s: 'xxxxx' }), /one of/);
  assert.throws(() => validateArgs(schema, { g: 'a', s: 'xx' }), /at least 5/);
  assert.deepEqual(validateArgs(schema, { g: 'a', s: 'xxxxx' }), { g: 'a', s: 'xxxxx' });
});

test('idea analysis detects genre and style with word boundaries', () => {
  const a = analyzeIdea('A scary haunted manor where a monster hunts you in the dark, creepy and cinematic.');
  assert.equal(a.suggestedGenre, 'horror');
  assert.equal(a.suggestedStyle, 'realistic');
  assert.equal(a.styleDetectedFromText, true);
  const b = analyzeIdea('A cartoon voxel world where you carry blocks');
  assert.equal(b.suggestedStyle, 'stylized');
});

test('plan is deterministic and marks generated vs planned scenes honestly', async () => {
  const p1 = await generatePlan({ idea: 'Explore a misty valley full of ancient ruins', style: 'stylized', quality: 'LOW' });
  const p2 = await generatePlan({ idea: 'Explore a misty valley full of ancient ruins', style: 'stylized', quality: 'LOW' });
  assert.deepEqual(p1, p2);
  assert.equal(p1.genre.id, 'exploration');
  assert.equal(p1.quality.shadows, false);
  assert.equal(p1.scenes[0].status, 'generated');
  assert.ok(p1.scenes.slice(1).every((s) => s.status === 'planned'));
  assert.equal(p1.aiRefinement.status, 'not_requested');
});

test('AI refinement without keys reports no provider and does not fail', async () => {
  const plan = await generatePlan({ idea: 'A racing game with fast cars on a track', useAI: true, env: {} });
  assert.equal(plan.aiRefinement.status, 'no_provider_configured');
  assert.equal(plan.generatedBy, 'deterministic-planner');
});

test('provider order only includes configured providers and never exposes keys', () => {
  assert.deepEqual(configuredOrder({}), []);
  assert.deepEqual(configuredOrder({ GEMINI_API_KEY: 'k' }), ['gemini']);
});

test('Godot project generates and passes structural verification', async () => {
  const plan = await generatePlan({ idea: 'Sci-fi station exploration with robots', style: 'realistic', quality: 'HIGH' });
  const files = buildGodotProject(plan);
  assert.ok(files['project.godot'].includes('run/main_scene="res://scenes/main.tscn"'));
  assert.ok(files['project.godot'].includes('renderer/rendering_method="forward_plus"'));
  assert.ok(files['scenes/main.tscn'].includes('[gd_scene load_steps=7 format=3]'));
  assert.ok(files['scenes/main.tscn'].includes('shadow_enabled = true'));
  assert.deepEqual(verifyProjectFiles(files), { passed: true, problems: [] });
});

test('verification catches a missing script reference', async () => {
  const files = buildGodotProject(await generatePlan({ idea: 'A fantasy kingdom quest with dragons' }));
  delete files['scripts/player.gd'];
  const res = verifyProjectFiles(files);
  assert.equal(res.passed, false);
  assert.match(res.problems[0], /missing scripts\/player\.gd/);
});

test('zip round-trips the project files', async () => {
  const files = buildGodotProject(await generatePlan({ idea: 'A calm city building game with zoning' }));
  const out = unzipSync(buildZip(files));
  assert.deepEqual(Object.keys(out).sort(), Object.keys(files).sort());
  assert.equal(strFromU8(out['project.godot']), files['project.godot']);
});

test('godot colour literal conversion', () => {
  assert.equal(godotColor('#FFFFFF'), 'Color(1.000, 1.000, 1.000, 1)');
  assert.equal(godotColor('#000000'), 'Color(0.000, 0.000, 0.000, 1)');
});

test('MCP initialize, tools/list and notifications', async () => {
  const init = JSON.parse((await handleMcpRequest({ rawBody: rpc('initialize', { protocolVersion: '2025-06-18' }) })).body);
  assert.equal(init.result.protocolVersion, '2025-06-18');
  assert.ok(init.result.capabilities.tools);
  const list = JSON.parse((await handleMcpRequest({ rawBody: rpc('tools/list', {}) })).body);
  const names = list.result.tools.map((t) => t.name);
  assert.deepEqual(names, ['panda_status', 'panda_projects', 'panda_mesh_simplify', 'panda_navmesh_build', 'panda_physics_simulate', 'panda_skills_search', 'panda_skill_read', 'panda_ozz_sample', 'panda_sculta_eval', 'panda_effekseer_simulate', 'panda_map_anything_scene', 'panda_godot_check', 'panda_tier_status', 'panda_gamefactory', 'panda_assets_list', 'panda_analyze_game_idea', 'panda_select_genre', 'panda_set_visual_style', 'panda_generate_game_plan', 'panda_create_game_project', 'panda_upload_start', 'panda_upload_chunk', 'panda_upload_finish', 'panda_project_list', 'panda_project_read', 'panda_project_write', 'panda_project_delete', 'panda_project_export', 'panda_godot_screenshot']);
  const note = await handleMcpRequest({ rawBody: JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) });
  assert.equal(note.status, 202);
});

test('MCP tools/call: validation errors come back as tool errors', async () => {
  const r = JSON.parse((await call('panda_select_genre', { genre: 'nope' })).body);
  assert.equal(r.result.isError, true);
  assert.match(r.result.content[0].text, /one of/);
});

test('MCP unknown method, unknown tool, parse error', async () => {
  assert.equal(JSON.parse((await handleMcpRequest({ rawBody: rpc('resources/list', {}) })).body).error.code, -32601);
  assert.equal(JSON.parse((await call('panda_fake', {})).body).error.code, -32602);
  assert.equal(JSON.parse((await handleMcpRequest({ rawBody: '{bad' })).body).error.code, -32700);
});

test('create_game_project returns a completed, verified zip', async () => {
  const r = JSON.parse((await call('panda_create_game_project', { idea: 'A voxel sandbox where you build castles', style: 'stylized' })).body);
  const out = r.result.structuredContent;
  assert.equal(r.result.isError, false);
  assert.equal(out.status, 'completed');
  assert.equal(out.verification.structural, 'passed');
  assert.equal(out.verification.godotEditor, 'not_run');
  const unzipped = unzipSync(Buffer.from(out.zip_base64, 'base64'));
  assert.ok(unzipped['project.godot']);
});

test('auth: bearer token enforced when PANDA_MCP_TOKEN is set', async () => {
  const env = { PANDA_MCP_TOKEN: 'secret-token' };
  const denied = await handleMcpRequest({ rawBody: rpc('ping', {}), headers: {}, env });
  assert.equal(denied.status, 401);
  const ok = await handleMcpRequest({ rawBody: rpc('ping', {}), headers: { authorization: 'Bearer secret-token' }, env });
  assert.equal(ok.status, 200);
});

test('status never reveals provider keys', async () => {
  const r = JSON.parse((await call('panda_status', {}, { GROQ_API_KEY: 'gsk_supersecret' })).body);
  assert.equal(r.result.isError, false);
  assert.equal(JSON.stringify(r).includes('gsk_supersecret'), false);
  assert.equal(r.result.structuredContent.providers.groq.configured, true);
});

test('completeJSON with no providers returns a structured reason', async () => {
  const res = await completeJSON('x', {});
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'no_provider_configured');
});

test('visualSpec rejects unknown style', () => {
  assert.throws(() => visualSpec('cubist', 'LOW'));
});

test('production refuses to serve /mcp without PANDA_MCP_TOKEN', async () => {
  const res = await handleMcpRequest({ rawBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }), env: { NODE_ENV: 'production' } });
  assert.equal(res.status, 503);
});

test('production serves /mcp when a token is set and the caller sends it', async () => {
  const env = { NODE_ENV: 'production', PANDA_MCP_TOKEN: 'secret-token-123' };
  const denied = await handleMcpRequest({ rawBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' }), env, headers: {} });
  assert.equal(denied.status, 401);
  const ok = await handleMcpRequest({ rawBody: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'ping' }), env, headers: { authorization: 'Bearer secret-token-123' } });
  assert.equal(ok.status, 200);
});
