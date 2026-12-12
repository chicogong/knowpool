import * as fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { atomicText, dir, git, isHash, json, readFile, requireThat, run, sha, statOrNull } from './io.mjs';
import { allowContribution, idOf, idTypes, localMainCommit } from './vault.mjs';
import { readAt, validateLocator } from './sources.mjs';

const types = ['note', 'research', 'decision'];
async function noteFile(vault, id) {
  idOf('note', id);
  return path.join(await dir(vault.root, 'knowledge'), id + '.md');
}
async function draftFile(vault, id) {
  idOf('draft', id);
  return path.join(await dir(vault.local, 'drafts'), id + '.json');
}
function formatMarkdown(fields, body) {
  const lines = Object.entries(fields).map(([key, value]) => key + ': ' + JSON.stringify(value));
  return ['---', ...lines, '---', '', body.trim(), ''].join('\n');
}

export function parseNote(text, id) {
  idOf('note', id);
  const match = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(text.replaceAll('\r\n', '\n'));
  requireThat(match, 'FORMAT', 'Missing front matter in ' + id);
  const meta = Object.create(null);
  for (const line of match[1].split('\n')) {
    const pair = /^([a-z]+):\s*(.+)$/.exec(line);
    requireThat(pair && !Object.hasOwn(meta, pair[1]), 'FORMAT', 'Invalid front matter in ' + id);
    meta[pair[1]] = JSON.parse(pair[2]);
  }
  requireThat(meta.format === 1 && meta.id === id && typeof meta.title === 'string' && meta.title.trim()
    && types.includes(meta.type) && Array.isArray(meta.tags) && meta.tags.every(t => typeof t === 'string')
    && Array.isArray(meta.sources) && meta.sources.length && typeof meta.created === 'string'
    && typeof meta.updated === 'string' && match[2].trim(), 'FORMAT', 'Invalid note: ' + id);
  for (const ref of meta.sources) {
    idOf('source', ref.id);
    requireThat(typeof ref.at === 'string', 'LOCATOR', 'Missing evidence locator');
  }
  return { ...meta, body: match[2].trim() };
}

export function checkReferences(note, sources) {
  for (const ref of note.sources) {
    const source = sources.get(ref.id);
    requireThat(source, 'SOURCE', 'Missing source ' + ref.id + ' in ' + note.id);
    validateLocator(source, ref.at);
  }
}

export async function workingNotes(vault) {
  const files = await fs.readdir(await dir(vault.root, 'knowledge'));
  return Promise.all(files.filter(f => f.endsWith('.md') && idTypes.note.test(f.slice(0, -3))).sort().map(async f => {
    const id = f.slice(0, -3);
    return parseNote(await readFile(await noteFile(vault, id)), id);
  }));
}

// Git batch output uses byte lengths. Markdown and titles may contain arbitrary UTF-8 and newlines.
function readBatch(root, entries, notes) {
  if (!entries.length) return;
  const bytes = run('git', ['cat-file', '--batch'], root, {
    input: entries.map(entry => entry.oid).join('\n') + '\n', encoding: null
  });
  let offset = 0;
  for (const { id, oid, size } of entries) {
    const headerEnd = bytes.indexOf(10, offset);
    const bodyEnd = headerEnd + 1 + size;
    requireThat(headerEnd >= offset && bytes.toString('ascii', offset, headerEnd) === oid + ' blob ' + size
      && bytes[bodyEnd] === 10, 'TOOL', 'Unexpected Git blob response for ' + id);
    notes.push(parseNote(bytes.toString('utf8', headerEnd + 1, bodyEnd), id));
    offset = bodyEnd + 1;
  }
  requireThat(offset === bytes.length, 'TOOL', 'Unexpected trailing Git batch data');
}

export async function readableNotes(vault) {
  if (vault.config.mode === 'personal') return { ref: 'worktree', notes: await workingNotes(vault) };
  const ref = localMainCommit(vault);
  if (!ref) return { ref: 'unborn-main', notes: [] };
  const tree = git(vault.root, 'ls-tree', '-rlz', ref, '--', 'knowledge');
  const budget = 4 * 1024 * 1024;
  let batch = [];
  let bytes = 0;
  const notes = [];
  for (const record of tree.split('\0')) {
    const tab = record.indexOf('\t');
    const file = record.slice(tab + 1);
    if (!/^knowledge\/note_[^/]+\.md$/.test(file)) continue;
    const [, type, oid, length] = record.slice(0, tab).trim().split(/\s+/);
    const id = path.basename(file, '.md');
    const size = Number(length);
    requireThat(type === 'blob' && Number.isSafeInteger(size) && size >= 0, 'FORMAT', 'Expected a note blob for ' + id);
    const framedSize = oid.length + 8 + length.length + size;
    if (bytes + framedSize > budget) {
      readBatch(vault.root, batch, notes);
      batch = [];
      bytes = 0;
    }
    if (framedSize > budget) {
      notes.push(parseNote(git(vault.root, 'cat-file', 'blob', oid), id));
    } else {
      batch.push({ id, oid, size });
      bytes += framedSize;
    }
  }
  readBatch(vault.root, batch, notes);
  return { ref, notes };
}

