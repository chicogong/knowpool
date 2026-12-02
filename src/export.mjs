import path from 'node:path';
import * as fs from 'node:fs/promises';
import { copyBytes, inside, objectPath, requireThat, statOrNull } from './io.mjs';
import { readableNotes, checkReferences } from './notes.mjs';
import { manifests } from './sources.mjs';
import { snapshot } from './versioning.mjs';

function portable(text) {
  let value = text.normalize('NFC').replace(/[\\/:*?"<>|\p{Cc}]/gu, '-').trim().replace(/[. ]+$/g, '');
  if (!value || /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\.|$)/i.test(value)) value = '_' + value;
  return value;
}

function fitBytes(text, budget) {
  if (Buffer.byteLength(text) <= budget) return text;
  let result = '';
  for (const char of text) {
    const size = Buffer.byteLength(char);
    if (size > budget) break;
    result += char;
    budget -= size;
  }
  return result;
}

function allocate(label, id, used) {
  const name = portable(label);
  const extension = path.extname(name);
  const stem = name.slice(0, name.length - extension.length);
  let attempt = 0;
  for (;;) {
    const marker = attempt ? '--' + id.split('_')[1].slice(0, 10) + (attempt > 1 ? '-' + attempt : '') : '';
    const budget = 255 - Buffer.byteLength(marker);
    // Keep space for one complete stem character, even for an unusually long extension.
    const ext = fitBytes(extension, budget - Math.min(4, Buffer.byteLength(stem)));
    const candidate = fitBytes(stem, budget - Buffer.byteLength(ext)) + marker + ext;
    const key = candidate.normalize('NFKC').toLowerCase();
    if (!used.has(key)) {
      used.add(key);
      return candidate;
    }
    attempt++;
  }
}

function csv(value) {
  const s = String(value ?? '');
  return '"' + (/^\s*[=+@\-\t\r]/.test(s) ? "'" : '') + s.replaceAll('"', '""') + '"';
}
const html = text => String(text).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const href = relative => relative.split('/').map(part => encodeURIComponent(part)
  .replace(/[()']/g, c => '%' + c.charCodeAt(0).toString(16).toUpperCase())).join('/');

export async function exportVault(vault, target) {
  const name = path.resolve(target);
  const parent = await fs.realpath(path.dirname(name));
  const output = path.join(parent, path.basename(name));
  requireThat(!inside(vault.root, output) && !inside(output, vault.root), 'PATH', 'Choose a separate export directory');
  const prior = await statOrNull(output);
  requireThat(!prior || (prior.isDirectory() && !(await fs.readdir(output)).length), 'EXPORT_EXISTS',
    'Choose a new or empty directory. Existing files were preserved.');
  const view = await readableNotes(vault);
  const sources = vault.config.mode === 'personal' ? await manifests(vault)
    : view.ref === 'unborn-main' ? [] : [...snapshot(vault, view.ref).sources.values()];
  const byId = new Map(sources.map(m => [m.id, m]));
  for (const n of view.notes) checkReferences(n, byId);
  const staging = await fs.mkdtemp(path.join(parent, '.knowpool-export-'));
  const paths = new Map();
  const rows = [['source_id', 'filename', 'relative_path', 'sha256', 'bytes', 'kind', 'origin'].join(',')];
  const items = [];
  try {
    const originals = path.join(staging, 'originals');
    const notes = path.join(staging, 'notes');
    await fs.mkdir(originals);
    await fs.mkdir(notes);
    const sourceNames = new Set();
    for (const m of [...sources].sort((a, b) => a.id.localeCompare(b.id))) {
      const file = allocate(m.filename, m.id, sourceNames);
      const relative = 'originals/' + file;
      try { await copyBytes(await objectPath(vault.local, m.sha256), originals, () => path.join(originals, file), m); }
      catch (e) { throw Object.assign(new Error(m.id + ': ' + e.message), { code: e.code }); }
      paths.set(m.id, relative);
      rows.push([m.id, m.filename, relative, m.sha256, m.size, m.kind, m.url].map(csv).join(','));
    }
    const noteNames = new Set();
    for (const n of view.notes) {
      const file = allocate(portable(n.title) + '.md', n.id, noteNames);
      const refs = n.sources.map(ref => {
        const fragment = ref.at.startsWith('page:') ? '#page=' + ref.at.slice(5) : '';
        const url = href(paths.get(ref.id)) + fragment;
        return { label: byId.get(ref.id).filename + ' · ' + ref.at, url, at: ref.at, id: ref.id };
      });
      const citations = refs.map(ref => '- ' + ref.at + ' · [原件](../' + ref.url + ') · `' + ref.id + '`');
      await fs.writeFile(path.join(notes, file), ['# ' + n.title, n.body, '## 来源', citations.join('\n'), ''].join('\n\n'));
      items.push('<li><a href="' + href('notes/' + file) + '">' + html(n.title) + '</a><ul>' +
        refs.map(ref => '<li><a href="' + html(ref.url) + '">' + html(ref.label) + '</a></li>').join('') + '</ul></li>');
    }
    await fs.writeFile(path.join(staging, 'catalog.csv'), rows.join('\r\n') + '\r\n');
    const originalLinks = sources.map(m => '<li><a href="' + html(href(paths.get(m.id))) + '">' + html(m.filename) + '</a></li>');
    await fs.writeFile(path.join(staging, 'index.html'), '<!doctype html><html lang="zh-CN"><meta charset="utf-8">' +
      '<meta name="viewport" content="width=device-width,initial-scale=1"><title>KnowPool 知识导出</title>' +
      '<main><h1>知识导出</h1><p>' + html(vault.config.id + ' · ' + view.ref) + '</p><h2>知识与出处</h2><ul>' +
      items.join('') + '</ul><h2>原始资料</h2><ul>' + originalLinks.join('') + '</ul><a href="catalog.csv">文件清单</a></main></html>\n');
    await fs.rename(staging, output);
    return { vault: vault.config.id, ref: view.ref, notes: view.notes.length, sources: sources.length, index: path.join(output, 'index.html') };
  } finally { await fs.rm(staging, { recursive: true, force: true }); }
}
