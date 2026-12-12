// Project workspace for Claude: split zip uploads, safe file tools, export and screenshots.
// Projects live in data/godot-projects/<name>/ (the same folder panda_godot_check uses).
// Every path is checked: relative, no "..", no symlinks, never inside the reserved folders.
import { createHash, randomBytes } from 'node:crypto';
import {
  existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync, rmSync, renameSync,
  lstatSync, statSync, unlinkSync,
} from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawn } from 'node:child_process';
import { unzipSync, zipSync } from 'fflate';
import { ToolError } from './validate.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const PROJECTS_DIR = path.join(root, 'data', 'godot-projects');
export const UPLOADS_DIR = path.join(root, 'data', 'uploads');
export const SCREENSHOTS_DIR = path.join(root, 'data', 'screenshots');

export const LIMITS = {
  projectBytes: 200 * 1024 * 1024,   // 200 MB per project (uncompressed total)
  partBytes: 8 * 1024 * 1024,        // 8 MB per uploaded part
  maxParts: 40,                      // 40 x 8 MB covers the 200 MB limit
  fileBytes: 50 * 1024 * 1024,       // 50 MB per single file
  maxFiles: 5000,
  uploadTtlMs: 24 * 60 * 60 * 1000,  // unfinished uploads expire after 24 h
  screenshotMax: 1920,
};

const PROJECT_NAME = /^[a-z0-9][a-z0-9_-]{1,63}$/;
const RESERVED_TOP = new Set(['.godot', '.panda']);
const SCREENSHOT_SCRIPT = '_panda_screenshot.gd';

// ---- names and paths -------------------------------------------------------

export function checkProjectName(name) {
  if (typeof name !== 'string' || !PROJECT_NAME.test(name)) {
    throw new ToolError('Project name must be 2-64 characters: lowercase letters, digits, "-" or "_", starting with a letter or digit.');
  }
  return name;
}

// Returns a clean relative POSIX path, or throws. Used for every file the client names.
export function cleanRelPath(rel) {
  if (typeof rel !== 'string' || rel.length === 0 || rel.length > 300) throw new ToolError('path must be a non-empty string up to 300 characters');
  if (rel.includes('\0') || rel.includes('\\') || rel.startsWith('/') || /^[A-Za-z]:/.test(rel)) {
    throw new ToolError(`path "${rel}" must be relative and use "/" separators`);
  }
  const parts = rel.split('/');
  for (const p of parts) {
    if (p === '' || p === '.' || p === '..') throw new ToolError(`path "${rel}" contains an empty, "." or ".." segment`);
  }
  if (RESERVED_TOP.has(parts[0])) throw new ToolError(`"${parts[0]}" is reserved for PANDA and cannot be written`);
  return parts.join('/');
}

// Resolves a project-relative path to an absolute path inside the project.
// Refuses any existing symlink along the way, so nothing can point outside.
function resolveInside(projectDir, rel, { mustExist = false } = {}) {
  const parts = cleanRelPath(rel).split('/');
  let cur = projectDir;
  for (let i = 0; i < parts.length; i++) {
    cur = path.join(cur, parts[i]);
    if (existsSync(cur)) {
      const st = lstatSync(cur);
      if (st.isSymbolicLink()) throw new ToolError(`path "${rel}" goes through a symbolic link, which is not allowed`);
    } else if (mustExist) {
      throw new ToolError(`"${rel}" does not exist in this project`);
    }
  }
  return cur;
}

function projectDirFor(name, { mustExist = true } = {}) {
  checkProjectName(name);
  const dir = path.join(PROJECTS_DIR, name);
  if (mustExist && !existsSync(path.join(dir, 'project.godot'))) {
    throw new ToolError(`No project named "${name}" (missing project.godot). Upload it with panda_upload_start first.`);
  }
  return dir;
}

// Lists project files recursively, skipping Godot's import cache and symlinks.
function walk(dir, base = dir, out = []) {
  for (const name of readdirSync(dir).sort()) {
    if (RESERVED_TOP.has(name) && dir === base) continue;
    const full = path.join(dir, name);
    const st = lstatSync(full);
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) walk(full, base, out);
    else if (st.isFile()) out.push({ rel: path.relative(base, full).split(path.sep).join('/'), size: st.size, full });
    if (out.length > LIMITS.maxFiles) throw new ToolError(`project has more than ${LIMITS.maxFiles} files`);
  }
  return out;
}

// ---- upload sessions (split zip) --------------------------------------------

function uploadDir(id) {
  if (!/^[a-f0-9]{32}$/.test(String(id))) throw new ToolError('uploadId is not valid');
  const dir = path.join(UPLOADS_DIR, id);
  if (!existsSync(dir)) throw new ToolError('upload not found (it may have expired after 24 hours)');
  return dir;
}

