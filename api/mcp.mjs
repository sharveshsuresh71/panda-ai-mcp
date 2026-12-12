// Serverless entry point (Vercel-style: default export of (req, res)).
// The MCP handler is stateless, so this runs on any multi-instance platform.
// Note: the in-memory rate limiter is per instance; use a shared store in production.
import { handleMcpRequest } from '../lib/mcp.mjs';
import { createRateLimiter, clientIp, parseTrustedHops } from '../lib/ratelimit.mjs';

const limiter = createRateLimiter({ limit: Number(process.env.RATE_LIMIT || 120), windowMs: 60_000, file: process.env.RATE_LIMIT_FILE || null });
const MAX_BODY = 256 * 1024;

async function getRawBody(req) {
  if (typeof req.body === 'string') return req.body;
  if (req.body && typeof req.body === 'object') return JSON.stringify(req.body);
  let size = 0;
  const chunks = [];
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw Object.assign(new Error('payload too large'), { status: 413 });
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

export default async function handler(req, res) {
  const send = (status, body, headers = { 'content-type': 'application/json' }) => {
    res.writeHead(status, headers);
    res.end(body);
  };
  if (req.method !== 'POST') return send(405, '', { allow: 'POST' });

  const ip = clientIp(req.headers, req.socket?.remoteAddress, parseTrustedHops(process.env.TRUST_PROXY));
  const rl = limiter.hit(ip);
  if (!rl.allowed) return send(429, JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Rate limit exceeded' } }), { 'content-type': 'application/json', 'retry-after': String(Math.ceil(rl.retryAfterMs / 1000)) });

  try {
    const rawBody = await getRawBody(req);
    const out = await handleMcpRequest({ rawBody, headers: req.headers, env: process.env });
    return send(out.status, out.body, out.headers ?? { 'content-type': 'application/json' });
  } catch (err) {
    const status = err.status ?? 500;
    return send(status, JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message: status === 413 ? 'Payload too large' : 'Server error' } }));
  }
}
