// Builds the native helper CLIs in native/ from the vendored C/C++ sources.
// Uses execFile with argument arrays (no shell). Requires g++ on PATH.
import { execFile } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const run = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const vendor = path.join(root, 'vendor', 'meshoptimizer', 'src');
const bin = path.join(root, 'native', 'bin');
mkdirSync(bin, { recursive: true });

const { readdirSync } = await import('node:fs');
const sources = readdirSync(vendor).filter((f) => f.endsWith('.cpp')).map((f) => path.join(vendor, f));
const out = path.join(bin, process.platform === 'win32' ? 'meshopt_cli.exe' : 'meshopt_cli');

await run('g++', [
  '-std=c++17', '-O2', '-DNDEBUG',
  '-I', vendor,
  path.join(root, 'native', 'meshopt_cli.cpp'),
  ...sources,
  '-o', out,
], { maxBuffer: 64 * 1024 * 1024 });
console.log(`built ${out}`);

// recast_cli: Recast navigation, built from vendor/recast-navigation/Recast/Source.
const recastSrc = path.join(root, 'vendor', 'recast-navigation', 'Recast', 'Source');
const recastInc = path.join(root, 'vendor', 'recast-navigation', 'Recast', 'Include');
const recastSources = readdirSync(recastSrc).filter((f) => f.endsWith('.cpp')).map((f) => path.join(recastSrc, f));
const recastOut = path.join(bin, process.platform === 'win32' ? 'recast_cli.exe' : 'recast_cli');
await run('g++', [
  '-std=c++17', '-O2', '-DNDEBUG',
  '-I', recastInc,
  path.join(root, 'native', 'recast_cli.cpp'),
  ...recastSources,
  '-o', recastOut,
], { maxBuffer: 64 * 1024 * 1024 });
console.log(`built ${recastOut}`);

