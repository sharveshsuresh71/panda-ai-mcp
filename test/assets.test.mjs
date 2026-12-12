import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assetCatalogue } from '../lib/assets.mjs';

test('catalogue lists every addon with a how-to-use hint', () => {
  const c = assetCatalogue();
  assert.ok(c.addons.length >= 8);
  assert.ok(c.addons.every((a) => a.use.includes(a.id)));
});

test('catalogue has the workflow steps and guides an agent needs', () => {
  const c = assetCatalogue();
  assert.equal(c.workflow.length, 3);
  assert.ok(c.guides.some((g) => g.id === 'setting-overview'));
  assert.equal(typeof c.ocean.available, 'boolean');
});
