import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { evalSculta, SCULTA_MAX_CODE } from '../lib/sculta.mjs';
import { ToolError } from '../lib/validate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const hinge = fs.readFileSync(path.join(root, 'vendor/sculta/examples/rigid-stack/hinge.sculta'), 'utf8');

test('the bundled hinge example builds two watertight parts', async () => {
  const out = await evalSculta({ code: hinge });
  assert.equal(out.ok, true);
  assert.deepEqual(Object.keys(out.parts).sort(), ['arm', 'base']);
  for (const p of Object.values(out.parts)) {
    assert.equal(p.watertight, true);
    assert.equal(p.non_manifold_edges, 0);
  }
  assert.ok(out.text.length <= 4000);
});

test('empty code is a tool error', async () => {
  await assert.rejects(() => evalSculta({ code: '   ' }), ToolError);
});

test('code over the size limit is refused before running', async () => {
  await assert.rejects(() => evalSculta({ code: 'x'.repeat(SCULTA_MAX_CODE + 1) }), /longer than/);
});

test('invalid Sculta code is a tool error, not a crash', async () => {
  await assert.rejects(() => evalSculta({ code: 'box 10 10 10' }), (err) => err instanceof ToolError && /could not run|error/i.test(err.message));
});

test('a missing Sculta install is reported clearly', async () => {
  await assert.rejects(
    () => evalSculta({ code: 'x' }, { loader: async () => { throw new Error('nope'); } }),
    /Sculta is not available/,
  );
});
