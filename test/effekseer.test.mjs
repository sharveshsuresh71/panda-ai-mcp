import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { simulateEffekseer, EFFEKSEER_CLI } from '../lib/native.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

before(() => {
  if (!existsSync(EFFEKSEER_CLI)) execFileSync(process.execPath, [path.join(root, 'scripts', 'build-native.mjs')], { stdio: 'inherit' });
});

test('simulates a bundled effect and reports particle counts', async () => {
  const out = await simulateEffekseer({ effect: 'Laser02.efk', frames: 60 });
  assert.equal(out.frames, 60);
  assert.ok(out.peakInstances > 0);
  assert.ok(out.finalInstances >= 0 && out.finalInstances <= out.peakInstances);
});

test('paths are refused: only plain .efk names', async () => {
  await assert.rejects(simulateEffekseer({ effect: '../../package.json' }), /plain \.efk/);
});

test('an unknown bundled name is a clear error', async () => {
  await assert.rejects(simulateEffekseer({ effect: 'nothere.efk' }), /No bundled effect/);
});
