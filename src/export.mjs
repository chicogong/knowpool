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
      const excerpt = n.body.replace(/\s+/g, ' ').slice(0, 180) + (n.body.length > 180 ? '…' : '');
      const searchText = [n.title, n.type, ...n.tags, n.body, ...refs.map(r => r.label + ' ' + r.id)].join(' ').toLowerCase();
      const tagHtml = n.tags.map(t => '<button type="button" class="tag" data-tag="' + html(t) + '">#' + html(t) + '</button>').join('');
      const fullBodyHtml = n.body.trim()
        ? '<details class="body-toggle"><summary>展开全文</summary><div class="full-body">' + html(n.body.trim()) + '</div></details>'
        : '';
      items.push(
        '<li class="card" data-search="' + html(searchText) + '" data-kind="note">' +
        '<div class="card-head"><a class="card-title" href="' + href('notes/' + file) + '">' + html(n.title) + '</a>' +
        '<span class="badge">' + html(n.type) + '</span></div>' +
        '<p class="excerpt">' + html(excerpt) + '</p>' +
        fullBodyHtml +
        (tagHtml ? '<div class="tags">' + tagHtml + '</div>' : '') +
        '<ul class="refs">' + refs.map(ref => '<li><a href="' + html(ref.url) + '">' + html(ref.label) + '</a></li>').join('') + '</ul></li>'
      );
    }
    await fs.writeFile(path.join(staging, 'catalog.csv'), rows.join('\r\n') + '\r\n');
    const originalLinks = sources.map(m =>
      '<li class="src-item" data-search="' + html((m.filename + ' ' + m.id + ' ' + m.kind).toLowerCase()) + '" data-kind="source">' +
      '<a href="' + html(href(paths.get(m.id))) + '">' + html(m.filename) + '</a>' +
      '<span class="meta">' + html(m.kind + ' · ' + m.id + ' · ' + m.sha256.slice(0, 12)) + '</span></li>'
    );
    const css = [
      ':root{color-scheme:light dark;--bg:#f6f7f9;--card:#fff;--ink:#161b22;--muted:#5c6673;--line:#dde2e9;--accent:#287265;--chip:#eef3f1}',
      '@media(prefers-color-scheme:dark){:root{--bg:#0f141a;--card:#161d26;--ink:#e6edf5;--muted:#9aa7b8;--line:#263242;--accent:#4ec4ae;--chip:#1a2d2a}}',
      '*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.6 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}',
      'main{max-width:920px;margin:0 auto;padding:32px 20px 64px}header{display:flex;flex-wrap:wrap;gap:12px;align-items:baseline;justify-content:space-between;border-bottom:1px solid var(--line);padding-bottom:16px}',
      'h1{margin:0;font-size:26px;letter-spacing:-.02em}h2{margin:28px 0 12px;font-size:17px}.sub{color:var(--muted);font-size:13px;margin:4px 0 0}',
      '.bar{display:flex;flex-wrap:wrap;gap:10px;align-items:center;margin:20px 0}.bar input{flex:1 1 260px;padding:10px 14px;border:1px solid var(--line);border-radius:8px;background:var(--card);color:var(--ink);font:inherit}',
      '.pill{display:inline-flex;align-items:center;padding:6px 11px;border:1px solid var(--line);border-radius:999px;background:var(--card);color:var(--muted);font-size:12px;text-decoration:none;cursor:default}',
      'a.pill,button.pill{cursor:pointer}a.pill:hover,button.pill:hover{border-color:var(--accent);color:var(--accent)}',
      '.grid{list-style:none;padding:0;margin:0;display:grid;gap:12px}',
      '.card{padding:16px 18px;background:var(--card);border:1px solid var(--line);border-radius:10px}',
      '.card-head{display:flex;gap:10px;align-items:center;justify-content:space-between}.card-title{font-weight:700;font-size:16px;color:var(--ink);text-decoration:none}',
      '.card-title:hover{color:var(--accent)}.badge{padding:2px 8px;border-radius:999px;background:var(--chip);color:var(--accent);font-size:11px;font-weight:600;text-transform:uppercase}',
      '.excerpt{margin:8px 0 10px;color:var(--muted);font-size:13.5px}',
      '.body-toggle{margin:0 0 10px}.body-toggle summary{cursor:pointer;font-size:12.5px;color:var(--accent);user-select:none;display:inline-block}',
      '.body-toggle summary:hover{text-decoration:underline}.full-body{margin-top:8px;padding:12px 14px;border-radius:8px;background:var(--bg);border:1px solid var(--line);font-size:13.5px;line-height:1.65;white-space:pre-wrap;color:var(--ink)}',
      '.tags{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:8px}',
      '.tag{padding:2px 8px;border-radius:4px;background:var(--bg);border:1px solid var(--line);font:11.5px/1.4 inherit;color:var(--muted);cursor:pointer;transition:border-color 120ms,color 120ms}',
      '.tag:hover{border-color:var(--accent);color:var(--accent)}',
      '.refs{margin:8px 0 0;padding-left:18px;font-size:13px}.refs a,.src-item a{color:var(--accent);text-decoration:none}.refs a:hover,.src-item a:hover{text-decoration:underline}',
      '.src-item{display:flex;flex-wrap:wrap;justify-content:space-between;gap:8px;padding:10px 14px;background:var(--card);border:1px solid var(--line);border-radius:8px}',
      '.meta{color:var(--muted);font:12px/1.4 ui-monospace,SFMono-Regular,Consolas,monospace}.hidden{display:none!important}'
    ].join('');
    const filterJs =
      'const q=document.getElementById("q"),clearBtn=document.getElementById("clear-q"),countEl=document.getElementById("note-count"),items=[...document.querySelectorAll("[data-search]")],totalNotes=items.filter(el=>el.dataset.kind==="note").length;' +
      'function applyFilter(){const raw=q?q.value.trim():"";const terms=raw.toLowerCase().split(/\\s+/).filter(Boolean);let visNotes=0;' +
      'items.forEach(el=>{const hay=el.getAttribute("data-search")||"";const show=terms.every(t=>hay.includes(t));el.classList.toggle("hidden",!show);if(show&&el.dataset.kind==="note")visNotes++;});' +
      'if(countEl)countEl.textContent=terms.length?(visNotes+" / "+totalNotes+" 条笔记"):(totalNotes+" 条笔记");' +
      'if(clearBtn)clearBtn.classList.toggle("hidden",!terms.length);}' +
      'q&&q.addEventListener("input",applyFilter);' +
      'clearBtn&&clearBtn.addEventListener("click",()=>{q.value="";applyFilter();q.focus();});' +
      'document.addEventListener("click",e=>{const btn=e.target.closest("[data-tag]");if(!btn||!q)return;q.value=btn.dataset.tag;applyFilter();});';
    await fs.writeFile(
      path.join(staging, 'index.html'),
      '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">' +
      '<title>KnowPool 知识导出</title><style>' + css + '</style></head><body><main>' +
      '<header><div><h1>KnowPool 知识导出</h1><p class="sub">' + html(vault.config.id + ' · ' + view.ref) + '</p></div>' +
      '<a class="pill" href="catalog.csv">下载 catalog.csv (' + sources.length + ' 份原件)</a></header>' +
      '<div class="bar"><input id="q" type="search" placeholder="筛选笔记标题、标签、正文或原件文件名…" aria-label="筛选导出内容">' +
      '<button id="clear-q" type="button" class="pill hidden">清空</button>' +
      '<span id="note-count" class="pill">' + view.notes.length + ' 条笔记</span><span class="pill">' + sources.length + ' 份原件</span></div>' +
      '<h2>知识与出处</h2><ul class="grid">' + items.join('') + '</ul>' +
      '<h2>原始资料</h2><ul class="grid">' + originalLinks.join('') + '</ul>' +
      '</main><script>' + filterJs + '</script></body></html>\n'
    );
    await fs.rename(staging, output);
    return { vault: vault.config.id, ref: view.ref, notes: view.notes.length, sources: sources.length, index: path.join(output, 'index.html') };
  } finally { await fs.rm(staging, { recursive: true, force: true }); }
}
