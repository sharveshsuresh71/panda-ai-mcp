// Local / self-hosted server: serves the built web app and the MCP endpoint.
// Run `npm run build` first, then `npm start`.
import http from 'node:http';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { handleMcpRequest } from '../lib/mcp.mjs';
import { createRateLimiter, clientIp, parseTrustedHops } from '../lib/ratelimit.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dist = path.join(root, 'dist');
const PORT = Number(process.env.PORT || 8787);
if (process.env.NODE_ENV === 'production' && !process.env.PANDA_MCP_TOKEN) {
  console.error('Refusing to start: set PANDA_MCP_TOKEN when NODE_ENV=production.');
  process.exit(1);
}
if (!process.env.PANDA_MCP_TOKEN) {
  console.warn('Warning: PANDA_MCP_TOKEN is not set. The /mcp endpoint is open to anyone who can reach this server.');
}
const MAX_BODY = 256 * 1024;
const trustedHops = parseTrustedHops(process.env.TRUST_PROXY);
const limiter = createRateLimiter({ limit: Number(process.env.RATE_LIMIT || 120), windowMs: 60_000, file: process.env.RATE_LIMIT_FILE || null });

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon', '.json': 'application/json', '.txt': 'text/plain',
};

function readBody(req, max) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > max) { reject(Object.assign(new Error('payload too large'), { status: 413 })); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

async function serveStatic(pathname, res) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'content-type': 'text/plain' }).end('Bad request');
    return;
  }
  const safe = path.normalize(decoded).replace(/^(\.\.[/\\])+/, '');
  let file = path.join(dist, safe);
  if (file !== dist && !file.startsWith(dist + path.sep)) { res.writeHead(403).end(); return; }
  try {
    const stat = await fs.stat(file);
    if (stat.isDirectory()) file = path.join(file, 'index.html');
  } catch {
    file = path.join(dist, 'index.html'); // SPA fallback
  }
  try {
    const data = await fs.readFile(file);
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream', 'x-content-type-options': 'nosniff' });
    res.end(data);
  } catch {
    res.writeHead(404, { 'content-type': 'text/plain' }).end('Build the web app first: npm run build');
  }
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://localhost');
  try {
    if (url.pathname === '/mcp') {
      const ip = clientIp(req.headers, req.socket.remoteAddress, trustedHops);
      const rl = limiter.hit(ip);
      if (!rl.allowed) {
        res.writeHead(429, { 'content-type': 'application/json', 'retry-after': Math.ceil(rl.retryAfterMs / 1000) });
        res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32000, message: 'Rate limit exceeded' } }));
        return;
      }
      if (req.method !== 'POST') {
        res.writeHead(405, { allow: 'POST' }).end();
        return;
      }
      const rawBody = await readBody(req, MAX_BODY);
      const out = await handleMcpRequest({ rawBody, headers: req.headers, env: process.env });
      res.writeHead(out.status, out.headers ?? { 'content-type': 'application/json' });
      res.end(out.body);
      return;
    }
    if (url.pathname === '/health') {
      res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ ok: true }));
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') { res.writeHead(405).end(); return; }
    await serveStatic(url.pathname, res);
  } catch (err) {
    const status = err.status ?? 500;
    if (!res.headersSent) res.writeHead(status, { 'content-type': 'application/json' });
    res.end(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32603, message: status === 413 ? 'Payload too large' : 'Server error' } }));
  }
});

server.listen(PORT, () => {
  console.log(`PANDA AI listening on http://localhost:${PORT}  (MCP: /mcp)`);
});

// Save pending rate-limit counts before exiting, so a restart does not forget them.
for (const sig of ['SIGINT', 'SIGTERM']) {
  process.once(sig, () => {
    limiter.flush();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3000).unref();
  });
}