function readMeta(dir) {
  return JSON.parse(readFileSync(path.join(dir, 'meta.json'), 'utf8'));
}

function writeMeta(dir, meta) {
  writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta));
}

export function purgeExpiredUploads(now = Date.now()) {
  if (!existsSync(UPLOADS_DIR)) return 0;
  let removed = 0;
  for (const id of readdirSync(UPLOADS_DIR)) {
    const dir = path.join(UPLOADS_DIR, id);
    try {
      if (now - statSync(dir).mtimeMs > LIMITS.uploadTtlMs) { rmSync(dir, { recursive: true, force: true }); removed++; }
    } catch { /* already gone */ }
  }
  return removed;
}

export function uploadStart({ project, parts, replace = false, sha256 }) {
  checkProjectName(project);
  if (!Number.isInteger(parts) || parts < 1 || parts > LIMITS.maxParts) {
    throw new ToolError(`parts must be a whole number from 1 to ${LIMITS.maxParts}`);
  }
  if (!replace && existsSync(path.join(PROJECTS_DIR, project))) {
    throw new ToolError(`A project named "${project}" already exists. Pass replace: true to overwrite it.`);
  }
  if (sha256 !== undefined && !/^[a-f0-9]{64}$/.test(sha256)) throw new ToolError('sha256 must be 64 lowercase hex characters');
  purgeExpiredUploads();
  const id = randomBytes(16).toString('hex');
  const dir = path.join(UPLOADS_DIR, id);
  mkdirSync(path.join(dir, 'parts'), { recursive: true });
  writeMeta(dir, { project, parts, replace, sha256: sha256 ?? null, received: [] });
  return { uploadId: id, project, parts, maxPartBytes: LIMITS.partBytes, maxTotalBytes: LIMITS.projectBytes };
}

export function uploadChunk({ uploadId, index, data }) {
  const dir = uploadDir(uploadId);
  const meta = readMeta(dir);
  if (!Number.isInteger(index) || index < 0 || index >= meta.parts) throw new ToolError(`index must be 0 to ${meta.parts - 1}`);
  if (typeof data !== 'string' || data.length === 0) throw new ToolError('data must be base64 text');
  const bytes = Buffer.from(data, 'base64');
  if (bytes.length === 0) throw new ToolError('part is empty or not valid base64');
  if (bytes.length > LIMITS.partBytes) throw new ToolError(`part ${index} is ${bytes.length} bytes; the limit is ${LIMITS.partBytes}`);
  writeFileSync(path.join(dir, 'parts', String(index).padStart(4, '0') + '.bin'), bytes);
  if (!meta.received.includes(index)) meta.received.push(index);
  meta.received.sort((a, b) => a - b);
  writeMeta(dir, meta);
  return { uploadId, received: meta.received.length, expected: meta.parts, complete: meta.received.length === meta.parts };
}

// Validates the zip entries before anything is written: names, sizes and the project file.
function zipEntriesFor(bytes) {
  let total = 0;
  let count = 0;
  const entries = unzipSync(bytes, {
    filter(file) {
      count++;
      if (count > LIMITS.maxFiles) throw new ToolError(`zip has more than ${LIMITS.maxFiles} files`);
      if (!file.name.endsWith('/')) {
        if (file.originalSize > LIMITS.fileBytes) throw new ToolError(`"${file.name}" is larger than ${LIMITS.fileBytes} bytes`);
        total += file.originalSize;
        if (total > LIMITS.projectBytes) throw new ToolError(`project is larger than the ${LIMITS.projectBytes} byte limit`);
      }
      return true;
    },
  });
  const names = Object.keys(entries).filter((n) => !n.endsWith('/'));
  // Accept a zip whose files sit at the top level, or inside one wrapper folder.
  const tops = new Set(names.map((n) => n.split('/')[0]));
  let prefix = '';
  if (!names.includes('project.godot') && tops.size === 1) {
    prefix = [...tops][0] + '/';
  }
  const out = {};
  for (const name of names) {
    if (name.includes('\\')) throw new ToolError(`zip entry "${name}" uses backslashes`);
    const rel = name.startsWith(prefix) ? name.slice(prefix.length) : name;
    if (rel === '') continue;
    const clean = cleanRelPath(rel);
    if (RESERVED_TOP.has(clean.split('/')[0])) continue; // ignore Godot cache folders in uploads
    out[clean] = entries[name];
  }
  if (!out['project.godot']) throw new ToolError('zip does not contain project.godot (at the top level or in one folder)');
  return out;
}

