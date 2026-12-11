// Fixed-window rate limiter. In-memory: per-instance only. For multi-instance
// serverless deployments, back this with a shared store (e.g. Redis or Postgres).

export function createRateLimiter({ limit = 60, windowMs = 60_000 } = {}) {
  const buckets = new Map();
  return {
    hit(key) {
      const now = Date.now();
      let b = buckets.get(key);
      if (!b || now >= b.reset) {
        b = { count: 0, reset: now + windowMs };
        buckets.set(key, b);
      }
      b.count += 1;
      if (buckets.size > 10_000) {
        for (const [k, v] of buckets) if (now >= v.reset) buckets.delete(k);
      }
      return { allowed: b.count <= limit, remaining: Math.max(0, limit - b.count), retryAfterMs: Math.max(0, b.reset - now) };
    },
  };
}

// Only trust X-Forwarded-For when the deployment platform sets it (TRUST_PROXY=1).
export function clientIp(headers, remoteAddress, trustProxy = false) {
  const xff = headers['x-forwarded-for'];
  if (trustProxy && typeof xff === 'string' && xff) return xff.split(',')[0].trim();
  return remoteAddress ?? 'unknown';
}
