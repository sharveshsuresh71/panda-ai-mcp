import { test } from 'node:test';
import assert from 'node:assert/strict';
import { resolveTier, tierForVram, detectVramMB, tierStatus } from '../lib/tiers.mjs';

test('GPU memory maps to the right tier', () => {
  assert.equal(tierForVram(0), 'low');
  assert.equal(tierForVram(6144), 'mid');
  assert.equal(tierForVram(16384), 'high');
});

test('auto picks the best tier the GPU supports', () => {
  assert.equal(resolveTier('auto', 6144), 'mid');
  assert.equal(resolveTier(undefined, 0), 'low');
});

test('asking for more than the GPU allows is refused with a clear message', () => {
  assert.throws(() => resolveTier('high', 6144), /needs about 16384 MB/);
});

test('unknown tier names are refused', () => {
  assert.throws(() => resolveTier('ultra', 16384), /Unknown tier/);
});

test('no NVIDIA driver is treated as low tier', () => {
  const vram = detectVramMB(() => { throw new Error('nvidia-smi not found'); });
  assert.equal(vram, 0);
  assert.equal(tierStatus(() => { throw new Error('no'); }).bestTier, 'low');
});

test('a 6 GB card allows the mid hunyuan shape-only capability but not shape+texture', () => {
  const s = tierStatus(() => '6144\n');
  const shape = s.capabilities.find((c) => c.id === 'hunyuan3d-shape');
  const tex = s.capabilities.find((c) => c.id === 'hunyuan3d-shape-texture');
  assert.equal(shape.allowed, true);
  assert.equal(tex.allowed, false);
});
