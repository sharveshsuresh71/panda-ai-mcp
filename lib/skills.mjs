// Read-only index of the vendored agent-skill libraries (SKILL.md files).
// Reads only files found by the index scan; ids are relative paths, never raw paths.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const SKILL_LIBRARIES = ['skills', 'awesome-gamedev-agent-skills'];
const MAX_BYTES = 200 * 1024;

let indexCache = null;

function walk(dir, out) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return out; }
  for (const e of entries) {
    if (e.isSymbolicLink()) continue; // never follow links out of the library
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else if (e.name === 'SKILL.md') out.push(p);
  }
  return out;
}

function frontmatter(text) {
  const m = /^---\n([\s\S]*?)\n---/.exec(text);
  const meta = {};
  if (m) for (const line of m[1].split('\n')) {
    const kv = /^(\w[\w-]*):\s*(.*)$/.exec(line);
    if (kv) meta[kv[1]] = kv[2].replace(/^["']|["']$/g, '').trim();
  }
  return meta;
}

export function skillIndex(vendorDir = path.join(root, 'vendor')) {
  if (indexCache && indexCache.vendorDir === vendorDir) return indexCache.items;
  const items = new Map();
  for (const lib of SKILL_LIBRARIES) {
    const libDir = path.join(vendorDir, lib);
    for (const file of walk(libDir, [])) {
      const id = `${lib}/${path.relative(libDir, path.dirname(file)).split(path.sep).join('/')}`;
      let text = '';
      try { text = readFileSync(file, 'utf8').slice(0, 4000); } catch { continue; }
      const meta = frontmatter(text);
      items.set(id, { id, library: lib, name: meta.name || path.basename(path.dirname(file)), description: meta.description || '', file });
    }
  }
  indexCache = { vendorDir, items };
  return items;
}

export function searchSkills(query, limit = 20, vendorDir) {
  const q = String(query ?? '').toLowerCase().trim();
  const terms = q.split(/\s+/).filter(Boolean);
  const scored = [];
  for (const s of skillIndex(vendorDir).values()) {
    const hay = `${s.id} ${s.name} ${s.description}`.toLowerCase();
    if (terms.length && !terms.every((t) => hay.includes(t))) continue;
    scored.push({ id: s.id, name: s.name, description: s.description.slice(0, 300) });
  }
  return scored.sort((a, b) => a.id.localeCompare(b.id)).slice(0, limit);
}

export function readSkill(id, vendorDir) {
  const item = skillIndex(vendorDir).get(String(id));
  if (!item) return null; // unknown id: refuse, do not touch the disk
  const size = statSync(item.file).size;
  const text = readFileSync(item.file, 'utf8');
  return { id: item.id, name: item.name, truncated: size > MAX_BYTES, text: text.slice(0, MAX_BYTES) };
}
