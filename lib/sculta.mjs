// Runs Sculta (pure-Rust polyhedral modeller, WASM build in vendor/sculta) in Node.
// Returns mesh checks for the built parts. Errors from Sculta code are shown as tool errors.
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ToolError } from './validate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SCULTA_ENTRY = path.join(root, 'vendor', 'sculta', 'lib', 'index.mjs');
export const SCULTA_MAX_CODE = 20_000;
const MAX_TEXT = 4000;

let modPromise = null;
function loadModule(entry = SCULTA_ENTRY) {
  modPromise ??= import(pathToFileURL(entry).href);
  return modPromise;
}

// Keep only the numbers that matter for a quick check, not every vertex.
function summarizePart(p) {
  const keep = ['verts', 'faces', 'watertight', 'consistent_winding', 'non_manifold_edges', 'degenerate_faces', 'nan_verts', 'components', 'volume', 'size'];
  const out = {};
  for (const k of keep) if (p[k] !== undefined) out[k] = p[k];
  return out;
}

export async function evalSculta({ code }, { entry = SCULTA_ENTRY, loader = loadModule } = {}) {
  const src = String(code ?? '');
  if (!src.trim()) throw new ToolError('code is empty');
  if (src.length > SCULTA_MAX_CODE) throw new ToolError(`code is longer than ${SCULTA_MAX_CODE} characters`);
  let mod;
  try {
    mod = await loader(entry);
  } catch {
    throw new ToolError('Sculta is not available: vendor/sculta could not be loaded.');
  }
  let obs;
  try {
    obs = await mod.evalPipe(src);
  } catch (err) {
    throw new ToolError(`Sculta could not run this code: ${String(err.message ?? err).slice(0, 500)}`);
  }
  if (!obs.ok) throw new ToolError(`Sculta reported an error: ${String(obs.text ?? obs.error ?? 'unknown').slice(0, 500)}`);
  const parts = Object.fromEntries(Object.entries(obs.parts ?? {}).map(([name, p]) => [name, summarizePart(p)]));
  return {
    ok: true,
    elapsed_ms: obs.elapsed_ms,
    parts,
    warnings: obs.warnings ?? [],
    text: String(obs.text ?? '').slice(0, MAX_TEXT),
  };
}
