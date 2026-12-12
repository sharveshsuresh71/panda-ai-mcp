import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, rmSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createRateLimiter } from '../lib/ratelimit.mjs';

test('counts survive a restart when a file is configured', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'panda-rl-'));
  const file = path.join(dir, 'rl.json');
  try {
    const a = createRateLimiter({ limit: 3, windowMs: 60_000, file });
    a.hit('1.2.3.4'); a.hit('1.2.3.4');
    a.flush();
    const b = createRateLimiter({ limit: 3, windowMs: 60_000, file }); // "restart"
    assert.equal(b.hit('1.2.3.4').allowed, true);   // third hit
    assert.equal(b.hit('1.2.3.4').allowed, false);  // fourth is over the limit
    assert.ok(JSON.parse(readFileSync(file, 'utf8'))['1.2.3.4'].count >= 2);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('expired windows are not restored after a restart', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'panda-rl-'));
  const file = path.join(dir, 'rl.json');
  try {
    let clock = 1_000_000;
    const a = createRateLimiter({ limit: 1, windowMs: 1000, file, now: () => clock });
    a.hit('ip'); a.flush();
    clock += 5000; // window has passed
    const b = createRateLimiter({ limit: 1, windowMs: 1000, file, now: () => clock });
    assert.equal(b.hit('ip').allowed, true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('without a file the limiter works in memory', () => {
  const r = createRateLimiter({ limit: 1, windowMs: 60_000 });
  assert.equal(r.hit('x').allowed, true);
  assert.equal(r.hit('x').allowed, false);
});

test('a corrupt rate-limit file starts empty instead of crashing', async () => {
  const { writeFileSync, mkdtempSync, rmSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const dir = mkdtempSync(path.join(tmpdir(), 'rl-'));
  const file = path.join(dir, 'rl.json');
  writeFileSync(file, '{not json');
  const rl = createRateLimiter({ limit: 2, windowMs: 1000, file, now: () => 0 });
  assert.equal(rl.hit('ip').allowed, true);
  rmSync(dir, { recursive: true, force: true });
});

test('flush writes counts that a new limiter reloads', async () => {
  const { mkdtempSync, rmSync, readFileSync } = await import('node:fs');
  const { tmpdir } = await import('node:os');
  const path = await import('node:path');
  const dir = mkdtempSync(path.join(tmpdir(), 'rl-'));
  const file = path.join(dir, 'rl.json');
  let t = 0;
  const a = createRateLimiter({ limit: 2, windowMs: 60000, file, now: () => t });
  a.hit('ip'); a.hit('ip');
  a.flush();
  assert.ok(readFileSync(file, 'utf8').includes('"count":2'));
  const b = createRateLimiter({ limit: 2, windowMs: 60000, file, now: () => t });
  assert.equal(b.hit('ip').allowed, false);
  rmSync(dir, { recursive: true, force: true });
});
