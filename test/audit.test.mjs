import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { cli, context, env, propose } from './support.mjs';

test('setup resolves a relative clone source from the caller and can reopen it', t => {
  const c = context(t);
  c.ok('commit', '--message', 'bootstrap');
  c.ok(...c.sync);
  const reader = path.join('readers', 'fresh');
  for (const url of ['./remote.git', 'remote.git', c.bare]) {
    const p = spawnSync(process.execPath, [cli, 'setup', '--clone', url, '--vault', reader],
      { cwd: c.root, env, encoding: 'utf8' });
    assert.equal(p.status, 0, p.stderr);
    assert.equal(JSON.parse(p.stdout).vault, c.id);
  }
  assert(existsSync(path.join(c.root, reader, '.agents/skills/knowpool/SKILL.md')));
  assert.equal(c.git('-C', reader, 'remote', 'get-url', 'origin'), realpathSync(c.bare));
});

test('export preserves extensions and citation links for long Chinese filenames and colliding titles', t => {
  const c = context(t);
  const filename = '资'.repeat(75) + '.txt';
  const title = '晨'.repeat(100);
  for (const folder of ['first', 'second']) {
    mkdirSync(path.join(c.root, folder));
    const src = c.ok('source', 'add', c.file(path.join(folder, filename), folder + '\n'));
    const draft = c.ok('draft', 'create', '--title', title, '--body-file', c.file('body.md', folder),
      '--source', src.id, '--at', 'line:1');
    c.ok('approve', draft.draft, '--digest', draft.digest);
  }
  const out = path.join(c.root, 'export');
  c.ok('export', '--out', out);
  const notes = readdirSync(path.join(out, 'notes'));
  const originals = readdirSync(path.join(out, 'originals'));
  assert.equal(notes.length, 2);
  assert.equal(originals.length, 2);
  for (const name of originals) assert.equal(path.extname(name), '.txt');
  const linkedText = [];
  for (const name of notes) {
    assert.equal(path.extname(name), '.md');
    assert(Buffer.byteLength(name) <= 255);
    const md = readFileSync(path.join(out, 'notes', name), 'utf8');
    const link = /\[原件\]\(([^)]+)\)/.exec(md)[1];
    linkedText.push(readFileSync(path.resolve(out, 'notes', decodeURIComponent(link)), 'utf8').trim());
  }
  assert.deepEqual(linkedText.sort(), ['first', 'second']);
});

test('team search citations resolve from local main even in an older contribution branch', t => {
  const c = context(t, 'team');
  c.ok('commit', '--message', 'bootstrap');
  c.git('-C', c.vault, 'branch', 'knowledge/older');
  c.git('-C', c.vault, 'switch', '-c', 'knowledge/evidence');
  const data = 'primary source\nquoted passage\n';
  const src = c.ok('source', 'add', c.file('review.txt', data));
  const draft = propose(c, src);
  c.ok('approve', draft.draft, '--digest', draft.digest);
  c.ok('commit', '--message', 'review evidence');
  c.git('-C', c.vault, 'switch', 'main');
  c.git('-C', c.vault, 'merge', '--ff-only', 'knowledge/evidence');
  c.git('-C', c.vault, 'switch', 'knowledge/older');
  const hit = c.ok('search', '语音').matches[0];
  assert.equal(hit.id, draft.note);
  const [ref] = c.ok('show', hit.id).note.sources;
  assert.equal(c.ok('source', 'read', ref.id, '--at', ref.at).text, 'quoted passage');
  const out = path.join(c.root, 'retrieved.txt');
  c.ok('source', 'get', ref.id, '--out', out);
  assert.equal(readFileSync(out, 'utf8'), data);
  assert.equal(c.fail('draft', 'create', '--title', 'old branch', '--body-file', c.file('draft.md', 'body'),
    '--source', ref.id, '--at', ref.at), 'FILE');
  // This branch assigns a different filename and adapter to the same bytes.
  const local = c.ok('source', 'add', c.file('copy.bin', data));
  assert.equal(local.id, ref.id);
  assert.equal(c.ok('source', 'read', ref.id, '--at', ref.at).filename, 'review.txt');
  const fresh = c.ok('source', 'add', c.file('branch.txt', 'branch-only'));
  assert.equal(c.ok('source', 'read', fresh.id, '--at', 'line:1').text, 'branch-only');
});

test('doctor reports the GitHub CLI used by the team PR workflow', t => {
  const c = context(t);
  const p = spawnSync('gh', ['--version'], { env, encoding: 'utf8' });
  const expected = p.status === 0 ? p.stdout.split('\n')[0].trim() : null;
  assert.equal(c.ok('doctor').gh, expected);
});

test('a partial pull can retry after a missing object and a divergent pull preserves both heads', t => {
  const c = context(t);
  c.ok('commit', '--message', 'bootstrap');
  c.ok(...c.sync);
  const reader = path.join(c.root, 'reader');
  c.at(reader, 'setup', '--clone', c.bare);
  const before = c.git('-C', reader, 'rev-parse', 'HEAD');
  const added = ['one', 'two'].map(name => c.ok('source', 'add', c.file(name + '.txt', name)));
  const commit = c.ok('commit', '--message', 'two sources').commit;
  c.ok(...c.sync);
  const sorted = added.sort((a, b) => a.id.localeCompare(b.id));
  const object = (base, m) => path.join(base, 'objects', 'sha256', m.sha256.slice(0, 2), m.sha256);
  const cloudObject = object(path.join(c.store, c.id), sorted[1]);
  rmSync(cloudObject);
  const pull = ['pull', '--remote', 'origin', '--store', c.store];
  assert.equal(c.invoke(reader, ...pull).status, 1);
  assert.equal(c.git('-C', reader, 'rev-parse', 'HEAD'), before);
  assert(existsSync(object(path.join(reader, '.knowpool'), sorted[0])));
  writeFileSync(cloudObject, readFileSync(path.join(c.root, sorted[1].filename)));
  assert.equal(c.at(reader, ...pull).commit, commit);
  assert.equal(c.at(reader, 'verify').sources, 2);
  c.at(reader, 'source', 'add', c.file('reader.txt', 'reader contribution'));
  const local = c.at(reader, 'commit', '--message', 'reader change').commit;
  c.ok('source', 'add', c.file('author.txt', 'author contribution'));
  const remote = c.ok('commit', '--message', 'author change').commit;
  c.ok(...c.sync);
  assert.equal(JSON.parse(c.invoke(reader, ...pull).stderr).error, 'DIVERGED');
  assert.equal(c.git('-C', reader, 'rev-parse', 'HEAD'), local);
  assert.equal(c.git('-C', c.bare, 'rev-parse', 'refs/heads/main'), remote);
});

test('the npm package includes the bilingual guides, their local artwork and the atlas test fixtures', () => {
  const root = path.dirname(path.dirname(cli));
  const pack = spawnSync('npm', ['pack', '--dry-run', '--ignore-scripts', '--json'],
    { cwd: root, env, encoding: 'utf8' });
  assert.equal(pack.status, 0, pack.stderr);
  const [result] = JSON.parse(pack.stdout);
  const files = new Set(result.files.map(file => file.path));
  for (const file of [
    'README.md', 'README.en.md', 'CHANGELOG.md', 'docs/brand/knowpool.svg', 'docs/brand/workflow.svg',
    'test/fixtures/two-pages.pdf', 'test/workflow.test.mjs', 'test/release.test.mjs'
  ])
    assert(files.has(file), 'Missing linked file ' + file);
});
