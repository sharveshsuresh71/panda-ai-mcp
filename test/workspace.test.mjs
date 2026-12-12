import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, rmSync, symlinkSync } from 'node:fs';
import path from 'node:path';
import { zipSync, strToU8 } from 'fflate';
import {
  PROJECTS_DIR, LIMITS, cleanRelPath, checkProjectName, uploadStart, uploadChunk, uploadFinish,
  projectList, projectRead, projectWrite, projectDelete, projectExport, godotScreenshot,
} from '../lib/workspace.mjs';
import { ToolError } from '../lib/validate.mjs';

const PREFIX = 'test-ws-';
const cleanup = (name) => rmSync(path.join(PROJECTS_DIR, name), { recursive: true, force: true });

function sampleZip(extra = {}) {
  return Buffer.from(zipSync({
    'project.godot': strToU8('config_version=5\n[application]\nrun/main_scene="res://main.tscn"\n'),
    'main.tscn': strToU8('[gd_scene format=3]\n'),
    'scripts/player.gd': strToU8('extends Node\n'),
    ...extra,
  }));
}

function uploadZip(project, bytes, { partSize = 1024 * 1024, replace = false } = {}) {
  const parts = Math.ceil(bytes.length / partSize);
  const started = uploadStart({ project, parts, replace });
  // Send parts out of order to prove order does not matter.
  for (let i = parts - 1; i >= 0; i--) {
    uploadChunk({ uploadId: started.uploadId, index: i, data: bytes.subarray(i * partSize, (i + 1) * partSize).toString('base64') });
  }
  return uploadFinish({ uploadId: started.uploadId });
}

test('project names must be simple', () => {
  assert.equal(checkProjectName('my-game_2'), 'my-game_2');
  assert.throws(() => checkProjectName('../etc'), ToolError);
  assert.throws(() => checkProjectName('A'), ToolError);
  assert.throws(() => checkProjectName('x'.repeat(70)), ToolError);
});

test('paths must be relative, clean, and outside reserved folders', () => {
  assert.equal(cleanRelPath('scripts/player.gd'), 'scripts/player.gd');
  for (const bad of ['/etc/passwd', '../x', 'a/../../b', 'a//b', './a', 'C:/x', 'a\\b', '.godot/cache', '.panda/x', '', 'a/\0b']) {
    assert.throws(() => cleanRelPath(bad), ToolError, `should refuse ${JSON.stringify(bad)}`);
  }
});

test('upload, list, read, write, delete and export a project', () => {
  const name = `${PREFIX}roundtrip`;
  cleanup(name);
  try {
    const done = uploadZip(name, sampleZip(), { partSize: 40 });
    assert.equal(done.project, name);
    assert.equal(done.files, 3);

    const listed = projectList({ project: name });
    assert.deepEqual(listed.files.map((f) => f.path), ['main.tscn', 'project.godot', 'scripts/player.gd']);

    const read = projectRead({ project: name, path: 'scripts/player.gd' });
    assert.equal(read.encoding, 'utf8');
    assert.equal(read.content, 'extends Node\n');

    const wrote = projectWrite({ project: name, path: 'scripts/enemy.gd', content: 'extends Node3D\n' });
    assert.equal(wrote.created, true);
    assert.equal(projectRead({ project: name, path: 'scripts/enemy.gd' }).content, 'extends Node3D\n');

    const bin = Buffer.from([1, 2, 3, 250]).toString('base64');
    projectWrite({ project: name, path: 'models/box.glb', content: bin, encoding: 'base64' });
    assert.equal(projectRead({ project: name, path: 'models/box.glb' }).encoding, 'base64');

    assert.deepEqual(projectDelete({ project: name, path: 'scripts/enemy.gd' }), { path: 'scripts/enemy.gd', deleted: true });
    assert.throws(() => projectRead({ project: name, path: 'scripts/enemy.gd' }), ToolError);

    const exported = projectExport({ project: name });
    assert.ok(exported.zipBytes > 0);
    assert.ok(Buffer.from(exported.zipBase64, 'base64').length === exported.zipBytes);
  } finally {
    cleanup(name);
  }
});

test('writes cannot escape the project or touch reserved names', () => {
  const name = `${PREFIX}escape`;
  cleanup(name);
  try {
    uploadZip(name, sampleZip());
    assert.throws(() => projectWrite({ project: name, path: '../outside.gd', content: 'x' }), ToolError);
    assert.throws(() => projectWrite({ project: name, path: '.godot/x', content: 'x' }), ToolError);
    assert.throws(() => projectWrite({ project: name, path: '_panda_screenshot.gd', content: 'x' }), ToolError);
    assert.throws(() => projectRead({ project: name, path: 'missing.gd' }), ToolError);
    assert.equal(existsSync(path.join(PROJECTS_DIR, 'outside.gd')), false);
  } finally {
    cleanup(name);
  }
});

