import { useEffect, useState } from 'react';
import { callTool, downloadBase64Zip } from '../api';
import type { Analysis, Plan, ProjectResult, Status } from '../types';

const EXAMPLE = 'A misty valley of ancient ruins where you explore alone, discovering clues about a lost civilization.';

export function Workspace() {
  const [status, setStatus] = useState<Status | null>(null);
  const [idea, setIdea] = useState(EXAMPLE);
  const [genre, setGenre] = useState('');
  const [style, setStyle] = useState<'realistic' | 'stylized'>('realistic');
  const [quality, setQuality] = useState('MEDIUM');
  const [platform, setPlatform] = useState('windows');
  const [useAI, setUseAI] = useState(false);
  const [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [project, setProject] = useState<ProjectResult | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    callTool<Status>('panda_status', {}).then(setStatus).catch((e: Error) => setError(e.message));
  }, []);

  const aiAvailable = status ? Object.values(status.providers).some((p) => p.configured) : false;
  const args = () => ({ idea, genre: genre || undefined, style, quality, platform, use_ai: useAI && aiAvailable });

  async function run<T>(label: string, fn: () => Promise<T>, done: (v: T) => void) {
    setBusy(label);
    setError(null);
    try {
      done(await fn());
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="page">
      <section className="hero" aria-labelledby="hero-title">
        <div className="hero-copy">
          <h1 id="hero-title">Describe it. Build it in 3D.</h1>
          <p className="cap">Realistic or stylized worlds, planned and packaged as a Godot 4 project you can open in minutes.</p>
          <a className="go" href="#start" aria-label="Start your game" onClick={() => document.dispatchEvent(new CustomEvent('panda:gust', { detail: false }))}
            onPointerEnter={() => document.dispatchEvent(new CustomEvent('panda:gust', { detail: true }))}
            onPointerLeave={() => document.dispatchEvent(new CustomEvent('panda:gust', { detail: false }))}>
            <svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 12h16M14 6l6 6-6 6" /></svg>
          </a>
        </div>
      </section>

      <section className="card" id="start">
        <h2>1 · Game idea</h2>
        <textarea value={idea} onChange={(e) => setIdea(e.target.value)} rows={4} maxLength={2000} />
        <div className="row">
          <button className="ghost" disabled={!!busy || idea.trim().length < 10}
            onClick={() => run('analyze', () => callTool<Analysis>('panda_analyze_game_idea', { idea }), (a) => {
              setAnalysis(a);
              if (!genre) setGenre(a.suggestedGenre);
              setStyle(a.suggestedStyle as 'realistic' | 'stylized');
            })}>
            {busy === 'analyze' ? 'Analysing…' : 'Analyse idea'}
          </button>
        </div>
        {analysis && (
          <div className="analysis">
            <p>Suggested title: <strong>{analysis.title}</strong> · Suggested genre: <strong>{analysis.suggestedGenre}</strong> · Style: <strong>{analysis.suggestedStyle}</strong></p>
            {analysis.genreCandidates.length > 0 && (
              <p className="muted">Matched: {analysis.genreCandidates.map((c) => `${c.label} (${c.matchedKeywords.join(', ')})`).join(' · ')}</p>
            )}
            {analysis.warnings.map((w) => <p key={w} className="warn">{w}</p>)}
          </div>
        )}
      </section>

      <section className="card">
        <h2>2 · Configuration</h2>
        <div className="grid">
          <label>Genre
            <select value={genre} onChange={(e) => setGenre(e.target.value)}>
              <option value="">Auto-detect</option>
              {status?.genres.map((g) => <option key={g.id} value={g.id}>{g.label}</option>)}
            </select>
          </label>
          <label>Visual pipeline
            <div className="segmented">
              {(['realistic', 'stylized'] as const).map((s) => (
                <button key={s} className={style === s ? 'on' : ''} onClick={() => setStyle(s)}>
                  {s === 'realistic' ? 'Realistic' : 'Stylized'}
                </button>
              ))}
            </div>
          </label>
          <label>Quality profile
            <select value={quality} onChange={(e) => setQuality(e.target.value)}>
              {(status?.qualityProfiles ?? ['LOW', 'MEDIUM', 'HIGH', 'ULTRA']).map((q) => <option key={q}>{q}</option>)}
            </select>
          </label>
          <label>Target platform
            <select value={platform} onChange={(e) => setPlatform(e.target.value)}>
              <option value="windows">Windows</option>
              <option value="linux">Linux</option>
              <option value="macos">macOS</option>
              <option value="web">Web</option>
            </select>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={useAI} disabled={!aiAvailable} onChange={(e) => setUseAI(e.target.checked)} />
          Refine text with an AI provider {aiAvailable ? '' : '(no provider configured on the server)'}
        </label>
        <p className="muted small">
          {quality === 'ULTRA' ? 'ULTRA is a budget for high-end GPUs and may exceed the 6GB VRAM of an RTX 3050 on large scenes. ' : ''}
          Profiles are tuned around the RTX 3050 6GB laptop target.
        </p>
        <div className="row">
          <button disabled={!!busy || idea.trim().length < 10} onClick={() => run('plan', () => callTool<Plan>('panda_generate_game_plan', args()), setPlan)}>
            {busy === 'plan' ? 'Planning…' : 'Generate game plan'}
          </button>
          <button className="accent" disabled={!!busy || idea.trim().length < 10}
            onClick={() => run('project', () => callTool<ProjectResult>('panda_create_game_project', args()), setProject)}>
            {busy === 'project' ? 'Building project…' : 'Create Godot project'}
          </button>
        </div>
        {error && <p className="error">{error}</p>}
      </section>

      {plan && (
        <section className="card">
          <h2>3 · Plan: {plan.title}</h2>
          <p className="pitch">{plan.pitch}</p>
          <div className="grid">
            <div><h3>Genre</h3><p>{plan.genre.label}</p><p className="muted small">{plan.genre.summary}</p></div>
            <div><h3>Core loop</h3><p>{plan.coreLoop}</p></div>
            <div><h3>Pillars</h3><ul>{plan.pillars.map((p) => <li key={p}>{p}</li>)}</ul></div>
            <div><h3>Systems</h3><ul>{plan.systems.map((p) => <li key={p}>{p}</li>)}</ul></div>
          </div>
          <h3>Art direction · {plan.style.label}</h3>
          <div className="palette">{plan.style.palette.map((c) => <span key={c} style={{ background: c }} title={c} />)}</div>
          <p className="small"><strong>Lighting:</strong> {plan.style.lighting}</p>
          <p className="small"><strong>Materials:</strong> {plan.style.materials}</p>
          <p className="small"><strong>Post:</strong> {plan.style.postProcessing.join(', ')}</p>
          <h3>Scenes</h3>
          <ul>{plan.scenes.map((s) => <li key={s.name}><strong>{s.name}</strong> — {s.purpose} <span className={`tag ${s.status}`}>{s.status}</span></li>)}</ul>
          <h3>Quality · {plan.quality.id ?? ''} {plan.quality.description}</h3>
          <p className="small">Texture max {plan.quality.textureMaxSize}px · LODs {plan.quality.lodLevels} · VRAM budget {plan.quality.vramBudgetMB} MB · Draw calls {plan.quality.drawCallBudget}</p>
          <h3>Milestones</h3>
          <ol>{plan.milestones.map((m) => <li key={m}>{m}</li>)}</ol>
          <h3>Risks</h3>
          <ul className="warn-list">{plan.risks.map((r) => <li key={r}>{r}</li>)}</ul>
          <p className="muted small">Generated by: {plan.generatedBy}{plan.aiRefinement.status !== 'not_requested' ? ` · AI refinement: ${plan.aiRefinement.status}` : ''}</p>
        </section>
      )}

      {project && (
        <section className="card success">
          <h2>4 · Project ready</h2>
          <p>
            <strong>{project.title}</strong> — {project.files.length} files. Structural check: <span className="tag done">{project.verification.structural}</span>{' '}
            Godot editor check: <span className="tag planned">{project.verification.godotEditor.replace('_', ' ')}</span>
          </p>
          <ul className="files">
            {project.files.map((f) => <li key={f.path}><code>{f.path}</code> <span className="muted small">{f.bytes} B</span></li>)}
          </ul>
          <button className="accent" onClick={() => downloadBase64Zip(project.zip_base64, project.zipFilename)}>
            Download {project.zipFilename}
          </button>
          <p className="muted small">Open the folder in Godot 4.3+ and press F5. The project has not been opened in Godot by PANDA AI.</p>
        </section>
      )}
    </div>
  );
}
