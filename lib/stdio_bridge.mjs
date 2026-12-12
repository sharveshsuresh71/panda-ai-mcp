// Client for an MCP server that speaks newline-delimited JSON-RPC over stdio.
// panda-ai starts the server as a child process (for example mcp-for-blender's
// `python -m blender_mcp`) and talks to it over stdin/stdout. Like the HTTP bridge,
// it never fakes a result: when the server can't start or stops, it raises BridgeError.
import { spawn as nodeSpawn } from 'node:child_process';
import { BridgeError, PROTOCOL_VERSION } from './godot_bridge.mjs';

const CLIENT_INFO = { name: 'panda-ai', version: '0.1.0' };
const TOOL_CACHE_MS = 60_000;

export function createStdioMcpBridge({
  command,
  args = [],
  cwd,
  env = {},
  prefix,
  timeoutMs = 30_000,
  spawnImpl = nodeSpawn,
  now = Date.now,
}) {
  if (!command) throw new BridgeError('stdio bridge needs a command');
  let proc = null;
  let starting = null;
  let buffer = '';
  let nextId = 1;
  const pending = new Map();
  let tools = null;
  let toolsAt = 0;

  function failAll(err) {
    for (const p of pending.values()) {
      clearTimeout(p.timer);
      p.reject(err);
    }
    pending.clear();
  }

  function onLine(line) {
    let msg;
    try { msg = JSON.parse(line); } catch { return; } // ignore non-JSON log lines
    if (msg.id === undefined || msg.id === null) return;
    const p = pending.get(msg.id);
    if (!p) return;
    pending.delete(msg.id);
    clearTimeout(p.timer);
    if (msg.error) p.reject(new BridgeError(`server error: ${msg.error.message ?? 'unknown'}`));
    else p.resolve(msg.result);
  }

  function start() {
    const child = spawnImpl(command, args, {
      cwd,
      env: { ...process.env, ...env },
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });
    proc = child;
    child.on('error', (err) => {
      proc = null;
      const reason = err.code === 'ENOENT' ? 'command not found' : err.message;
      failAll(new BridgeError(`cannot start ${command}: ${reason}`));
    });
    child.on('exit', () => {
      if (proc === child) proc = null;
      failAll(new BridgeError(`${command} stopped`));
    });
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      buffer += chunk;
      let i;
      while ((i = buffer.indexOf('\n')) >= 0) {
        const line = buffer.slice(0, i).trim();
        buffer = buffer.slice(i + 1);
        if (line) onLine(line);
      }
    });
    child.stderr.resume(); // server logs go to stderr; drain them so the pipe never blocks
  }

  function send(obj) {
    if (!proc) throw new BridgeError(`${command} is not running`);
    proc.stdin.write(JSON.stringify(obj) + '\n');
  }

  function request(method, params) {
    const id = nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id);
        reject(new BridgeError(`${method} timed out after ${timeoutMs} ms`));
      }, timeoutMs);
      pending.set(id, { resolve, reject, timer });
      try {
        send({ jsonrpc: '2.0', id, method, params });
      } catch (err) {
        clearTimeout(timer);
        pending.delete(id);
        reject(err);
      }
    });
  }

  async function ensureRunning() {
    if (proc) return;
    starting ??= (async () => {
      start();
      await request('initialize', { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO });
      send({ jsonrpc: '2.0', method: 'notifications/initialized' });
    })().finally(() => { starting = null; });
    await starting;
  }

  async function listTools({ fresh = false } = {}) {
    if (!fresh && tools && now() - toolsAt < TOOL_CACHE_MS) return tools;
    await ensureRunning();
    const found = [];
    let cursor;
    do {
      const page = await request('tools/list', cursor ? { cursor } : {});
      found.push(...(page.tools ?? []));
      cursor = page.nextCursor;
    } while (cursor);
    tools = found.map((t) => ({
      name: prefix + t.name,
      upstreamName: t.name,
      description: `[${prefix.replace(/_$/, '')}] ${t.description ?? ''}`.trim(),
      inputSchema: t.inputSchema ?? { type: 'object', properties: {} },
      annotations: t.annotations,
    }));
    toolsAt = now();
    return tools;
  }

  async function callTool(upstreamName, args) {
    await ensureRunning();
    return request('tools/call', { name: upstreamName, arguments: args });
  }

  async function status() {
    try {
      const list = await listTools({ fresh: true });
      return { configured: true, command, state: 'connected', toolCount: list.length };
    } catch (err) {
      return { configured: true, command, state: 'unreachable', reason: err.message };
    }
  }

  function close() {
    if (proc) proc.kill();
    proc = null;
  }

  return { listTools, callTool, status, close };
}
