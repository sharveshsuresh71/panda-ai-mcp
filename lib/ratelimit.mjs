// Fixed-window rate limiter. Counts live in memory and can optionally be saved to a
// file (RATE_LIMIT_FILE), so a restart does not reset them. Saves are batched, so
// requests never wait on disk. For multi-instance deployments, use a shared store
// (e.g. Redis or Postgres) instead of a file.
import { readFileSync, writeFileSync, renameSync } from 'node:fs';

const SAVE_DELAY_MS = 2000;

function loadBuckets(file, now) {
  const buckets = new Map();
  if (!file) return buckets;
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'));
    for (const [key, b] of Object.entries(raw)) {
      if (b && typeof b.count === 'number' && typeof b.reset === 'number' && now < b.reset) buckets.set(key, b);
    }
  } catch {
    // no file yet, or unreadable: start empty
  }
  return buckets;
}

export function createRateLimiter({ limit = 60, windowMs = 60_000, file = null, now = Date.now } = {}) {
  const buckets = loadBuckets(file, now());
  let saveTimer = null;

  function save() {
    saveTimer = null;
    if (!file) return;
    const tmp = `${file}.tmp`;
    try {
      writeFileSync(tmp, JSON.stringify(Object.fromEntries(buckets)));
      renameSync(tmp, file); // atomic replace: a crash never leaves a half-written file
    } catch {
      // saving is best effort; the limiter keeps working from memory
    }
  }

  function scheduleSave() {
    if (!file || saveTimer) return;
    saveTimer = setTimeout(save, SAVE_DELAY_MS);
    saveTimer.unref?.();
  }

  return {
    hit(key) {
      const t = now();
      let b = buckets.get(key);
      if (!b || t >= b.reset) {
        b = { count: 0, reset: t + windowMs };
        buckets.set(key, b);
      }
      b.count += 1;
      if (buckets.size > 10_000) {
        for (const [k, v] of buckets) if (t >= v.reset) buckets.delete(k);
      }
      scheduleSave();
      return { allowed: b.count <= limit, remaining: Math.max(0, limit - b.count), retryAfterMs: Math.max(0, b.reset - t) };
    },
    flush: save,
  };
}

// Only trust X-Forwarded-For when the deployment platform sets it (TRUST_PROXY=1).
export function clientIp(headers, remoteAddress, trustProxy = false) {
  const xff = headers['x-forwarded-for'];
  if (trustProxy && typeof xff === 'string' && xff) return xff.split(',')[0].trim();
  return remoteAddress ?? 'unknown';
}
