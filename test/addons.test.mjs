import { test } from 'node:test';
import assert from 'node:assert/strict';
import { unzipSync } from 'fflate';
import { addonFiles, ADDON_IDS } from '../lib/addons.mjs';
import { ToolError } from '../lib/validate.mjs';
import { resolveTool } from '../lib/tools.mjs';

test('registry lists only the addons that pass the load test', () => {
  assert.deepEqual([...ADDON_IDS].sort(), ['dialogic', 'effekseer', 'godot-rapier', 'phantom-camera', 'scatter', 'spatial-gardener', 'terrain3d', 'waterways']);
});

test('phantom-camera files are copied byte-for-byte into addons/', () => {
  const { files, plugins } = addonFiles(['phantom-camera']);
  assert.ok(files['addons/phantom_camera/plugin.cfg'] instanceof Uint8Array);
  assert.deepEqual(plugins, ['res://addons/phantom_camera/plugin.cfg']);
  assert.ok(Object.keys(files).every((p) => p.startsWith('addons/phantom_camera/')));
});

test('no addons requested means no addon files', () => {
  assert.deepEqual(addonFiles([]), { files: {}, plugins: [] });
});

test('unknown addon id is a tool error', () => {
  assert.throws(() => addonFiles(['no-such-addon']), ToolError);
});

test('create_game_project with phantom-camera enables the plugin and includes it in the zip', async () => {
  const tool = await resolveTool('panda_create_game_project');
  const out = await tool.handler({ idea: 'a small platformer with coins', use_ai: false, addons: ['phantom-camera'] }, { env: {} });
  const zip = unzipSync(Buffer.from(out.zip_base64, 'base64'));
  assert.ok(zip['addons/phantom_camera/plugin.cfg'], 'plugin.cfg in zip');
  const cfg = Buffer.from(zip['project.godot']).toString('utf8');
  assert.match(cfg, /\[editor_plugins\][\s\S]*res:\/\/addons\/phantom_camera\/plugin\.cfg/);
  assert.equal(out.verification.structural, 'passed');
});

test('create_game_project without addons has no editor_plugins section', async () => {
  const tool = await resolveTool('panda_create_game_project');
  const out = await tool.handler({ idea: 'a small platformer with coins', use_ai: false }, { env: {} });
  const zip = unzipSync(Buffer.from(out.zip_base64, 'base64'));
  assert.equal(Object.keys(zip).some((p) => p.startsWith('addons/')), false);
  assert.doesNotMatch(Buffer.from(zip['project.godot']).toString('utf8'), /editor_plugins/);
});

test('phantom-camera update checker is patched in the copy, not in vendor/', () => {
  const { files } = addonFiles(['phantom-camera']);
  const text = Buffer.from(files['addons/phantom_camera/scripts/panel/updater/update_button.gd']).toString('utf8');
  assert.match(text, /var response = JSON\.parse_string/);
  assert.doesNotMatch(text, /var response: Array = JSON\.parse_string/);
});

test('terrain3d is included with only Windows x86_64 libraries', () => {
  const { files, plugins } = addonFiles(['terrain3d']);
  assert.deepEqual(plugins, ['res://addons/terrain_3d/plugin.cfg']);
  const libs = Object.keys(files).filter((p) => p.includes('/bin/'));
  assert.ok(libs.length >= 1 && libs.every((p) => p.includes('windows') && p.includes('x86_64')), libs.join(', '));
  const cfg = Buffer.from(files['addons/terrain_3d/terrain.gdextension']).toString('utf8');
  assert.doesNotMatch(cfg, /linux\.|macos\.|android\.|ios\./);
});

test('godot-rapier has no editor plugin entry and ships the Windows DLL', () => {
  const { files, plugins } = addonFiles(['godot-rapier']);
  assert.deepEqual(plugins, []);
  assert.ok(Object.keys(files).some((p) => p.endsWith('libgodot_rapier.windows.x86_64-pc-windows-msvc.dll')));
});

test('waterways and spatial-gardener are wired with their editor plugins', () => {
  const { plugins } = addonFiles(['waterways', 'spatial-gardener']);
  assert.deepEqual(plugins, ['res://addons/waterways/plugin.cfg', 'res://addons/dreadpon.spatial_gardener/plugin.cfg']);
});
test('scatter (Proton Scatter) is wired with its editor plugin', () => {
  const { files, plugins } = addonFiles(['scatter']);
  assert.deepEqual(plugins, ['res://addons/proton_scatter/plugin.cfg']);
  assert.ok(files['addons/proton_scatter/plugin.cfg'] instanceof Uint8Array);
});
