// Minimal stdio MCP server used by the tests: newline-delimited JSON-RPC on stdin/stdout.
import readline from 'node:readline';

const tools = [
  { name: 'get_scene_info', description: 'Scene info', inputSchema: { type: 'object', properties: {} } },
  { name: 'execute_code', description: 'Run code', inputSchema: { type: 'object', properties: { code: { type: 'string' } }, required: ['code'] } },
];

const rl = readline.createInterface({ input: process.stdin });
rl.on('line', (line) => {
  let msg;
  try { msg = JSON.parse(line); } catch { return; }
  if (msg.id === undefined) return; // notifications get no reply
  let result;
  if (msg.method === 'initialize') result = { protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'fake-blender' } };
  else if (msg.method === 'tools/list') result = { tools };
  else if (msg.method === 'tools/call') result = { content: [{ type: 'text', text: `ran:${msg.params.name}:${JSON.stringify(msg.params.arguments)}` }], isError: false };
  else { process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, error: { code: -32601, message: 'nope' } }) + '\n'); return; }
  process.stdout.write(JSON.stringify({ jsonrpc: '2.0', id: msg.id, result }) + '\n');
});
