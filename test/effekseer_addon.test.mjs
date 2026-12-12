import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { addonFiles } from '../lib/addons.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const present = existsSync(path.join(root, 'vendor', 'effekseer-godot-windows', 'addons', 'effekseer', 'effekseer.gdextension'));

test('effekseer addon uses only Windows binaries and loads its plugin', { skip: !present && 'vendor/effekseer-godot-windows not in this checkout yet' }, () => {
  const { files, plugins } = addonFiles(['effekseer']);
  assert.deepEqual(plugins, ['res://addons/effekseer/plugin.cfg']);
  assert.ok(Object.keys(files).some((p) => p.endsWith('libeffekseer.x86_64.dll')));
  assert.ok(!Object.keys(files).some((p) => /bin\/(macos|ios|android|web|linux)\//.test(p)));
});
