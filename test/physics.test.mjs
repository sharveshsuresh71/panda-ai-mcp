import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { simulatePhysics, JOLT_CLI } from '../lib/native.mjs';
import { handleMcpRequest } from '../lib/mcp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

before(() => {
  if (!existsSync(JOLT_CLI)) execFileSync(process.execPath, [path.join(root, 'scripts', 'build-native.mjs')], { stdio: 'inherit' });
});

test('a sphere dropped onto a floor settles on top of it', async () => {
  const out = await simulatePhysics({
    bodies: [
      { shape: 'box', motion: 'static', position: [0, -0.5, 0], halfExtents: [10, 0.5, 10] },
      { shape: 'sphere', motion: 'dynamic', position: [0, 4, 0], radius: 0.5 },
    ],
    steps: 240,
  });
  assert.equal(out.bodies.length, 1);
  const y = out.bodies[0].position[1];
  assert.ok(y > 0.35 && y < 0.6, `sphere should rest near y=0.5, got ${y}`);
});

test('bad body is a tool error over MCP', async () => {
  const reply = JSON.parse((await handleMcpRequest({
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'panda_physics_simulate', arguments: { bodies: [{ shape: 'cone', motion: 'dynamic', position: [0, 1, 0] }] } } }),
    env: {},
  })).body);
  assert.equal(reply.result.isError, true);
});

test('a valid simulation runs over MCP', async () => {
  const reply = JSON.parse((await handleMcpRequest({
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'panda_physics_simulate', arguments: { bodies: [
      { shape: 'box', motion: 'static', position: [0, -0.5, 0], halfExtents: [5, 0.5, 5] },
      { shape: 'box', motion: 'dynamic', position: [0, 3, 0], halfExtents: [0.5, 0.5, 0.5] },
    ], steps: 200 } } }),
    env: {},
  })).body);
  assert.equal(reply.result.isError, false);
  assert.equal(reply.result.structuredContent.bodies.length, 1);
});
