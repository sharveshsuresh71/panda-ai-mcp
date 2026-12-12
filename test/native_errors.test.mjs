import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simplifyObj, buildNavmesh, sampleOzz } from '../lib/native.mjs';

test('a missing Recast binary is reported as recast_cli, not meshopt', async () => {
  await assert.rejects(buildNavmesh({ obj: 'v 0 0 0\n' }, { cli: '/nope/recast_cli' }), /native helper recast_cli is not built/);
});

test('a missing meshopt binary is reported as meshopt_cli', async () => {
  await assert.rejects(simplifyObj({ obj: 'v 0 0 0\n' }, { cli: '/nope/meshopt_cli' }), /native helper meshopt_cli is not built/);
});

test('a missing ozz binary is reported as ozz_cli', async () => {
  await assert.rejects(sampleOzz({ skeleton: 'robot_skeleton.ozz', animation: 'robot_animation.ozz' }, { cli: '/nope/ozz_cli' }), /native helper ozz_cli is not built/);
});
