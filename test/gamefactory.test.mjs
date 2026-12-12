import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { gamefactoryEntryPoints, gamefactoryGuide, GF_ROOT } from '../lib/gamefactory.mjs';

const present = existsSync(GF_ROOT);

test('lists the nine gamefactory pipeline entry points, all runnable', { skip: !present && 'vendor/gamefactory not in this checkout' }, () => {
  const eps = gamefactoryEntryPoints();
  assert.equal(eps.length, 9);
  assert.ok(eps.some((e) => e.id === 'assets_gen/gen_3d_object'));
  assert.ok(eps.every((e) => e.runnable));
});

test('returns the setting overview guide, capped in size', { skip: !present && 'vendor/gamefactory not in this checkout' }, () => {
  const g = gamefactoryGuide('setting-overview');
  assert.ok(g.text.length > 0 && g.text.length <= 12000);
});

test('unknown guide ids are refused, never treated as paths', () => {
  assert.throws(() => gamefactoryGuide('../../package.json'), /Unknown guide/);
});
