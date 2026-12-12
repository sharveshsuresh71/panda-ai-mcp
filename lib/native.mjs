// Runs the native helper CLIs built by scripts/build-native.mjs.
// Input and output go through stdin/stdout, so no temporary files are written.
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ToolError } from './validate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = process.platform === 'win32' ? 'meshopt_cli.exe' : 'meshopt_cli';
export const MESHOPT_CLI = path.join(root, 'native', 'bin', exe);
const TIMEOUT_MS = 60_000;
const MAX_OUTPUT = 64 * 1024 * 1024;

function runCli(cli, args, input) {
  return new Promise((resolve, reject) => {
    if (!existsSync(cli)) {
      reject(new ToolError('The native meshopt helper is not built. Run: npm run build:native (needs g++).'));
      return;
    }
    const child = spawn(cli, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    let outBytes = 0;
    const timer = setTimeout(() => child.kill('SIGKILL'), TIMEOUT_MS);
    child.stdout.on('data', (c) => {
      outBytes += c.length;
      if (outBytes > MAX_OUTPUT) child.kill('SIGKILL');
      else out.push(c);
    });
    child.stderr.on('data', (c) => err.push(c));
    child.on('error', () => { clearTimeout(timer); reject(new ToolError('Could not start the native meshopt helper.')); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const stderr = Buffer.concat(err).toString('utf8').trim();
      if (code !== 0) {
        const last = stderr.split('\n').pop() ?? '';
        let message = 'The native meshopt helper failed.';
        try { message = JSON.parse(last).error ?? message; } catch { /* keep default */ }
        reject(new ToolError(message));
        return;
      }
      resolve({ stdout: Buffer.concat(out).toString('utf8'), stats: JSON.parse(stderr.split('\n').pop()) });
    });
    child.stdin.on('error', () => { /* the process may exit early on bad input; close handles it */ });
    child.stdin.end(input);
  });
}

// Simplifies an OBJ mesh to roughly `ratio` of its triangles, returning the new OBJ and stats.
export async function simplifyObj({ obj, ratio = 0.5, error = 0.01 }, { cli = MESHOPT_CLI } = {}) {
  const { stdout, stats } = await runCli(cli, ['--ratio', String(ratio), '--error', String(error)], obj);
  return { obj: stdout, ...stats };
}
