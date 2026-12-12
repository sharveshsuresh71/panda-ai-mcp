import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { simplifyObj, MESHOPT_CLI } from '../lib/native.mjs';
import { handleMcpRequest } from '../lib/mcp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function gridObj(n) {
  const lines = [];
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) lines.push(`v ${x} ${y} ${(Math.sin(x / 3) + Math.cos(y / 3)).toFixed(4)}`);
  const idx = (x, y) => y * (n + 1) + x + 1;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    lines.push(`f ${idx(x, y)} ${idx(x + 1, y)} ${idx(x + 1, y + 1)}`);
    lines.push(`f ${idx(x, y)} ${idx(x + 1, y + 1)} ${idx(x, y + 1)}`);
  }
  return lines.join('\n') + '\n';
}

before(() => {
  if (!existsSync(MESHOPT_CLI)) {
    execFileSync(process.execPath, [path.join(root, 'scripts', 'build-native.mjs')], { stdio: 'inherit' });
  }
});

test('simplify reduces a 40x40 grid to about the requested ratio', async () => {
  const out = await simplifyObj({ obj: gridObj(40), ratio: 0.25 });
  assert.equal(out.triangles_in, 3200);
  assert.ok(out.triangles_out <= 800 && out.triangles_out >= 600, `got ${out.triangles_out}`);
  const faces = out.obj.split('\n').filter((l) => l.startsWith('f ')).length;
  assert.equal(faces, out.triangles_out);
});

test('simplified OBJ references only valid vertices', async () => {
  const out = await simplifyObj({ obj: gridObj(20), ratio: 0.5 });
  const verts = out.obj.split('\n').filter((l) => l.startsWith('v ')).length;
  for (const line of out.obj.split('\n').filter((l) => l.startsWith('f '))) {
    for (const n of line.slice(2).split(' ').map(Number)) assert.ok(n >= 1 && n <= verts);
  }
});

test('bad input comes back as a tool error, not a crash', async () => {
  const reply = JSON.parse((await handleMcpRequest({
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'panda_mesh_simplify', arguments: { obj: 'v 0 0 0\nf 1 2 3\n' } } }),
    env: {},
  })).body);
  assert.equal(reply.result.isError, true);
  assert.match(reply.result.content[0].text, /no triangles|out of range/);
});

test('MCP tool returns stats as text and the OBJ in structured content', async () => {
  const reply = JSON.parse((await handleMcpRequest({
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'panda_mesh_simplify', arguments: { obj: gridObj(10), ratio: 0.5 } } }),
    env: {},
  })).body);
  assert.equal(reply.result.isError, false);
  assert.match(reply.result.content[0].text, /triangles_out/);
  assert.ok(!reply.result.content[0].text.includes('\nv '));
  assert.ok(reply.result.structuredContent.obj.includes('\nf '));
});

test('invalid ratio is rejected by validation', async () => {
  const reply = JSON.parse((await handleMcpRequest({
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'panda_mesh_simplify', arguments: { obj: gridObj(4), ratio: 5 } } }),
    env: {},
  })).body);
  assert.equal(reply.result.isError, true);
});
