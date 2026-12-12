// Stateless MCP endpoint over Streamable HTTP (JSON responses only).
// Implements initialize, ping, tools/list, tools/call and notification handling.
import { timingSafeEqual } from 'node:crypto';
import { listAllTools, resolveTool } from './tools.mjs';
import { ValidationError, ToolError, validateArgs } from './validate.mjs';
import { BridgeError } from './godot_bridge.mjs';

export const SERVER_INFO = { name: 'panda-ai', title: 'PANDA AI', version: '0.1.0' };
const SUPPORTED_VERSIONS = ['2025-06-18', '2025-03-26'];
const INSTRUCTIONS = 'PANDA AI plans and generates Godot 4 3D game projects. Start with panda_status, then panda_generate_game_plan or panda_create_game_project. Generated projects are structurally verified but not opened in Godot.';

const json = (status, body, headers = {}) => ({ status, headers: { 'content-type': 'application/json', ...headers }, body: body === undefined ? '' : JSON.stringify(body) });
const rpcError = (id, code, message) => ({ jsonrpc: '2.0', id, error: { code, message } });
const rpcOk = (id, result) => ({ jsonrpc: '2.0', id, result });

// Bridge tools are validated by godot-ai itself; here we only require an object.
function passthroughArgs(value) {
  if (value === undefined) return {};
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new ValidationError('arguments must be an object');
  return value;
}

function checkAuth(headers, env) {
  const expected = env.PANDA_MCP_TOKEN;
  if (!expected) {
    // Production must never expose the tools without a token.
    if (env.NODE_ENV === 'production') {
      return json(503, rpcError(null, -32002, 'Server misconfigured: PANDA_MCP_TOKEN is required in production'));
    }
    return null; // development: open endpoint, see the startup warning
  }
  const header = String(headers.authorization ?? '');
  const m = /^Bearer (.+)$/.exec(header);
  const a = Buffer.from(m ? m[1] : '');
  const b = Buffer.from(expected);
  if (!m || a.length !== b.length || !timingSafeEqual(a, b)) {
    return json(401, rpcError(null, -32001, 'Unauthorized'), { 'www-authenticate': 'Bearer' });
  }
  return null;
}

export async function handleMcpRequest({ rawBody, headers = {}, env = process.env }) {
  const denied = checkAuth(headers, env);
  if (denied) return denied;

  let payload;
  try {
    payload = JSON.parse(rawBody);
  } catch {
    return json(400, rpcError(null, -32700, 'Parse error'));
  }

  if (Array.isArray(payload)) {
    if (payload.length === 0) return json(400, rpcError(null, -32600, 'Invalid Request: empty batch'));
    const replies = (await Promise.all(payload.map((m) => dispatch(m, env)))).filter((r) => r !== null);
    return replies.length ? json(200, replies) : json(202);
  }

  const reply = await dispatch(payload, env);
  return reply === null ? json(202) : json(200, reply);
}

async function dispatch(msg, env) {
  if (!msg || typeof msg !== 'object' || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') {
    return rpcError(msg?.id ?? null, -32600, 'Invalid Request');
  }
  if (!Object.hasOwn(msg, 'id')) return null; // notification: no reply
  const { id, method } = msg;
  const params = msg.params ?? {};
  try {
    switch (method) {
      case 'initialize': {
        const requested = params.protocolVersion;
        return rpcOk(id, {
          protocolVersion: SUPPORTED_VERSIONS.includes(requested) ? requested : SUPPORTED_VERSIONS[0],
          capabilities: { tools: { listChanged: false } },
          serverInfo: SERVER_INFO,
          instructions: INSTRUCTIONS,
        });
      }
      case 'ping':
        return rpcOk(id, {});
      case 'tools/list':
        return rpcOk(id, { tools: (await listAllTools(env)).map(({ name, description, inputSchema, annotations }) => ({ name, description, inputSchema, annotations })) });
      case 'tools/call':
        return await callTool(id, params, env);
      default:
        return rpcError(id, -32601, `Method not found: ${method}`);
    }
  } catch {
    return rpcError(id, -32603, 'Internal error');
  }
}

async function callTool(id, params, env) {
  const toolError = (text) => rpcOk(id, { content: [{ type: 'text', text }], isError: true });

  let tool;
  try {
    tool = await resolveTool(String(params.name ?? ''), env);
  } catch (err) {
    if (err instanceof BridgeError || err instanceof ToolError) return toolError(err.message);
    throw err;
  }
  if (!tool) return rpcError(id, -32602, `Unknown tool: ${params.name}`);

  let args;
  try {
    args = tool.passthrough ? passthroughArgs(params.arguments) : validateArgs(tool.inputSchema, params.arguments ?? {});
  } catch (err) {
    if (err instanceof ValidationError) return toolError(`Invalid input: ${err.message}`);
    throw err;
  }

  try {
    const output = await tool.handler(args, { env });
    if (tool.passthrough) return rpcOk(id, output); // godot-ai already returns an MCP tool result
    const text = tool.summarize ? tool.summarize(output) : JSON.stringify(output, null, 2);
    const content = tool.toContent ? tool.toContent(output, text) : [{ type: 'text', text }];
    return rpcOk(id, { content, structuredContent: output, isError: false });
  } catch (err) {
    if (err instanceof ToolError || err instanceof BridgeError) return toolError(err.message);
    return toolError('Tool execution failed');
  }
}
