// Low-tier MapAnything (images -> 3D scene GLB). Reads only from data/mapanything/input/<name>,
// writes data/mapanything/output/<name>.glb. Runs scripts/map_anything_low.py in a child process.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ToolError } from './validate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const MAPANYTHING_INPUT = path.join(root, 'data', 'mapanything', 'input');
export const MAPANYTHING_OUTPUT = path.join(root, 'data', 'mapanything', 'output');
export const MAPANYTHING_SCRIPT = path.join(root, 'scripts', 'map_anything_low.py');
const TIMEOUT_MS = 20 * 60_000;

function runPython(python, args) {
  return new Promise((resolve, reject) => {
    const child = spawn(python, args, { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    const timer = setTimeout(() => { child.kill('SIGKILL'); }, TIMEOUT_MS);
    child.stdout.on('data', (c) => out.push(c));
    child.stderr.on('data', (c) => err.push(c));
    child.on('error', () => { clearTimeout(timer); reject(new ToolError(`Could not start Python (${python}). Install Python 3 or set MAPANYTHING_PYTHON.`)); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (signal) return reject(new ToolError(`MapAnything was stopped after ${TIMEOUT_MS / 60000} minutes.`));
      const lines = Buffer.concat(out).toString('utf8').trim().split('\n').filter(Boolean);
      let result = null;
      try { result = JSON.parse(lines[lines.length - 1]); } catch { /* handled below */ }
      if (!result) return reject(new ToolError(`MapAnything failed: ${Buffer.concat(err).toString('utf8').trim().split('\n').pop() || 'no output'}`));
      if (!result.ok) return reject(new ToolError(result.error ?? 'MapAnything failed.'));
      resolve(result);
    });
  });
}

export async function reconstructScene({ input, maxViews = 8, device = 'auto' }, env = process.env) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(input)) throw new ToolError('input must be a folder name (letters, digits, - and _) inside data/mapanything/input');
  const dir = path.join(MAPANYTHING_INPUT, input);
  if (!existsSync(dir)) throw new ToolError(`No input folder named ${input}. Put your photos in data/mapanything/input/${input}.`);
  mkdirSync(MAPANYTHING_OUTPUT, { recursive: true });
  const output = path.join(MAPANYTHING_OUTPUT, `${input}.glb`);
  const python = env.MAPANYTHING_PYTHON || 'python3';
  const script = env.MAPANYTHING_SCRIPT || MAPANYTHING_SCRIPT;
  const result = await runPython(python, [script, '--input', dir, '--output', output, '--max-views', String(maxViews), '--device', device]);
  return { ...result, output: path.relative(root, output).split(path.sep).join('/') };
}
