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

// jolt_cli: Jolt Physics. Sources compile in parallel, then link with the CLI.
const joltRoot = path.join(root, 'vendor', 'jolt-physics');
const joltObj = path.join(root, 'native', 'build', 'jolt');
mkdirSync(joltObj, { recursive: true });
const joltSources = [];
const walk = (dir) => {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p);
    else if (e.name.endsWith('.cpp')) joltSources.push(p);
  }
};
walk(path.join(joltRoot, 'Jolt'));
const { cpus } = await import('node:os');
const concurrency = Math.max(1, cpus().length);
const objects = joltSources.map((src) => path.join(joltObj, src.slice(joltRoot.length + 1).replace(/[\\/]/g, '_') + '.o'));
const compile = async (src, obj) => run('g++', ['-std=c++17', '-O2', '-DNDEBUG', '-march=x86-64-v2', '-I', joltRoot, '-c', src, '-o', obj], { maxBuffer: 64 * 1024 * 1024 });
for (let i = 0; i < joltSources.length; i += concurrency) {
  await Promise.all(joltSources.slice(i, i + concurrency).map((src, j) => compile(src, objects[i + j])));
}
await compile(path.join(root, 'native', 'jolt_cli.cpp'), path.join(joltObj, 'jolt_cli.o'));
const joltOut = path.join(bin, process.platform === 'win32' ? 'jolt_cli.exe' : 'jolt_cli');
await run('g++', [...objects, path.join(joltObj, 'jolt_cli.o'), '-o', joltOut, '-pthread'], { maxBuffer: 64 * 1024 * 1024 });
console.log(`built ${joltOut}`);

