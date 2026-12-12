// Runs the native helper CLIs built by scripts/build-native.mjs.
// Input and output go through stdin/stdout, so no temporary files are written.
import { spawn } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ToolError } from './validate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exe = process.platform === 'win32' ? 'meshopt_cli.exe' : 'meshopt_cli';
export const MESHOPT_CLI = path.join(root, 'native', 'bin', exe);
export const JOLT_CLI = path.join(root, 'native', 'bin', process.platform === 'win32' ? 'jolt_cli.exe' : 'jolt_cli');
export const EFFEKSEER_CLI = path.join(root, 'native', 'bin', process.platform === 'win32' ? 'effekseer_cli.exe' : 'effekseer_cli');
export const EFFEKSEER_RESOURCES = path.join(root, 'vendor', 'effekseer', 'Dev', 'Cpp', 'Test', 'Resource');
export const OZZ_CLI = path.join(root, 'native', 'bin', process.platform === 'win32' ? 'ozz_cli.exe' : 'ozz_cli');
export const OZZ_MEDIA = path.join(root, 'vendor', 'ozz-animation', 'media', 'bin');
export const RECAST_CLI = path.join(root, 'native', 'bin', process.platform === 'win32' ? 'recast_cli.exe' : 'recast_cli');
const TIMEOUT_MS = 60_000;
const MAX_OUTPUT = 64 * 1024 * 1024;

function runCli(cli, args, input, missingHint = 'npm run build:native') {
  // Name the helper in every message, so a Recast error is not reported as a meshopt error.
  const label = path.basename(cli).replace(/\.exe$/, '');
  return new Promise((resolve, reject) => {
    if (!existsSync(cli)) {
      reject(new ToolError(`The native helper ${label} is not built. Run: ${missingHint} (needs g++).`));
      return;
    }
    const child = spawn(cli, args, { stdio: ['pipe', 'pipe', 'pipe'] });
    const out = [];
    const err = [];
    let outBytes = 0;
    let stopReason = null;
    const timer = setTimeout(() => { stopReason = 'timeout'; child.kill('SIGKILL'); }, TIMEOUT_MS);
    child.stdout.on('data', (c) => {
      outBytes += c.length;
      if (outBytes > MAX_OUTPUT) { stopReason = 'output-too-large'; child.kill('SIGKILL'); }
      else out.push(c);
    });
    child.stderr.on('data', (c) => err.push(c));
    child.on('error', () => { clearTimeout(timer); reject(new ToolError(`Could not start the native helper ${label}.`)); });
    child.on('close', (code) => {
      clearTimeout(timer);
      const stderr = Buffer.concat(err).toString('utf8').trim();
      if (stopReason === 'timeout') { reject(new ToolError(`${label} took longer than ${TIMEOUT_MS / 1000} s and was stopped.`)); return; }
      if (stopReason === 'output-too-large') { reject(new ToolError(`${label} produced more than ${MAX_OUTPUT / 1048576} MB of output.`)); return; }
      if (code !== 0) {
        const last = stderr.split('\n').pop() ?? '';
        let message = `The native helper ${label} failed.`;
        try { message = JSON.parse(last).error ?? message; } catch { /* keep default */ }
        reject(new ToolError(message));
        return;
      }
      // Stats are the last stderr line when a CLI prints them; some CLIs print only stdout.
      const lastLine = stderr.split('\n').filter(Boolean).pop();
      let stats = {};
      try { stats = lastLine ? JSON.parse(lastLine) : {}; } catch { stats = {}; }
      resolve({ stdout: Buffer.concat(out).toString('utf8'), stats });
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

// Builds a walkable navigation mesh from OBJ text with Recast. Returns the navmesh as OBJ plus stats.
export async function buildNavmesh(
  { obj, cellSize = 0.3, cellHeight = 0.2, agentHeight = 2.0, agentRadius = 0.6, maxClimb = 0.9, maxSlope = 45 },
  { cli = RECAST_CLI } = {},
) {
  const args = [
    '--cell', String(cellSize), '--cellh', String(cellHeight),
    '--agent-height', String(agentHeight), '--agent-radius', String(agentRadius),
    '--max-climb', String(maxClimb), '--max-slope', String(maxSlope),
  ];
  const { stdout, stats } = await runCli(cli, args, obj, 'npm run build:native');
  return { obj: stdout, ...stats };
}

// Runs a short Jolt Physics simulation. Bodies are given as {kind, static|dynamic, position, size}.
export async function simulatePhysics({ bodies, steps = 180, dt = 1 / 60 }, { cli = JOLT_CLI } = {}) {
  const args = ['--steps', String(steps), '--dt', String(dt)];
  for (const b of bodies) {
    const kind = b.shape === 'sphere' ? 'sphere' : 'box';
    const size = kind === 'sphere' ? String(b.radius) : b.halfExtents.join(',');
    args.push(b.motion === 'dynamic' ? '--dynamic' : '--static', kind, b.position.join(','), size);
  }
  const { stdout, stats } = await runCli(cli, args, '', 'npm run build:native');
  return { ...JSON.parse(stdout), ...stats };
}

// Samples an ozz animation at a time. Files must be plain .ozz names inside OZZ_MEDIA: no paths.
export async function sampleOzz({ skeleton, animation, time = 0 }, { cli = OZZ_CLI, mediaDir = OZZ_MEDIA } = {}) {
  const plain = /^[A-Za-z0-9_.-]+\.ozz$/;
  if (!plain.test(skeleton) || !plain.test(animation)) throw new ToolError('skeleton and animation must be plain .ozz file names');
  const args = [
    '--skeleton', path.join(mediaDir, skeleton),
    '--animation', path.join(mediaDir, animation),
    '--time', String(time),
  ];
  const { stdout } = await runCli(cli, args, '', 'npm run build:native');
  return JSON.parse(stdout);
}

// Simulates an Effekseer effect headless (no GPU). Only plain .efk names from the bundled test resources.
export async function simulateEffekseer({ effect, frames = 120 }, { cli = EFFEKSEER_CLI, resourceDir = EFFEKSEER_RESOURCES } = {}) {
  const plain = /^[A-Za-z0-9_.-]+\.efk$/;
  if (!plain.test(effect)) throw new ToolError('effect must be a plain .efk file name, e.g. Laser02.efk');
  let data;
  try {
    data = readFileSync(path.join(resourceDir, effect));
  } catch {
    throw new ToolError(`No bundled effect named ${effect}.`);
  }
  const { stdout } = await runCli(cli, ['--frames', String(frames)], data, 'npm run build:native');
  return JSON.parse(stdout);
}
