// Client for a running godot-ai MCP server (Streamable HTTP, JSON or SSE replies).
// godot-ai drives a live Godot editor, so its tools only return real results while
// that editor is open with the godot-ai plugin. The bridge never fakes a result:
// when the server or editor is unavailable it raises a BridgeError with the reason.
export const PROTOCOL_VERSION = '2025-06-18';
export const BRIDGE_PREFIX = 'godot_';
const CLIENT_INFO = { name: 'panda-ai', version: '0.1.0' };
const TOOL_CACHE_MS = 60_000;

export class BridgeError extends Error {
  constructor(message, status) {
    super(message);
    this.name = 'BridgeError';
    this.status = status;
    this.expose = true;
  }
}

// Pick the JSON-RPC reply with the given id from a JSON body or an SSE stream.
export function parseReply(text, contentType, expectedId) {
  let messages;
  if (contentType.includes('text/event-stream')) {
    messages = text
      .split(/\r?\n\r?\n/)
      .map((event) => event.split(/\r?\n/).filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('\n'))
      .filter(Boolean)
      .map((data) => JSON.parse(data));
  } else {
    const parsed = JSON.parse(text);
    messages = Array.isArray(parsed) ? parsed : [parsed];
  }
  const reply = messages.find((m) => m && m.id === expectedId);
  if (!reply) throw new BridgeError('godot-ai returned no reply for the request');
  return reply;
}

export function createGodotAiBridge({ url, token, prefix = BRIDGE_PREFIX, fetchImpl = fetch, timeoutMs = 15_000, now = Date.now }) {
  let session = null;
  let sessionFromLastReply = null;
  let initializing = null;
  let nextId = 1;
  let tools = null;
  let toolsAt = 0;

  async function rpc(method, params, { notify = false } = {}) {
    const headers = {
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'mcp-protocol-version': PROTOCOL_VERSION,
    };
    if (session) headers['mcp-session-id'] = session;
    // godot-ai requires the capability it printed at startup (GODOT_AI_HTTP_CAPABILITY).
    if (token) headers.authorization = `Bearer ${token}`;
    const body = { jsonrpc: '2.0', method, params };
    const id = notify ? undefined : nextId++;
    if (!notify) body.id = id;

    let res;
    try {
      res = await fetchImpl(url, {
        method: 'POST',
        headers,
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (err) {
      if (err?.name === 'TimeoutError' || err?.name === 'AbortError') {
        throw new BridgeError(`godot-ai did not answer within ${timeoutMs / 1000} s. The Godot editor may be busy or frozen.`);
      }
      throw new BridgeError(`godot-ai is not reachable at ${url}. Start godot-ai and open the Godot editor with its plugin.`);
    }
    sessionFromLastReply = res.headers.get('mcp-session-id');
    if (notify) return null;
    if (!res.ok) throw new BridgeError(`godot-ai returned HTTP ${res.status}`, res.status);

    const reply = parseReply(await res.text(), res.headers.get('content-type') ?? '', id);
    if (reply.error) throw new BridgeError(`godot-ai error: ${reply.error.message}`);
    return reply.result;
  }

  async function ensureSession() {
    if (session) return;
    initializing ??= (async () => {
      await rpc('initialize', { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: CLIENT_INFO });
      session = sessionFromLastReply;
      await rpc('notifications/initialized', {}, { notify: true });
    })().finally(() => { initializing = null; });
    await initializing;
  }

  // Runs a request; if the server dropped our session, starts a new one and retries once.
  async function withSession(fn) {
    await ensureSession();
    try {
      return await fn();
    } catch (err) {
      if (err instanceof BridgeError && err.status === 404) {
        session = null;
        await ensureSession();
        return fn();
      }
      throw err;
    }
  }

  async function listTools({ fresh = false } = {}) {
    if (!fresh && tools && now() - toolsAt < TOOL_CACHE_MS) return tools;
    const found = [];
    let cursor;
    do {
      const page = await withSession(() => rpc('tools/list', cursor ? { cursor } : {}));
      found.push(...(page.tools ?? []));
      cursor = page.nextCursor;
    } while (cursor);
    tools = found.map((t) => ({
      name: prefix + t.name,
      upstreamName: t.name,
      description: `[godot-ai] ${t.description ?? ''}`.trim(),
      inputSchema: t.inputSchema ?? { type: 'object', properties: {} },
      annotations: t.annotations,
    }));
    toolsAt = now();
    return tools;
  }

  async function callTool(upstreamName, args) {
    return withSession(() => rpc('tools/call', { name: upstreamName, arguments: args }));
  }

  async function status() {
    try {
      const list = await listTools({ fresh: true });
      return { configured: true, url, state: 'connected', toolCount: list.length };
    } catch (err) {
      return { configured: true, url, state: 'unreachable', reason: err.message };
    }
  }

  return { listTools, callTool, status };
}
