import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { PROJECTS, projectSummary, projectStatus, VENDOR_DIR } from '../lib/projects.mjs';
import { handleMcpRequest } from '../lib/mcp.mjs';

test('registry ids are unique and every entry has a marker and summary', () => {
  const ids = PROJECTS.map((p) => p.id);
  assert.equal(new Set(ids).size, ids.length);
  for (const p of PROJECTS) {
    assert.ok(p.marker && p.summary, `${p.id} needs a marker and summary`);
  }
});

test('every vendored folder on disk is in the registry', async () => {
  const { readdirSync } = await import('node:fs');
  const onDisk = readdirSync(VENDOR_DIR, { withFileTypes: true }).filter((d) => d.isDirectory()).map((d) => d.name);
  const registered = new Set(PROJECTS.map((p) => p.id));
  // 'prebuilt' holds trimmed release bundles used by the addon generator, not a separate project.
  assert.deepEqual(onDisk.filter((n) => !registered.has(n) && n !== 'prebuilt'), []);
});

test('summary totals add up', () => {
  const s = projectSummary();
  assert.equal(s.present + s.incomplete + s.missing, s.total);
  assert.equal(s.projects.length, s.total);
});

test('missing and incomplete states are reported from disk', () => {
  const dir = mkdtempSync(path.join(tmpdir(), 'panda-vendor-'));
  try {
    mkdirSync(path.join(dir, 'scatter'));                 // folder exists, marker 'addons' does not
    mkdirSync(path.join(dir, 'terrain3d'));
    writeFileSync(path.join(dir, 'terrain3d', 'README.md'), 'hello');
    writeFileSync(path.join(dir, 'terrain3d', 'big.bin'), 'version https://git-lfs.github.com/spec/v1\noid sha256:abc\nsize 1\n');
    const rows = Object.fromEntries(projectStatus(dir).map((r) => [r.id, r]));
    assert.equal(rows.scatter.state, 'incomplete');
    assert.equal(rows.terrain3d.state, 'present');
    assert.equal(rows.terrain3d.lfsPlaceholders, 1);
    assert.equal(rows['waterways'].state, 'missing');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('panda_projects tool lists the registry over MCP', async () => {
  const reply = JSON.parse((await handleMcpRequest({
    rawBody: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'panda_projects', arguments: {} } }),
    env: {},
  })).body);
  assert.equal(reply.result.isError, false);
  assert.equal(reply.result.structuredContent.total, PROJECTS.length);
});

test('godot-ocean-waves is a reference project, not an addon', async () => {
  const { PROJECTS } = await import('../lib/projects.mjs');
  const entry = PROJECTS.find((p) => p.id === 'godot-ocean-waves');
  assert.equal(entry.kind, 'reference');
  assert.match(entry.summary, /Reference only/);
});
