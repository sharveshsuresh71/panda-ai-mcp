import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createStdioMcpBridge } from '../lib/stdio_bridge.mjs';
import { BridgeError } from '../lib/godot_bridge.mjs';
import { handleMcpRequest } from '../lib/mcp.mjs';
import { closeExternalBridges } from '../lib/tools.mjs';

after(() => closeExternalBridges());

const fixture = path.join(path.dirname(fileURLToPath(import.meta.url)), 'fixtures', 'fake-stdio-mcp.mjs');
const node = process.execPath;

test('stdio bridge starts the server, lists prefixed tools and forwards calls', async () => {
  const bridge = createStdioMcpBridge({ command: node, args: [fixture], prefix: 'blender_' });
  try {
    const tools = await bridge.listTools();
    assert.deepEqual(tools.map((t) => t.name), ['blender_get_scene_info', 'blender_execute_code']);
    assert.equal(tools[1].upstreamName, 'execute_code');
    const out = await bridge.callTool('execute_code', { code: 'print(1)' });
    assert.equal(out.content[0].text, 'ran:execute_code:{"code":"print(1)"}');
  } finally {
    bridge.close();
  }
});

test('stdio bridge reports a missing command clearly', async () => {
  const bridge = createStdioMcpBridge({ command: 'definitely-not-a-real-binary-xyz', prefix: 'blender_' });
  await assert.rejects(bridge.listTools(), (err) => err instanceof BridgeError && /command not found/.test(err.message));
  const st = await bridge.status();
  assert.equal(st.state, 'unreachable');
});

test('MCP endpoint exposes blender tools when BLENDER_MCP_COMMAND is set', async () => {
  const env = { BLENDER_MCP_COMMAND: node, BLENDER_MCP_ARGS: JSON.stringify([fixture]) };
  const list = JSON.parse((await handleMcpRequest({
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/list', params: {} }), env,
  })).body).result.tools.map((t) => t.name);
  assert.ok(list.includes('blender_execute_code'));

  const call = JSON.parse((await handleMcpRequest({
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'blender_get_scene_info', arguments: {} } }), env,
  })).body);
  assert.equal(call.result.isError, false);
  assert.match(call.result.content[0].text, /ran:get_scene_info/);
});

test('bad BLENDER_MCP_ARGS is reported as a tool error, not a crash', async () => {
  const env = { BLENDER_MCP_COMMAND: node, BLENDER_MCP_ARGS: '{not json' };
  const reply = JSON.parse((await handleMcpRequest({
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'blender_get_scene_info', arguments: {} } }), env,
  })).body);
  assert.equal(reply.result.isError, true);
  assert.match(reply.result.content[0].text, /not valid JSON/);
});

test('panda_status shows blender as not configured by default', async () => {
  const reply = JSON.parse((await handleMcpRequest({
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'panda_status', arguments: {} } }), env: {},
  })).body);
  assert.equal(reply.result.structuredContent.blenderMcp.configured, false);
});