export function uploadFinish({ uploadId }) {
  const dir = uploadDir(uploadId);
  const meta = readMeta(dir);
  if (meta.received.length !== meta.parts) {
    throw new ToolError(`upload is incomplete: ${meta.received.length} of ${meta.parts} parts received`);
  }
  const partFiles = [];
  for (let i = 0; i < meta.parts; i++) partFiles.push(path.join(dir, 'parts', String(i).padStart(4, '0') + '.bin'));
  const bytes = Buffer.concat(partFiles.map((f) => readFileSync(f)));
  if (bytes.length > LIMITS.projectBytes) throw new ToolError(`zip is ${bytes.length} bytes; the limit is ${LIMITS.projectBytes}`);
  if (meta.sha256) {
    const actual = createHash('sha256').update(bytes).digest('hex');
    if (actual !== meta.sha256) throw new ToolError('sha256 of the joined zip does not match the value given to panda_upload_start');
  }
  let files;
  try {
    files = zipEntriesFor(bytes);
  } catch (err) {
    if (err instanceof ToolError) throw err;
    throw new ToolError(`not a valid zip file: ${err.message}`);
  }
  const target = path.join(PROJECTS_DIR, meta.project);
  const staging = path.join(PROJECTS_DIR, `.staging-${uploadId}`);
  rmSync(staging, { recursive: true, force: true });
  mkdirSync(staging, { recursive: true });
  let written = 0;
  for (const [rel, data] of Object.entries(files)) {
    const dest = path.join(staging, rel);
    mkdirSync(path.dirname(dest), { recursive: true });
    writeFileSync(dest, data);
    written++;
  }
  if (existsSync(target)) {
    if (!meta.replace) { rmSync(staging, { recursive: true, force: true }); throw new ToolError(`A project named "${meta.project}" already exists.`); }
    rmSync(target, { recursive: true, force: true });
  }
  renameSync(staging, target);
  rmSync(dir, { recursive: true, force: true });
  return { project: meta.project, files: written, bytes: Object.values(files).reduce((n, d) => n + d.length, 0) };
}

// ---- file tools ---------------------------------------------------------------

export function projectList({ project }) {
  const dir = projectDirFor(project);
  const files = walk(dir).map(({ rel, size }) => ({ path: rel, bytes: size }));
  return { project, files, totalBytes: files.reduce((n, f) => n + f.bytes, 0) };
}

export function projectRead({ project, path: rel }) {
  const dir = projectDirFor(project);
  const abs = resolveInside(dir, rel, { mustExist: true });
  const st = statSync(abs);
  if (!st.isFile()) throw new ToolError(`"${rel}" is not a file`);
  if (st.size > LIMITS.fileBytes) throw new ToolError(`"${rel}" is larger than ${LIMITS.fileBytes} bytes`);
  const bytes = readFileSync(abs);
  const text = isText(rel) ? bytes.toString('utf8') : null;
  return text !== null ? { path: rel, encoding: 'utf8', content: text } : { path: rel, encoding: 'base64', content: bytes.toString('base64') };
}

const TEXT_EXT = /\.(gd|tscn|tres|godot|cfg|gdshader|shader|json|md|txt|csv|import|gdextension|cs|xml|toml|yaml|yml)$/i;
function isText(rel) { return TEXT_EXT.test(rel); }

export function projectWrite({ project, path: rel, content, encoding = 'utf8' }) {
  const dir = projectDirFor(project);
  if (rel === SCREENSHOT_SCRIPT) throw new ToolError(`${SCREENSHOT_SCRIPT} is written by PANDA only`);
  const clean = cleanRelPath(rel);
  if (typeof content !== 'string') throw new ToolError('content must be a string');
  if (!['utf8', 'base64'].includes(encoding)) throw new ToolError('encoding must be "utf8" or "base64"');
  const bytes = encoding === 'base64' ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
  if (bytes.length > LIMITS.fileBytes) throw new ToolError(`file is ${bytes.length} bytes; the limit is ${LIMITS.fileBytes}`);
  const existing = walk(dir).length;
  const abs = resolveInside(dir, clean);
  if (!existsSync(abs) && existing >= LIMITS.maxFiles) throw new ToolError(`project already has ${LIMITS.maxFiles} files`);
  const totalNow = walk(dir).reduce((n, f) => n + f.size, 0);
  const before = existsSync(abs) ? statSync(abs).size : 0;
  if (totalNow - before + bytes.length > LIMITS.projectBytes) throw new ToolError(`project would exceed the ${LIMITS.projectBytes} byte limit`);
  mkdirSync(path.dirname(abs), { recursive: true });
  // Re-check the parent folders after creating them, in case something changed in between.
  resolveInside(dir, clean);
  writeFileSync(abs, bytes);
  return { path: clean, bytes: bytes.length, created: before === 0 };
}

export function projectDelete({ project, path: rel }) {
  const dir = projectDirFor(project);
  const abs = resolveInside(dir, rel, { mustExist: true });
  if (!statSync(abs).isFile()) throw new ToolError(`"${rel}" is not a file`);
  unlinkSync(abs);
  return { path: cleanRelPath(rel), deleted: true };
}

