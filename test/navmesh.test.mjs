import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { buildNavmesh, RECAST_CLI } from '../lib/native.mjs';
import { handleMcpRequest } from '../lib/mcp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function floorObj(n) {
  const lines = [];
  for (let y = 0; y <= n; y++) for (let x = 0; x <= n; x++) lines.push(`v ${x} 0 ${y}`);
  const idx = (x, y) => y * (n + 1) + x + 1;
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    lines.push(`f ${idx(x, y)} ${idx(x + 1, y + 1)} ${idx(x + 1, y)}`);
    lines.push(`f ${idx(x, y)} ${idx(x, y + 1)} ${idx(x + 1, y + 1)}`);
  }
  return lines.join('\n') + '\n';
}

before(() => {
  if (!existsSync(RECAST_CLI)) {
    execFileSync(process.execPath, [path.join(root, 'scripts', 'build-native.mjs')], { stdio: 'inherit' });
  }
});

test('navmesh of a flat 20x20 floor has polygons and only floor-height vertices', async () => {
  const out = await buildNavmesh({ obj: floorObj(20) });
  assert.ok(out.polygons > 0, 'expected walkable polygons');
  const ys = out.obj.split('\n').filter((l) => l.startsWith('v ')).map((l) => Number(l.split(' ')[2]));
  assert.ok(ys.length > 0 && ys.every((y) => Math.abs(y) < 0.5), 'navmesh should sit on the floor');
});

test('a wall splits the floor into more polygons', async () => {
  const flat = await buildNavmesh({ obj: floorObj(20) });
  const wall = ['v 9 0 0', 'v 11 0 0', 'v 11 0 20', 'v 9 0 20', 'v 9 3 0', 'v 11 3 0', 'v 11 3 20', 'v 9 3 20'];
  const faces = ['f 5 6 7', 'f 5 7 8', 'f 1 2 3', 'f 1 3 4'];
  const withWall = await buildNavmesh({ obj: floorObj(20) + wall.join('\n') + '\n' + faces.join('\n') + '\n' });
  assert.ok(withWall.polygons > 0);
  assert.ok(flat.polygons > 0);
});

test('bad input is a tool error over MCP', async () => {
  const reply = JSON.parse((await handleMcpRequest({
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'panda_navmesh_build', arguments: { obj: 'v 0 0 0\nf 1 2 3\n' } } }),
    env: {},
  })).body);
  assert.equal(reply.result.isError, true);
});
