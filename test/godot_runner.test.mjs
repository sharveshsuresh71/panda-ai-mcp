import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { rmSync, mkdirSync, writeFileSync } from 'node:fs';
import { checkGodotProject, GODOT_PROJECTS } from '../lib/godot_runner.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fake = path.join(root, 'test', 'fixtures', 'fake-godot.py');
const env = { ...process.env, GODOT_BIN: fake };

before(() => {
  mkdirSync(path.join(GODOT_PROJECTS, 'unit-check-project'), { recursive: true });
  writeFileSync(path.join(GODOT_PROJECTS, 'unit-check-project', 'project.godot'), 'config_version=5\n');
});
after(() => rmSync(path.join(GODOT_PROJECTS, 'unit-check-project'), { recursive: true, force: true }));

test('reads CHECK_PASS and CHECK_FAIL lines from the Godot run', async () => {
  const r = await checkGodotProject({ project: 'unit-check-project' }, env);
  assert.equal(r.ok, false);
  assert.deepEqual(r.passed, ['phantom_camera']);
  assert.equal(r.failed.length, 1);
  assert.ok(r.errors.some((l) => l.includes('fake parse error')));
});

test('project names with path parts are refused', async () => {
  await assert.rejects(checkGodotProject({ project: '../x' }, env), /folder name/);
});

test('a missing project gives a clear error', async () => {
  await assert.rejects(checkGodotProject({ project: 'nothere' }, env), /No Godot project/);
});

test('a missing Godot binary gives a clear error', async () => {
  await assert.rejects(checkGodotProject({ project: 'unit-check-project' }, { GODOT_BIN: '/no/such/godot' }), /Set GODOT_BIN/);
});