export function projectExport({ project }) {
  const dir = projectDirFor(project);
  const files = walk(dir);
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > LIMITS.projectBytes) throw new ToolError(`project is ${total} bytes; the export limit is ${LIMITS.projectBytes}`);
  const obj = {};
  for (const f of files) obj[f.rel] = new Uint8Array(readFileSync(f.full));
  const zip = Buffer.from(zipSync(obj, { level: 6 }));
  if (zip.length > LIMITS.projectBytes) throw new ToolError(`zip is ${zip.length} bytes; the limit is ${LIMITS.projectBytes}`);
  return { project, files: files.length, zipBytes: zip.length, zipBase64: zip.toString('base64') };
}

// ---- screenshots (real Godot rendering) ---------------------------------------

function runGodot(args, { timeoutMs = 120_000, env = process.env } = {}) {
  const godot = env.GODOT_BIN || 'godot';
  // With PANDA_XVFB=1 Godot runs on a virtual display (for servers without a screen).
  const useXvfb = env.PANDA_XVFB === '1';
  const cmd = useXvfb ? 'xvfb-run' : godot;
  const argv = useXvfb ? ['-a', godot, ...args] : args;
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, argv, { stdio: ['ignore', 'pipe', 'pipe'], env });
    const out = [];
    const err = [];
    const timer = setTimeout(() => child.kill('SIGKILL'), timeoutMs);
    child.stdout.on('data', (c) => out.push(c));
    child.stderr.on('data', (c) => err.push(c));
    child.on('error', () => { clearTimeout(timer); reject(new ToolError(`Could not start ${cmd}. Set GODOT_BIN to your Godot 4 executable${useXvfb ? ' and install xvfb' : ''}.`)); });
    child.on('close', (code, signal) => {
      clearTimeout(timer);
      if (signal) return reject(new ToolError(`Godot was stopped after ${timeoutMs / 1000} s.`));
      resolve({ code, stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8') });
    });
  });
}

const SHOT_SCRIPT = `extends SceneTree
# Written by PANDA. Loads the main scene, renders N frames, saves a PNG, quits.
func _init() -> void:
	var args := OS.get_cmdline_user_args()
	var out_path: String = args[0] if args.size() > 0 else "user://shot.png"
	var frames: int = int(args[1]) if args.size() > 1 else 60
	call_deferred("_shoot", out_path, frames)

func _shoot(out_path: String, frames: int) -> void:
	var main_path: String = ProjectSettings.get_setting("application/run/main_scene", "")
	var packed = load(main_path)
	if packed == null:
		print("PANDA_SHOT_ERROR main scene did not load: " + main_path)
		quit(1)
		return
	root.add_child(packed.instantiate())
	for i in range(frames):
		await process_frame
	var img := root.get_texture().get_image()
	var err := img.save_png(out_path)
	if err != OK:
		print("PANDA_SHOT_ERROR save failed: " + str(err))
		quit(1)
		return
	print("PANDA_SHOT_OK " + out_path)
	quit(0)
`;

export async function godotScreenshot({ project, frames = 60, name = 'shot', env = process.env }) {
  const dir = projectDirFor(project);
  if (!/^[a-z0-9_-]{1,40}$/.test(name)) throw new ToolError('name must be lowercase letters, digits, "-" or "_" (up to 40 characters)');
  if (!Number.isInteger(frames) || frames < 1 || frames > 600) throw new ToolError('frames must be a whole number from 1 to 600');
  mkdirSync(path.join(SCREENSHOTS_DIR, project), { recursive: true });
  const outAbs = path.join(SCREENSHOTS_DIR, project, `${name}.png`);
  const scriptAbs = path.join(dir, SCREENSHOT_SCRIPT);
  writeFileSync(scriptAbs, SHOT_SCRIPT);
  try {
    const run = await runGodot(['--path', dir, '--script', `res://${SCREENSHOT_SCRIPT}`, '--', outAbs, String(frames)], { env });
    const ok = run.stdout.includes('PANDA_SHOT_OK') && existsSync(outAbs) && statSync(outAbs).size > 0;
    if (!ok) {
      const reason = (run.stdout + run.stderr).split('\n').find((l) => /PANDA_SHOT_ERROR|ERROR|Parse Error/.test(l)) || `Godot exited with code ${run.code}`;
      throw new ToolError(`Screenshot failed: ${reason.trim()}`);
    }
    const png = readFileSync(outAbs);
    return { project, name, bytes: png.length, pngBase64: png.toString('base64'), path: `data/screenshots/${project}/${name}.png` };
  } finally {
    rmSync(scriptAbs, { force: true });
  }
}
