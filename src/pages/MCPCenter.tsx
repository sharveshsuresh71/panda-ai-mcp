import { useEffect, useState } from 'react';
import { callTool, rpc } from '../api';
import type { Status, ToolInfo } from '../types';

interface Diagnostics { ok: boolean; ms: number; protocol?: string; tools?: number; error?: string }

function CodeBlock({ label, code }: { label: string; code: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <div className="code">
      <div className="code-head">
        <span>{label}</span>
        <button className="ghost small" onClick={() => { void navigator.clipboard?.writeText(code); setCopied(true); setTimeout(() => setCopied(false), 1200); }}>
          {copied ? 'Copied' : 'Copy'}
        </button>
      </div>
      <pre>{code}</pre>
    </div>
  );
}

export function MCPCenter() {
  const endpoint = `${window.location.origin}/mcp`;
  const [tools, setTools] = useState<ToolInfo[]>([]);
  const [status, setStatus] = useState<Status | null>(null);
  const [diag, setDiag] = useState<Diagnostics | null>(null);
  const [checking, setChecking] = useState(false);

  useEffect(() => {
    rpc<{ tools: ToolInfo[] }>('tools/list').then((r) => setTools(r.tools)).catch(() => setTools([]));
    callTool<Status>('panda_status', {}).then(setStatus).catch(() => setStatus(null));
  }, []);

  async function diagnose() {
    setChecking(true);
    const t0 = performance.now();
    try {
      const init = await rpc<{ protocolVersion: string }>('initialize', { protocolVersion: '2025-06-18' });
      const list = await rpc<{ tools: ToolInfo[] }>('tools/list');
      setDiag({ ok: true, ms: Math.round(performance.now() - t0), protocol: init.protocolVersion, tools: list.tools.length });
    } catch (e) {
      setDiag({ ok: false, ms: Math.round(performance.now() - t0), error: (e as Error).message });
    } finally {
      setChecking(false);
    }
  }

  return (
    <div className="page">
      <section className="hero compact">
        <p className="eyebrow">Remote MCP</p>
        <h1>Connect your AI coding client</h1>
        <p className="lede">PANDA AI runs as a remote MCP server over Streamable HTTP. No local install is required.</p>
      </section>

      <section className="card">
        <h2>Endpoint</h2>
        <div className="endpoint"><code>{endpoint}</code></div>
        <div className="row">
          <button onClick={diagnose} disabled={checking}>{checking ? 'Checking…' : 'Run connection diagnostics'}</button>
          {diag && (
            <span className={diag.ok ? 'tag done' : 'tag error'}>
              {diag.ok ? `OK · ${diag.ms} ms · protocol ${diag.protocol} · ${diag.tools} tools` : `Failed: ${diag.error}`}
            </span>
          )}
        </div>
        {status && (
          <p className="small muted">
            Providers: {Object.entries(status.providers).map(([k, v]) => `${k} ${v.configured ? 'configured' : 'not configured'}`).join(' · ')}
          </p>
        )}
      </section>

      <section className="card">
        <h2>Client configuration</h2>
        <CodeBlock label="Claude Code" code={`claude mcp add --transport http panda-ai ${endpoint}`} />
        <CodeBlock label="Cursor (.cursor/mcp.json)" code={JSON.stringify({ mcpServers: { 'panda-ai': { url: endpoint } } }, null, 2)} />
        <CodeBlock label="Codex (~/.codex/config.toml)" code={`[mcp_servers.panda_ai]\nurl = "${endpoint}"`} />
        <p className="muted small">If your deployment sets PANDA_MCP_TOKEN, add an <code>Authorization: Bearer &lt;token&gt;</code> header in your client's MCP settings. Client syntax changes between versions; check your client's MCP docs if a command is rejected.</p>
      </section>

      <section className="card">
        <h2>Tool catalog</h2>
        <div className="tools">
          {tools.map((t) => (
            <div key={t.name} className="tool">
              <code>{t.name}</code>
              <p className="small">{t.description}</p>
              {t.annotations?.readOnlyHint === true && <span className="tag planned">read-only</span>}
            </div>
          ))}
        </div>
        {status && (
          <>
            <h3>Planned (not callable yet)</h3>
            <p className="small muted">{status.plannedTools.join(', ')}</p>
          </>
        )}
      </section>

      <section className="card">
        <h2>Limits</h2>
        <ul className="small">
          <li>Requests: JSON only, up to 256 KB each.</li>
          <li>Rate limit: 120 requests per minute per client address (per instance).</li>
          <li>Generated projects are returned in the response and are not stored by PANDA AI.</li>
        </ul>
      </section>
    </div>
  );
}
