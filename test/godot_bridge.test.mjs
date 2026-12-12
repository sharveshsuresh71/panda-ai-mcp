import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { createGodotAiBridge, parseReply, BridgeError } from '../lib/godot_bridge.mjs';
import { handleMcpRequest } from '../lib/mcp.mjs';

// A fake godot-ai MCP server: Streamable HTTP, session header, optional SSE replies.
function startFakeGodotAi({ sse = false } = {}) {
  const state = { session: 'sess-1', calls: [] };
  const tools = [
    { name: 'scene_create', description: 'Create a scene', inputSchema: { type: 'object', properties: { name: { type: 'string' } }, required: ['name'] } },
    { name: 'node_add', description: 'Add a node', inputSchema: { type: 'object', properties: {} } },
  ];
  const server = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (c) => { raw += c; });
    req.on('end', () => {
      const msg = JSON.parse(raw);
      state.calls.push({ method: msg.method, session: req.headers['mcp-session-id'] ?? null });
      if (msg.method !== 'initialize' && req.headers['mcp-session-id'] !== state.session) {
        res.writeHead(404, { 'content-type': 'text/plain' }).end('session not found');
        return;
      }
      if (msg.method === 'notifications/initialized') { res.writeHead(202).end(); return; }
      let result;
      if (msg.method === 'initialize') {
        result = { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fake-godot-ai' } };
        res.setHeader('mcp-session-id', state.session);
      } else if (msg.method === 'tools/list') {
        result = { tools };
      } else if (msg.method === 'tools/call') {
        result = { content: [{ type: 'text', text: `ok:${msg.params.name}:${JSON.stringify(msg.params.arguments)}` }], isError: false };
      } else {
        res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'nope' } }));
        return;
      }
      const reply = JSON.stringify({ jsonrpc: '2.0', id: msg.id, result });
      if (sse) {
        res.writeHead(200, { 'content-type': 'text/event-stream' }).end(`event: message\r\ndata: ${reply}\r\n\r\n`);
      } else {
        res.writeHead(200, { 'content-type': 'application/json' }).end(reply);
      }
    });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const { port } = server.address();
    resolve({ url: `http://127.0.0.1:${port}/mcp`, state, close: () => new Promise((r) => server.close(r)) });
  }));
}

const rpc = (method, params, id = 1) => JSON.stringify({ jsonrpc: '2.0', id, method, params });

test('parseReply reads JSON and SSE bodies and picks the matching id', () => {
  assert.equal(parseReply('{"jsonrpc":"2.0","id":3,"result":{}}', 'application/json', 3).id, 3);
  const sse = 'data: {"jsonrpc":"2.0","id":9,"result":{"a":1}}\r\n\r\n';
  assert.deepEqual(parseReply(sse, 'text/event-stream', 9).result, { a: 1 });
  assert.throws(() => parseReply('{"id":1}', 'application/json', 2), BridgeError);
});

test('bridge lists tools with the godot_ prefix and forwards calls', async () => {
  const fake = await startFakeGodotAi();
  try {
    const bridge = createGodotAiBridge({ url: fake.url });
    const tools = await bridge.listTools();
    assert.deepEqual(tools.map((t) => t.name), ['godot_scene_create', 'godot_node_add']);
    assert.equal(tools[0].upstreamName, 'scene_create');
    const out = await bridge.callTool('scene_create', { name: 'Level1' });
    assert.equal(out.content[0].text, 'ok:scene_create:{"name":"Level1"}');
  } finally {
    await fake.close();
  }
});

test('bridge works with SSE replies', async () => {
  const fake = await startFakeGodotAi({ sse: true });
  try {
    const bridge = createGodotAiBridge({ url: fake.url });
    assert.equal((await bridge.listTools()).length, 2);
  } finally {
    await fake.close();
  }
});

test('bridge starts a new session when the server drops the old one', async () => {
  const fake = await startFakeGodotAi();
  try {
    const bridge = createGodotAiBridge({ url: fake.url });
    await bridge.listTools();
    fake.state.session = 'sess-2'; // server restarted: old session id is now unknown
    const out = await bridge.callTool('node_add', {});
    assert.equal(out.isError, false);
    assert.equal(fake.state.calls.filter((c) => c.method === 'initialize').length, 2);
  } finally {
    await fake.close();
  }
});

test('unreachable godot-ai gives a clear error, never a fake result', async () => {
  const bridge = createGodotAiBridge({ url: 'http://127.0.0.1:1/mcp', timeoutMs: 2000 });
  await assert.rejects(bridge.listTools(), (err) => err instanceof BridgeError && /not reachable/.test(err.message));
  const st = await bridge.status();
  assert.equal(st.state, 'unreachable');
});

test('MCP endpoint exposes godot tools only when GODOT_AI_MCP_URL is set', async () => {
  const fake = await startFakeGodotAi();
  try {
    const list = async (env) => {
      const r = await handleMcpRequest({ rawBody: rpc('tools/list', {}), env });
      return JSON.parse(r.body).result.tools.map((t) => t.name);
    };
    assert.ok(!(await list({})).some((n) => n.startsWith('godot_')));
    const names = await list({ GODOT_AI_MCP_URL: fake.url });
    assert.ok(names.includes('godot_scene_create'));
    assert.ok(names.includes('panda_status'));
  } finally {
    await fake.close();
  }
});

test('MCP tools/call forwards godot tools and validates arguments as an object', async () => {
  const fake = await startFakeGodotAi();
  const env = { GODOT_AI_MCP_URL: fake.url };
  try {
    const ok = JSON.parse((await handleMcpRequest({ rawBody: rpc('tools/call', { name: 'godot_scene_create', arguments: { name: 'Arena' } }), env })).body);
    assert.equal(ok.result.content[0].text, 'ok:scene_create:{"name":"Arena"}');
    assert.notEqual(ok.result.isError, true);

    const bad = JSON.parse((await handleMcpRequest({ rawBody: rpc('tools/call', { name: 'godot_scene_create', arguments: 'x' }), env })).body);
    assert.equal(bad.result.isError, true);
  } finally {
    await fake.close();
  }
});

test('MCP tools/call on an unreachable godot tool returns a tool error, not a crash', async () => {
  const env = { GODOT_AI_MCP_URL: 'http://127.0.0.1:1/mcp' };
  const reply = JSON.parse((await handleMcpRequest({ rawBody: rpc('tools/call', { name: 'godot_scene_create', arguments: {} }), env })).body);
  assert.equal(reply.result.isError, true);
  assert.match(reply.result.content[0].text, /not reachable/);
});

test('panda_status reports godot-ai as not configured by default', async () => {
  const reply = JSON.parse((await handleMcpRequest({ rawBody: rpc('tools/call', { name: 'panda_status', arguments: {} }), env: {} })).body);
  assert.equal(reply.result.structuredContent.godotAi.configured, false);
});
