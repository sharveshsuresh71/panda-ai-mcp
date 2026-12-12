import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TOOLS } from '../lib/tools.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('AGENTS.md lists every PANDA tool, so agents never miss one', () => {
  const doc = readFileSync(path.join(root, 'AGENTS.md'), 'utf8');
  const missing = TOOLS.map((t) => t.name).filter((n) => !doc.includes(`\`${n}\``));
  assert.deepEqual(missing, []);
});
