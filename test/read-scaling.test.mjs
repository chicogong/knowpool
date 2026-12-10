import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, unlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { context, propose } from './support.mjs';

test('show reads a named personal note even when an unrelated hand-edited note is incomplete', t => {
  const c = context(t);
  const s = c.ok('source', 'add', c.file('original.txt', 'one\nevidence'));
  const draft = propose(c, s);
  c.ok('approve', draft.draft, '--digest', draft.digest);
  const other = 'note_50000000-0000-4000-a000-000000000002';
  writeFileSync(path.join(c.vault, 'knowledge', other + '.md'), '---\ntitle:');
  assert.equal(c.ok('show', draft.note).note.id, draft.note);
  assert.equal(c.fail('show', other), 'FORMAT');
  assert.equal(c.fail('verify'), 'FORMAT');
});

test('team reads retain merged Git content across byte-framed batches and UTF-8 notes', t => {
  const c = context(t, 'team');
  c.ok('commit', '--message', 'bootstrap');
  c.git('-C', c.vault, 'switch', '-c', 'knowledge/notes');
  const s = c.ok('source', 'add', c.file('source.txt', 'one\ntwo'));
  const draft = propose(c, s, '正文\n\n1a2b blob 5\n中文和 emoji 📖');
  c.ok('approve', draft.draft, '--digest', draft.digest);
  const first = path.join(c.vault, 'knowledge', draft.note + '.md');
  const original = readFileSync(first, 'utf8');
  unlinkSync(first);
  const ids = [1, 2, 3, 4].map(n => 'note_50000000-0000-4000-a000-' + String(n).padStart(12, '0'));
  // The first two fit together, the third starts a new batch, and the last exceeds the budget.
  const lengths = [1, 800000, 800000, 1500000];
  for (const [index, id] of ids.entries()) {
    const extra = '段'.repeat(lengths[index]);
    writeFileSync(path.join(c.vault, 'knowledge', id + '.md'), original.replace(draft.note, id) + extra + '\n');
  }
  c.ok('commit', '--message', 'record sources and notes');
  c.git('-C', c.vault, 'switch', 'main');
  c.git('-C', c.vault, 'merge', '--ff-only', 'knowledge/notes');
  c.git('-C', c.vault, 'switch', 'knowledge/notes');
  writeFileSync(path.join(c.vault, 'knowledge', ids[0] + '.md'), 'editing in the working tree');
  const result = c.ok('search', '中文和 emoji');
  assert.deepEqual(result.matches.map(n => n.id), ids);
  const visible = c.ok('show', ids[0]);
  assert.equal(visible.ref, result.ref);
  assert.match(visible.note.body, /1a2b blob 5\n中文和 emoji 📖/);
  const absent = 'note_70000000-0000-4000-a000-000000000005';
  assert.equal(c.fail('show', absent), 'NOTE');
});

test('multi-term search ranks title matches first with snippets and export writes a filterable index', t => {
  const c = context(t);
  const s = c.ok('source', 'add', c.file('pilot.txt', 'line 1\nendpoint threshold 450ms'));
  const d1 = c.ok('draft', 'create', '--title', 'General Meeting Notes', '--body-file', c.file('b1.md', 'Mentioned endpoint threshold 450ms inside body only.'), '--source', s.id, '--at', 'line:2');
  c.ok('approve', d1.draft, '--digest', d1.digest);
  const d2 = c.ok('draft', 'create', '--title', 'Endpoint Threshold Decision', '--body-file', c.file('b2.md', 'Adopted 450ms after review.'), '--source', s.id, '--at', 'line:2');
  c.ok('approve', d2.draft, '--digest', d2.digest);

  const ranked = c.ok('search', 'endpoint 450ms');
  assert.equal(ranked.matches.length, 2);
  assert.equal(ranked.matches[0].id, d2.note);
  assert.ok(ranked.matches[0].snippet.includes('450ms'));
  assert.equal(ranked.matches[0].type, 'note');

  const outDir = path.join(c.root, 'exported');
  const exp = c.ok('export', '--out', outDir);
  const indexHtml = readFileSync(exp.index, 'utf8');
  assert.match(indexHtml, /id="q"/);
  assert.match(indexHtml, /id="note-count"/);
  assert.match(indexHtml, /class="body-toggle"/);
  assert.match(indexHtml, /data-search=/);
  assert.match(indexHtml, /Endpoint Threshold Decision/);
});
