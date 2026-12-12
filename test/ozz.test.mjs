import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { existsSync } from 'node:fs';
import { sampleOzz, OZZ_CLI } from '../lib/native.mjs';
import { handleMcpRequest } from '../lib/mcp.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

before(() => {
  if (!existsSync(OZZ_CLI)) execFileSync(process.execPath, [path.join(root, 'scripts', 'build-native.mjs')], { stdio: 'inherit' });
});

test('samples the robot animation into joint positions', async () => {
  const out = await sampleOzz({ skeleton: 'robot_skeleton.ozz', animation: 'robot_animation.ozz', time: 0.5 });
  assert.ok(out.joints.length > 5);
  assert.equal(out.joints[0].name, 'base');
  assert.ok(out.duration > 0);
});

test('time past the end loops back', async () => {
  const a = await sampleOzz({ skeleton: 'robot_skeleton.ozz', animation: 'robot_animation.ozz', time: 0.5 });
  const b = await sampleOzz({ skeleton: 'robot_skeleton.ozz', animation: 'robot_animation.ozz', time: 0.5 + a.duration });
  // duration is rounded to 4 decimals by the CLI, so allow a small tolerance
  b.joints.forEach((j, i) => j.position.forEach((v, k) => assert.ok(Math.abs(v - a.joints[i].position[k]) < 1e-3)));
});

test('paths are refused: only plain .ozz names', async () => {
  await assert.rejects(sampleOzz({ skeleton: '../../etc/passwd', animation: 'robot_animation.ozz' }), /plain \.ozz/);
});

test('ozz tool returns an error over MCP for a missing file', async () => {
  const reply = JSON.parse((await handleMcpRequest({
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'panda_ozz_sample', arguments: { skeleton: 'nope_skeleton.ozz', animation: 'nope_animation.ozz' } } }),
    env: {},
  })).body);
  assert.equal(reply.result.isError, true);
});
