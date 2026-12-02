import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';

const root = await fs.mkdtemp(path.join(os.tmpdir(), 'knowpool-demo-'));
const cli = fileURLToPath(new URL('../bin/knowpool.mjs', import.meta.url));
const html = fileURLToPath(new URL('./review.html', import.meta.url));
const a = path.join(root, 'device-a');
const b = path.join(root, 'device-b');
const bare = path.join(root, 'vault-demo.git');
const store = path.join(root, 'store');
const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull,
  GIT_AUTHOR_NAME: 'KnowPool Demo', GIT_AUTHOR_EMAIL: 'demo@localhost',
  GIT_COMMITTER_NAME: 'KnowPool Demo', GIT_COMMITTER_EMAIL: 'demo@localhost' };
function call(vault, ...args) {
  return JSON.parse(execFileSync(process.execPath, [cli, '--vault', vault, ...args], { encoding: 'utf8', env }));
}
function git(...args) {
  return execFileSync('git', args, { encoding: 'utf8', env, stdio: ['ignore', 'pipe', 'pipe'] });
}
try {
  await fs.mkdir(store);
  git('init', '--bare', '-b', 'main', bare);
  const vault = call(a, 'init');
  call(a, 'skill', 'install');
  const source = call(a, 'source', 'add', html, '--url', 'https://example.org/pilot/review');
  assert.equal(call(a, 'source', 'add', html).duplicate, true);
  const body = path.join(root, 'proposal.md');
  await fs.writeFile(body, '本轮以 450 毫秒为端点阈值，在 32 段录音上试验。错误率待测，生产选型暂缓。\n');
  const draft = call(a, 'draft', 'create', '--title', '语音试点的端点设置', '--type', 'decision', '--tag', 'ASR',
    '--source', source.id, '--at', 'para:2', '--source', source.id, '--at', 'para:3', '--body-file', body);
  const reviewed = call(a, 'draft', 'show', draft.draft);
  assert.equal(call(a, 'search', '端点').matches.length, 0);
  call(a, 'approve', draft.draft, '--digest', reviewed.digest);
  call(a, 'commit', '--message', 'knowledge: record pilot endpoint decision');
  const sent = call(a, 'sync', '--git-dir', bare, '--store', store);
  git('clone', bare, b);
  assert.equal(call(b, 'init').id, vault.id);
  const reception = call(b, 'restore', '--store', store);
  const note = call(b, 'search', '端点').matches[0];
  const excerpt = call(b, 'source', 'read', note.sources[0].id, '--at', note.sources[0].at);
  const original = path.join(root, 'restored-review.html');
  call(b, 'source', 'get', source.id, '--out', original);
  const bytes = await fs.readFile(original);
  assert.deepEqual(bytes, await fs.readFile(html));
  assert(!git('-C', b, 'ls-files').includes('review.html'));
  console.log(JSON.stringify({ scope: 'two local checkouts', vault: vault.id, state: sent.state, commit: sent.commit,
    verified: reception, title: note.title, locator: excerpt.at, evidence: excerpt.text,
    restoredSha256: createHash('sha256').update(bytes).digest('hex'), byteIdentical: true }, null, 2));
} finally { await fs.rm(root, { recursive: true, force: true }); }
