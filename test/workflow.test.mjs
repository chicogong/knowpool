import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { fileURLToPath } from 'node:url';
import { existsSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { cli, context, env, propose } from './support.mjs';

test('saved HTML → reviewed note → bare Git → new checkout → identical original', () => {
  const demo = fileURLToPath(new URL('../examples/demo.mjs', import.meta.url));
  const p = spawnSync(process.execPath, [demo], { env, encoding: 'utf8' });
  assert.equal(p.status, 0, p.stderr);
  const receipt = JSON.parse(p.stdout);
  assert.equal(receipt.verified.notes, 1);
  assert.equal(receipt.byteIdentical, true);
  assert.match(receipt.evidence, /450 毫秒/);
});

test('immutable CAS, stable first filename, idempotent init and lossless export', t => {
  const c = context(t);
  const first = c.ok('source', 'add', c.file('first.docx', Buffer.from([12, 0, 255, 66])));
  const second = c.ok('source', 'add', c.file('second.docx', Buffer.from([12, 0, 255, 66])));
  assert.equal(first.id, second.id);
  assert.equal(second.filename, 'first.docx');
  assert.equal(second.duplicate, true);
  assert.equal(c.ok('init').id, c.id);
  const dest = path.join(c.root, 'export.docx');
  c.ok('source', 'get', first.id, '--out', dest);
  assert.deepEqual(readFileSync(dest), Buffer.from([12, 0, 255, 66]));
  writeFileSync(dest, 'user file');
  assert.equal(c.fail('source', 'get', first.id, '--out', dest), 'INTEGRITY');
  assert.equal(readFileSync(dest, 'utf8'), 'user file');
  assert.equal(c.fail('source', 'read', '../knowpool.json', '--at', 'line:1'), 'ID');
  assert.equal(c.fail('source', 'read', first.id, '--at', 'page:1'), 'LOCATOR');
});

test('review digest follows exact draft bytes, base revision and repeated approval', t => {
  const c = context(t);
  const src = c.ok('source', 'add', c.file('meeting.md', '会议\n证据甲\n'));
  const first = propose(c, src);
  const location = path.join(c.vault, '.knowpool', 'drafts', first.draft + '.json');
  const record = JSON.parse(readFileSync(location, 'utf8'));
  record.markdown += '\n修订草案\n';
  writeFileSync(location, JSON.stringify(record));
  assert.equal(c.fail('approve', first.draft, '--digest', first.digest), 'REVIEW_CHANGED');
  const review = c.ok('draft', 'show', first.draft);
  c.ok('approve', first.draft, '--digest', review.digest);
  assert.equal(c.ok('approve', first.draft, '--digest', review.digest).repeated, true);
  const a = propose(c, src, '新方向甲', ['--update', first.note]);
  const b = propose(c, src, '新方向乙', ['--update', first.note]);
  c.ok('approve', b.draft, '--digest', b.digest);
  assert.equal(c.fail('approve', a.draft, '--digest', a.digest), 'STALE');
  assert.equal(c.ok('show', first.note).note.body, '新方向乙');
  assert.equal(c.fail('source', 'read', src.id, '--at', 'line:7'), 'LOCATOR');
});

test('concurrent writers produce exactly one accepted update', async t => {
  const c = context(t);
  const src = c.ok('source', 'add', c.file('note.txt', 'header\none\n'));
  const first = propose(c, src);
  c.ok('approve', first.draft, '--digest', first.digest);
  const drafts = ['左侧更新', '右侧更新'].map(body => propose(c, src, body, ['--update', first.note]));
  const results = await Promise.all(drafts.map(async d => {
    const child = spawn(process.execPath, [cli, '--vault', c.vault, 'approve', d.draft, '--digest', d.digest], { env });
    let err = '';
    child.stderr.on('data', c => { err += c; });
    const [code] = await once(child, 'close');
    return code === 0 ? 'ok' : JSON.parse(err).error;
  }));
  assert.equal(results.filter(s => s === 'ok').length, 1);
  assert(results.some(s => s === 'STALE' || s === 'BUSY'));
  assert(['左侧更新', '右侧更新'].includes(c.ok('show', first.note).note.body));
});

test('team contributions become searchable only after merge into local main', t => {
  const c = context(t, 'team');
  c.ok('commit', '--message', 'initialize team vault');
  c.ok(...c.sync);
  const input = c.file('test.txt', '演示\n试点\n');
  assert.equal(c.fail('source', 'add', input), 'BRANCH');
  c.git('-C', c.vault, 'switch', '-c', 'knowledge/asr-pilot');
  const src = c.ok('source', 'add', input);
  const d = propose(c, src);
  c.ok('approve', d.draft, '--digest', d.digest);
  c.ok('commit', '--message', 'propose pilot');
  c.ok(...c.sync);
  assert.equal(c.ok('search', '决策').matches.length, 0);
  assert.match(c.git('-C', c.vault, 'diff', '--stat', 'main...HEAD'), /knowledge\/note_/);
  c.git('-C', c.vault, 'switch', 'main');
  c.git('-C', c.vault, 'merge', '--ff-only', 'knowledge/asr-pilot');
  assert.equal(c.ok('search', '决策').matches[0].id, d.note);
  assert.equal(c.ok('history').commits.length, 2);
  assert.equal(c.fail(...c.sync), 'BRANCH');
});

test('corrupt or missing objects stop publication and restore without replacing bytes', t => {
  const c = context(t);
  c.ok('commit', '--message', 'bootstrap');
  const before = c.ok(...c.sync).commit;
  const src = c.ok('source', 'add', c.file('r.txt', 'payload'));
  c.ok('commit', '--message', 'record source');
  const localObject = path.join(c.vault, '.knowpool', 'objects', 'sha256', src.sha256.slice(0, 2), src.sha256);
  const folder = path.join(c.store, c.id, 'objects', 'sha256', src.sha256.slice(0, 2));
  mkdirSync(folder, { recursive: true });
  const target = path.join(folder, src.sha256);
  writeFileSync(target, 'payloae');
  assert.equal(c.fail(...c.sync), 'INTEGRITY');
  assert.equal(c.git('--git-dir', c.bare, 'rev-parse', 'main'), before);
  rmSync(target);
  rmSync(localObject);
  assert.equal(c.fail(...c.sync), 'FILE');
  assert.equal(c.git('--git-dir', c.bare, 'rev-parse', 'main'), before);
  c.ok('source', 'add', path.join(c.root, 'r.txt'));
  const pushed = c.ok(...c.sync);
  assert.equal(c.ok(...c.sync).commit, pushed.commit);
  const clone = path.join(c.root, 'restored');
  c.git('clone', c.bare, clone);
  writeFileSync(target, 'payloae');
  const bad = c.invoke(clone, 'restore', '--store', c.store);
  assert.equal(JSON.parse(bad.stderr).error, 'INTEGRITY');
  assert(!existsSync(path.join(clone, '.knowpool', 'objects', 'sha256', src.sha256.slice(0, 2), src.sha256)));
});

test('non-fast-forward push and cross-vault destination preserve the receiving ref', t => {
  const c = context(t);
  c.ok('commit', '--message', 'initial');
  c.ok(...c.sync);
  const clone = path.join(c.root, 'clone');
  c.git('clone', c.bare, clone);
  c.at(clone, 'source', 'add', c.file('b.txt', 'second clone'));
  c.at(clone, 'commit', '--message', 'from B');
  const tip = c.at(clone, ...c.sync).commit;
  c.ok('source', 'add', c.file('a.txt', 'first clone'));
  c.ok('commit', '--message', 'from A');
  assert.equal(c.fail(...c.sync), 'TOOL');
  assert.equal(c.git('--git-dir', c.bare, 'rev-parse', 'main'), tip);
  const other = context(t);
  other.ok('commit', '--message', 'unrelated vault');
  assert.equal(other.fail('sync', '--git-dir', c.bare, '--store', c.store), 'VAULT');
});

test('push checks reachable history, including removed references and unexpected tracked files', t => {
  const c = context(t);
  const src = c.ok('source', 'add', c.file('brief.txt', 'first version'));
  const originalRev = c.ok('commit', '--message', 'record original').commit;
  rmSync(path.join(c.vault, 'sources', src.id + '.json'));
  c.ok('commit', '--message', 'remove current reference');
  writeFileSync(path.join(c.vault, 'scratch.txt'), 'private scratch');
  assert.equal(c.ok(...c.sync).verifiedObjects, 1);
  const clone = path.join(c.root, 'history-clone');
  c.git('clone', c.bare, clone);
  assert(!existsSync(path.join(clone, 'scratch.txt')));
  c.git('-C', clone, 'checkout', '--detach', originalRev);
  assert.equal(c.at(clone, 'restore', '--store', c.store).sources, 1);
  assert.equal(c.at(clone, 'source', 'read', src.id, '--at', 'line:1').text, 'first version');
  const rawPath = path.join(c.vault, 'raw.bin');
  writeFileSync(rawPath, 'local only');
  c.git('-C', c.vault, 'add', 'raw.bin');
  assert.equal(c.fail('commit', '--message', 'should not send unrelated index'), 'STAGED');
  c.git('-C', c.vault, 'commit', '-m', 'manually staged a raw file');
  c.git('-C', c.vault, 'rm', 'raw.bin');
  c.git('-C', c.vault, 'commit', '-m', 'deleted later');
  assert.equal(c.fail(...c.sync), 'HISTORY');
});

test('project skill installation preserves local edits and refuses symlinked managed directories', t => {
  const c = context(t);
  const { installed } = c.ok('skill', 'install');
  assert.equal(c.ok('skill', 'install').installed, installed);
  assert.match(readFileSync(installed, 'utf8'), /name: knowpool/);
  writeFileSync(installed, 'local customization');
  assert.equal(c.fail('skill', 'install'), 'EXISTS');
  assert(c.git('-C', c.vault, 'check-ignore', installed));
  symlinkSync(c.store, path.join(c.vault, 'sources'), 'dir');
  assert.equal(c.fail('source', 'add', c.file('example.md', 'note')), 'PATH');
});

test('init adopts an empty directory, preserves nonempty folders and is repeatable', t => {
  const c = context(t);
  const empty = path.join(c.root, 'empty');
  mkdirSync(empty);
  const created = c.at(empty, 'init', '--mode', 'team');
  assert.equal(c.at(empty, 'init').id, created.id);
  assert.deepEqual(c.at(empty, 'history').commits, []);
  assert.equal(c.at(empty, 'search', 'anything').ref, 'unborn-main');
  const ordinary = path.join(c.root, 'ordinary');
  mkdirSync(ordinary);
  writeFileSync(path.join(ordinary, 'mine.md'), 'keep this');
  assert.equal(JSON.parse(c.invoke(ordinary, 'init').stderr).error, 'VAULT');
  assert(!existsSync(path.join(ordinary, '.git')));
  assert.equal(readFileSync(path.join(ordinary, 'mine.md'), 'utf8'), 'keep this');
});
