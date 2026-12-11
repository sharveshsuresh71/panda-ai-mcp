import { zipSync, strToU8 } from 'fflate';

export function buildZip(files) {
  const entries = {};
  for (const [path, content] of Object.entries(files)) {
    entries[path] = typeof content === 'string' ? strToU8(content) : content;
  }
  return zipSync(entries, { level: 6 });
}
