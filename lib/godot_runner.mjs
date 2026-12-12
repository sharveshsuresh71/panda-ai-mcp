// Runs the headless Godot project check (scripts/godot_check.gd) on a project under data/godot-projects/<name>.
import { spawn } from 'node:child_process';
import { existsSync, copyFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ToolError } from './validate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const GODOT_PROJECTS = path.join(root, 'data', 'godot-projects');
export const GODOT_CHECK_SCRIPT = path.join(root, 'scripts', 'godot_check.gd');
const TIMEOUT_MS = 120_000;

export async function checkGodotProject({ project }, env = process.env) {
  if (!/^[A-Za-z0-9_-]{1,64}$/.test(project)) throw new ToolError('project must be a folder name inside data/godot-projects');
  const dir = path.join(GODOT_PROJECTS, project);
  if (!existsSync(path.join(dir, 'project.godot'))) throw new ToolError(`No Godot project named ${project} (missing project.godot).`);
  const godot = env.GODOT_BIN || 'godot';
  // The check script is copied into the project so Godot can load it as res://godot_check.gd.
  copyFileSync(GODOT_CHECK_SCRIPT, path.join(dir, 'godot_check.gd'));

  return new Promise((resolve, reject) => {
    const child = spawn(godot, ['--headless', '--path', dir, '--script', 'res://godot_check.gd'], { stdio: ['ignore', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), TIMEOUT_MS);
    child.stdout.on('data', (c) => out.push(c));
    child.stderr.on('data', (c) => err.push(c));
    child.on('error', () => { clearTimeout(timer); reject(new ToolError(`Could not start Godot (${godot}). Set GODOT_BIN to your Godot 4 executable.`)); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (signal) return reject(new ToolError(`The Godot check was stopped after ${TIMEOUT_MS / 1000} s.`));
      const lines = Buffer.concat(out).toString('utf8').split('\n');
      const errors = Buffer.concat(err).toString('utf8').split('\n').filter((l) => /ERROR|Parse Error|Failed/i.test(l));
      const passed = lines.filter((l) => l.startsWith('CHECK_PASS ')).map((l) => l.slice(11));
      const failed = lines.filter((l) => l.startsWith('CHECK_FAIL ')).map((l) => l.slice(11));
      resolve({ ok: code === 0 && failed.length === 0, exitCode: code, passed, failed, errors: errors.slice(0, 50) });
    });
  });
}
