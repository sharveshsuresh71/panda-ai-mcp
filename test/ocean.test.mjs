import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { oceanFiles, OCEAN_DIR } from '../lib/ocean.mjs';

const present = existsSync(OCEAN_DIR);

test('ocean subset has the water scripts, shaders and low mesh, with the license', { skip: !present && 'ocean subset not in this checkout' }, () => {
  const files = oceanFiles();
  const names = Object.keys(files);
  assert.ok(names.includes('ocean/assets/water/water.gd'));
  assert.ok(names.includes('ocean/assets/water/clipmap_low.obj'));
  assert.ok(names.includes('ocean/LICENSE'));
  assert.ok(names.some((n) => n.endsWith('.gdshader')));
});

test('ocean subset is small and does not include the high-detail mesh', { skip: !present && 'ocean subset not in this checkout' }, () => {
  const files = oceanFiles();
  const total = Object.values(files).reduce((a, b) => a + b.length, 0);
  assert.ok(total < 5 * 1024 * 1024, `ocean subset is ${total} bytes`);
  assert.ok(!Object.keys(files).some((n) => n.includes('clipmap_high')));
  const water = Buffer.from(files['ocean/assets/water/water.gd']).toString('utf8');
  assert.ok(!water.includes('clipmap_high'));
  assert.ok(!water.includes('res://assets/'));
});