export async function readableNote(vault, id) {
  idOf('note', id);
  const missing = 'No published note with that ID in this view';
  if (vault.config.mode === 'personal') {
    const text = await currentText(vault, id);
    requireThat(text !== null, 'NOTE', missing);
    return { ref: 'worktree', note: parseNote(text, id) };
  }
  const ref = localMainCommit(vault);
  const file = 'knowledge/' + id + '.md';
  requireThat(ref && git(vault.root, 'ls-tree', '-z', '--name-only', ref, '--', file) === file + '\0', 'NOTE', missing);
  return { ref, note: parseNote(git(vault.root, 'show', ref + ':' + file), id) };
}

export async function createDraft(vault, { title, bodyFile, sources, locators, update, type, tags }) {
  requireThat(title.trim() && sources.length && sources.length === locators.length,
    'INPUT', 'Give a title and one locator per source');
  const refs = sources.map((id, index) => ({ id: idOf('source', id), at: locators[index] }));
  for (const ref of refs) await readAt(vault, ref.id, ref.at);
  const note = update ? idOf('note', update) : 'note_' + randomUUID();
  const before = update ? await readFile(await noteFile(vault, note)) : null;
  const previous = before && parseNote(before, note);
  const now = new Date().toISOString();
  const markdown = formatMarkdown({
    format: 1, id: note, title: title.trim(), type: type ?? previous?.type ?? 'note',
    tags: tags ?? previous?.tags ?? [], created: previous?.created ?? now, updated: now, sources: refs
  }, await readFile(path.resolve(bodyFile)));
  parseNote(markdown, note);
  const draft = 'draft_' + randomUUID();
  const record = { vault: vault.config.id, draft, note, base: before === null ? null : sha(before), markdown };
  const bytes = json(record);
  await atomicText(await draftFile(vault, draft), bytes);
  return { draft, note, base: record.base, digest: sha(bytes) };
}

async function loadDraft(vault, id) {
  const bytes = await readFile(await draftFile(vault, id));
  const record = JSON.parse(bytes);
  requireThat(record.vault === vault.config.id && record.draft === id
    && (record.base === null || isHash(record.base)), 'DRAFT', 'Invalid draft or vault binding');
  parseNote(record.markdown, record.note);
  return { ...record, digest: sha(bytes) };
}
async function currentText(vault, note) {
  const file = await noteFile(vault, note);
  return await statOrNull(file) ? await readFile(file) : null;
}

export async function preview(vault, id) {
  const draft = await loadDraft(vault, id);
  const current = await currentText(vault, draft.note);
  const evidence = [];
  for (const ref of parseNote(draft.markdown, draft.note).sources) evidence.push(await readAt(vault, ref.id, ref.at));
  const stale = current !== draft.markdown && (current === null ? null : sha(current)) !== draft.base;
  return { ...draft, current, stale, evidence };
}

export async function approve(vault, id, digest) {
  allowContribution(vault);
  const draft = await loadDraft(vault, id);
  requireThat(isHash(digest) && digest === draft.digest, 'REVIEW_CHANGED', 'Review the current draft and its digest');
  const current = await currentText(vault, draft.note);
  if (current === draft.markdown) return { note: draft.note, digest, repeated: true };
  requireThat((current === null ? null : sha(current)) === draft.base,
    'STALE', 'The target note changed. Build a new draft against its current revision');
  for (const ref of parseNote(draft.markdown, draft.note).sources) await readAt(vault, ref.id, ref.at);
  await atomicText(await noteFile(vault, draft.note), draft.markdown, current !== null);
  return { note: draft.note, digest, repeated: false };
}

function buildSnippet(body, terms) {
  const flat = body.replace(/\s+/g, ' ').trim();
  if (flat.length <= 160) return flat;
  const lower = flat.toLowerCase();
  let hit = -1;
  for (const term of terms) {
    const pos = lower.indexOf(term);
    if (pos !== -1 && (hit === -1 || pos < hit)) hit = pos;
  }
  if (hit === -1) return flat.slice(0, 157) + '…';
  const start = Math.max(0, hit - 48);
  const end = Math.min(flat.length, start + 160);
  return (start > 0 ? '…' : '') + flat.slice(start, end).trim() + (end < flat.length ? '…' : '');
}

export async function search(vault, term) {
  requireThat(term.trim(), 'INPUT', 'Provide a nonempty search term');
  const { ref, notes } = await readableNotes(vault);
  const query = term.trim().toLowerCase();
  const terms = query.split(/\s+/).filter(Boolean);
  const scored = [];
  for (const n of notes) {
    const title = n.title.toLowerCase();
    const body = n.body.toLowerCase();
    const tagText = n.tags.join(' ').toLowerCase();
    const combined = `${title} ${tagText} ${body}`;
    if (!terms.every(t => combined.includes(t))) continue;
    let score = 0;
    if (title.includes(query)) score += 100;
    for (const t of terms) {
      if (title.includes(t)) score += 30;
      if (tagText.includes(t)) score += 15;
      if (body.includes(t)) score += 5;
    }
    scored.push({
      score,
      updated: n.updated,
      item: {
        id: n.id,
        title: n.title,
        type: n.type,
        tags: n.tags,
        updated: n.updated,
        snippet: buildSnippet(n.body, terms),
        sources: n.sources
      }
    });
  }
  scored.sort((a, b) => b.score - a.score || b.updated.localeCompare(a.updated) || a.item.id.localeCompare(b.item.id));
  return { vault: vault.config.id, ref, matches: scored.map(entry => entry.item) };
}