test('a symbolic link inside the project is refused', () => {
  const name = `${PREFIX}symlink`;
  cleanup(name);
  try {
    uploadZip(name, sampleZip());
    symlinkSync('/etc', path.join(PROJECTS_DIR, name, 'link'));
    assert.throws(() => projectWrite({ project: name, path: 'link/passwd', content: 'x' }), ToolError);
    assert.throws(() => projectRead({ project: name, path: 'link/passwd' }), ToolError);
  } finally {
    cleanup(name);
  }
});

test('a zip without project.godot is refused and nothing is written', () => {
  const name = `${PREFIX}noproject`;
  cleanup(name);
  const bytes = Buffer.from(zipSync({ 'readme.txt': strToU8('hi') }));
  assert.throws(() => uploadZip(name, bytes), /project\.godot/);
  assert.equal(existsSync(path.join(PROJECTS_DIR, name)), false);
});

test('a zip with a path escape is refused', () => {
  const name = `${PREFIX}traversal`;
  cleanup(name);
  const bytes = Buffer.from(zipSync({ 'project.godot': strToU8('x'), '../evil.gd': strToU8('x') }));
  assert.throws(() => uploadZip(name, bytes), ToolError);
  assert.equal(existsSync(path.join(PROJECTS_DIR, '..', 'evil.gd')), false);
  assert.equal(existsSync(path.join(PROJECTS_DIR, name)), false);
});

test('a zip with a wrapper folder is accepted', () => {
  const name = `${PREFIX}wrapped`;
  cleanup(name);
  try {
    const bytes = Buffer.from(zipSync({
      'my-game/project.godot': strToU8('x'),
      'my-game/main.tscn': strToU8('y'),
    }));
    const done = uploadZip(name, bytes);
    assert.equal(done.files, 2);
    assert.ok(existsSync(path.join(PROJECTS_DIR, name, 'project.godot')));
  } finally {
    cleanup(name);
  }
});

test('size limits are enforced per part and per project', () => {
  assert.throws(() => uploadStart({ project: `${PREFIX}big`, parts: LIMITS.maxParts + 1 }), ToolError);
  const started = uploadStart({ project: `${PREFIX}big`, parts: 1 });
  const tooBig = Buffer.alloc(LIMITS.partBytes + 1, 1).toString('base64');
  assert.throws(() => uploadChunk({ uploadId: started.uploadId, index: 0, data: tooBig }), ToolError);
  assert.equal(LIMITS.projectBytes, 200 * 1024 * 1024);
});

test('finish refuses an incomplete upload and a wrong sha256', () => {
  const name = `${PREFIX}incomplete`;
  cleanup(name);
  try {
    const started = uploadStart({ project: name, parts: 2 });
    uploadChunk({ uploadId: started.uploadId, index: 0, data: Buffer.from('abc').toString('base64') });
    assert.throws(() => uploadFinish({ uploadId: started.uploadId }), /incomplete/);
    const wrong = uploadStart({ project: name, parts: 1, replace: true, sha256: '0'.repeat(64) });
    uploadChunk({ uploadId: wrong.uploadId, index: 0, data: sampleZip().toString('base64') });
    assert.throws(() => uploadFinish({ uploadId: wrong.uploadId }), /sha256/);
  } finally {
    cleanup(name);
  }
});

test('an existing project is not overwritten without replace', () => {
  const name = `${PREFIX}exists`;
  cleanup(name);
  try {
    uploadZip(name, sampleZip());
    assert.throws(() => uploadStart({ project: name, parts: 1 }), /already exists/);
    uploadZip(name, sampleZip(), { replace: true });
  } finally {
    cleanup(name);
  }
});

// Real Godot rendering. Runs only when a Godot 4 binary is configured.
const godotBin = process.env.GODOT_BIN;
test('screenshot renders the main scene with real Godot', { skip: !godotBin && 'set GODOT_BIN to run' }, async () => {
  const name = `${PREFIX}shot`;
  cleanup(name);
  try {
    uploadZip(name, Buffer.from(zipSync({
      'project.godot': strToU8('config_version=5\n\n[application]\nconfig/name="shot"\nrun/main_scene="res://main.tscn"\n'),
      'main.tscn': strToU8('[gd_scene format=3]\n\n[node name="Main" type="Node3D"]\n'),
    })));
    const shot = await godotScreenshot({ project: name, frames: 10, name: 'first', env: { ...process.env } });
    assert.ok(shot.bytes > 1000, 'PNG should not be empty');
    assert.equal(Buffer.from(shot.pngBase64, 'base64').subarray(1, 4).toString(), 'PNG');
    assert.equal(existsSync(path.join(PROJECTS_DIR, name, '_panda_screenshot.gd')), false, 'helper script is removed');
  } finally {
    cleanup(name);
  }
});
