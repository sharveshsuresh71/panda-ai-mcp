import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { reconstructScene, MAPANYTHING_INPUT } from '../lib/mapanything.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fake = path.join(root, 'test', 'fixtures', 'fake-mapanything.py');
const env = { ...process.env, MAPANYTHING_SCRIPT: fake, MAPANYTHING_PYTHON: 'python3' };
const folder = 'unit-test-room';

before(() => {
  mkdirSync(path.join(MAPANYTHING_INPUT, folder), { recursive: true });
  writeFileSync(path.join(MAPANYTHING_INPUT, folder, 'a.jpg'), 'x');
});
after(() => rmSync(path.join(MAPANYTHING_INPUT, folder), { recursive: true, force: true }));

test('runs the low-tier runner and returns the output GLB path', async () => {
  const out = await reconstructScene({ input: folder, maxViews: 8 }, env);
  assert.equal(out.ok, true);
  assert.equal(out.output, 'data/mapanything/output/unit-test-room.glb');
});

test('refuses folder names with path parts', async () => {
  await assert.rejects(reconstructScene({ input: '../secrets' }, env), /folder name/);
});

test('a missing input folder gives a clear error', async () => {
  await assert.rejects(reconstructScene({ input: 'no-such-folder' }, env), /No input folder named/);
});

test('max views outside 1 to 64 is refused by the runner', async () => {
  await assert.rejects(reconstructScene({ input: folder, maxViews: 99 }, env), /between 1 and 64/);
});
