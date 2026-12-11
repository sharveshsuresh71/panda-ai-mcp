// Browser-side client. Talks only to the public /mcp endpoint; no secrets live here.
let nextId = 1;

export interface RpcError { code: number; message: string }

export async function rpc<T>(method: string, params?: unknown): Promise<T> {
  const res = await fetch('/mcp', {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json' },
    body: JSON.stringify({ jsonrpc: '2.0', id: nextId++, method, params }),
  });
  if (res.status === 429) throw new Error('Rate limit reached. Wait a minute and try again.');
  if (!res.ok && res.status !== 200) throw new Error(`Request failed (HTTP ${res.status})`);
  const json = (await res.json()) as { result?: T; error?: RpcError };
  if (json.error) throw new Error(json.error.message);
  return json.result as T;
}

interface ToolResult<T> { content: { type: string; text: string }[]; structuredContent?: T; isError?: boolean }

export async function callTool<T>(name: string, args: Record<string, unknown>): Promise<T> {
  const r = await rpc<ToolResult<T>>('tools/call', { name, arguments: args });
  if (r.isError) throw new Error(r.content?.[0]?.text ?? 'Tool error');
  return r.structuredContent as T;
}

export function downloadBase64Zip(base64: string, filename: string): void {
  const bytes = Uint8Array.from(atob(base64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/zip' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
