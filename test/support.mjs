import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import assert from 'node:assert/strict';

export const cli = fileURLToPath(new URL('../bin/knowpool.mjs', import.meta.url));
export const env = { ...process.env, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: os.devNull,
  GIT_AUTHOR_NAME: 'KnowPool Test', GIT_AUTHOR_EMAIL: 'test@localhost',
  GIT_COMMITTER_NAME: 'KnowPool Test', GIT_COMMITTER_EMAIL: 'test@localhost' };

export function context(t, mode = 'personal', overrides = {}) {
  const taskEnv = { ...env, ...overrides };
  const root = mkdtempSync(path.join(os.tmpdir(), 'knowpool-test-'));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const vault = path.join(root, 'vault');
  const store = path.join(root, 'store');
  const bare = path.join(root, 'remote.git');
  mkdirSync(store);
  function invoke(where, ...args) {
    const p = spawnSync(process.execPath, [cli, '--vault', where, ...args], { env: taskEnv, encoding: 'utf8' });
    if (p.error) throw p.error;
    return p;
  }
  function at(where, ...args) {
    const p = invoke(where, ...args);
    assert.equal(p.status, 0, p.stderr);
    return JSON.parse(p.stdout);
  }
  const ok = (...args) => at(vault, ...args);
  function fail(...args) {
    const p = invoke(vault, ...args);
    assert.equal(p.status, 1, p.stdout);
    return JSON.parse(p.stderr).error;
  }
  function git(...args) {
    const p = spawnSync('git', args, { cwd: root, env: taskEnv, encoding: 'utf8' });
    assert.equal(p.status, 0, p.stderr);
    return p.stdout.trim();
  }
  function file(name, body) {
    const out = path.join(root, name);
    writeFileSync(out, body);
    return out;
  }
  git('init', '--bare', '-b', 'main', bare);
  const id = ok('init', '--mode', mode).id;
  return { root, vault, store, bare, id, invoke, at, ok, fail, git, file,
    sync: ['sync', '--git-dir', bare, '--store', store] };
}

export function propose(c, source, body = '结论甲', more = []) {
  return c.ok('draft', 'create', '--title', '语音决策', '--body-file', c.file('body.md', body),
    '--source', source.id, '--at', 'line:2', ...more);
}
