import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createGodotAiBridge } from '../lib/godot_bridge.mjs';

// A fake godot-ai endpoint that records the headers of each request.
function fakeFetch(seen) {
  return async (url, init) => {
    seen.push(init.headers);
    const body = JSON.parse(init.body);
    const result = body.method === 'initialize'
      ? { protocolVersion: '2025-03-26', capabilities: {}, serverInfo: { name: 'fake', version: '1' } }
      : { tools: [{ name: 'echo', description: 'echo', inputSchema: { type: 'object', properties: {} } }] };
    return new Response(JSON.stringify({ jsonrpc: '2.0', id: body.id, result }), {
      status: 200, headers: { 'content-type': 'application/json', 'mcp-session-id': 's1' },
    });
  };
}

test('godot bridge sends the godot-ai capability as a bearer token', async () => {
  const seen = [];
  const bridge = createGodotAiBridge({ url: 'http://x/mcp', token: 'tok123', fetchImpl: fakeFetch(seen) });
  const status = await bridge.status();
  assert.equal(status.state, 'connected');
  assert.ok(seen.length > 0);
  for (const h of seen) assert.equal(h.authorization, 'Bearer tok123');
});

test('godot bridge sends no authorization header when no token is set', async () => {
  const seen = [];
  const bridge = createGodotAiBridge({ url: 'http://x/mcp', fetchImpl: fakeFetch(seen) });
  await bridge.status();
  for (const h of seen) assert.equal(h.authorization, undefined);
});
