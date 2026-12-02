import * as fs from 'node:fs/promises';
import path from 'node:path';
import { dir, git, inside, requireThat, withLock, branch } from './io.mjs';
import { external, openStore } from './storage.mjs';
import { configFile, idTypes, parseConfig } from './vault.mjs';
import { manifests, parseManifest, verifiedPath } from './sources.mjs';
import { checkReferences, parseNote, workingNotes } from './notes.mjs';

function role(file) {
  if (file === configFile || file === '.gitignore') return 'config';
  if (['README.md', '.github/CODEOWNERS', '.github/pull_request_template.md',
    '.github/workflows/knowpool-verify.yml'].includes(file)) return 'policy';
  const [folder, name, ...nested] = file.split('/');
  if (!name || nested.length) return null;
  if (folder === 'sources' && name.endsWith('.json') && idTypes.source.test(name.slice(0, -5))) return 'source';
  if (folder === 'knowledge' && name.endsWith('.md') && idTypes.note.test(name.slice(0, -3))) return 'note';
  return null;
}

export function changes(vault) {
  return git(vault.root, 'status', '--porcelain=v1', '-z', '--no-renames', '--untracked-files=all')
    .split('\0').filter(Boolean).map(row => ({ state: row.slice(0, 2), file: row.slice(3) }));
}

export async function verify(vault, { metadataOnly = false } = {}) {
  if (metadataOnly) {
    for (const row of git(vault.root, 'ls-files', '--stage', '-z').split('\0').filter(Boolean)) {
      const file = row.slice(row.indexOf('\t') + 1);
      requireThat(row.startsWith('100644 ') && role(file), 'HISTORY', 'Unexpected tracked path or mode: ' + file);
    }
  }
  for (const folder of ['knowledge', 'sources']) {
    for (const file of await fs.readdir(await dir(vault.root, folder))) {
      requireThat(role(folder + '/' + file), 'FORMAT', 'Unexpected vault file: ' + folder + '/' + file);
    }
  }
  const sources = await manifests(vault);
  const map = new Map(sources.map(m => [m.id, m]));
  if (!metadataOnly) for (const m of sources) await verifiedPath(vault, m);
  const notes = await workingNotes(vault);
  for (const n of notes) checkReferences(n, map);
  return { vault: vault.config.id, sources: sources.length, notes: notes.length, verified: true,
    checks: metadataOnly ? 'metadata' : 'metadata-and-objects' };
}

export async function commit(vault, message) {
  requireThat(message.trim(), 'INPUT', 'Supply a commit message');
  const pending = changes(vault);
  const files = pending.filter(item => role(item.file)).map(item => item.file);
  requireThat(!pending.some(item => !role(item.file) && item.state[0] !== '?' && item.state[0] !== ' '),
    'STAGED', 'The index contains other staged paths. Finish or unstage them first');
  if (vault.config.mode === 'team' && branch(vault.root) === 'main') {
    requireThat(files.every(file => role(file) === 'config' || role(file) === 'policy'),
      'BRANCH', 'Submit team content from a contribution branch');
  }
  await verify(vault);
  if (!files.length) return { changed: false };
  git(vault.root, 'add', '-A', '--', ...files);
  git(vault.root, 'commit', '--only', '-m', message, '--', ...files);
  return { changed: true, commit: git(vault.root, 'rev-parse', 'HEAD').trim(), files };
}

// Validate exactly the reachable commits which Git could send, including earlier
// versions whose notes or sources have since been removed. Reuse identical blobs.
export function snapshot(vault, rev, cache = new Map()) {
  const sources = new Map();
  const notes = [];
  let sameVault = false;
  const records = git(vault.root, 'ls-tree', '-r', '-z', rev).split('\0').filter(Boolean);
  for (const record of records) {
    const split = record.indexOf('\t');
    const [mode, , oid] = record.slice(0, split).split(' ');
    const file = record.slice(split + 1);
    const kind = role(file);
    requireThat(mode === '100644' && kind, 'HISTORY', 'Unexpected path or mode in ' + rev + ': ' + file);
    if (kind === 'policy' || file === '.gitignore') continue;
    if (!cache.has(oid)) cache.set(oid, git(vault.root, 'cat-file', 'blob', oid));
    const contents = cache.get(oid);
    if (file === configFile) {
      const config = parseConfig(contents);
      sameVault = config.id === vault.config.id && config.mode === vault.config.mode;
    } else if (kind === 'source') {
      const m = parseManifest(contents, path.basename(file, '.json'));
      sources.set(m.id, m);
    } else if (kind === 'note') notes.push(parseNote(contents, path.basename(file, '.md')));
  }
  requireThat(sameVault, 'VAULT', 'History contains a different or unrecognized vault: ' + rev);
  for (const note of notes) checkReferences(note, sources);
  return { sources, notes };
}

function historySources(vault, head) {
  const all = new Map();
  const cache = new Map();
  for (const rev of git(vault.root, 'rev-list', head).trim().split('\n')) {
    for (const m of snapshot(vault, rev, cache).sources.values()) {
      const earlier = all.get(m.id);
      requireThat(!earlier || earlier.size === m.size, 'HISTORY', 'Conflicting size for ' + m.id);
      all.set(m.id, m);
    }
  }
  return [...all.values()];
}

function clean(vault) {
  const pending = changes(vault).filter(item => item.state !== '??' || role(item.file));
  requireThat(!pending.length, 'DIRTY', 'Commit pending vault changes: ' + pending.map(item => item.file).join(', '));
  requireThat(git(vault.root, 'rev-parse', '--is-shallow-repository').trim() === 'false', 'HISTORY', 'Use a complete clone');
}

function sameConfig(vault, text) {
  const other = parseConfig(text);
  requireThat(other.id === vault.config.id && other.mode === vault.config.mode, 'VAULT', 'Destination belongs to a different vault');
}

function remoteUrl(vault, name, push) {
  requireThat(/^[a-zA-Z0-9][\w./-]*$/.test(name) && git(vault.root, 'remote').trim().split('\n').includes(name),
    'REMOTE', 'Choose a configured Git remote');
  const urls = git(vault.root, 'remote', 'get-url', ...(push ? ['--push'] : []), '--all', name).trim().split('\n');
  requireThat(urls.length === 1 && !urls[0].startsWith('-') && !urls[0].includes('::'), 'REMOTE', 'Expected a single ordinary Git endpoint');
  return urls[0];
}
function fetchTip(vault, url, ref, expected) {
  git(vault.root, 'fetch', '--no-tags', '--', url, ref);
  const actual = git(vault.root, 'rev-parse', 'FETCH_HEAD').trim();
  requireThat(!expected || actual === expected, 'REMOTE_CHANGED', 'Remote changed during verification. Retry sync.');
  sameConfig(vault, git(vault.root, 'show', actual + ':' + configFile));
  return actual;
}

export async function sync(vault, { gitDir, remote, storeDir, cloud }) {
  requireThat(Boolean(gitDir) !== Boolean(remote), 'USAGE', 'Select a Git target using --git-dir or --remote');
  clean(vault);
  const target = branch(vault.root);
  const head = git(vault.root, 'rev-parse', 'HEAD').trim();
  const sources = historySources(vault, head);
  if (vault.config.mode === 'team' && target === vault.config.defaultBranch)
    requireThat(!sources.length, 'BRANCH', 'Push team contributions to their own branch');

  async function publish(url, bare) {
    const listing = git(vault.root, 'ls-remote', '--refs', '--', url).trim();
    const tips = new Map(listing ? listing.split('\n').map(line => line.split('\t').reverse()) : []);
    const mainRef = 'refs/heads/' + vault.config.defaultBranch;
    const ref = 'refs/heads/' + target;
    if (!tips.size) requireThat(ref === mainRef, 'BRANCH', 'Bootstrap the empty repository from the default branch first');
    else {
      requireThat(tips.has(mainRef), 'VAULT', 'Destination has no recognized default branch');
      if (bare) for (const tip of new Set(tips.values())) sameConfig(vault, git(bare, 'show', tip + ':' + configFile));
      for (const r of new Set([mainRef, ref])) {
        if (tips.has(r)) fetchTip(vault, url, r, tips.get(r));
      }
      // Reject divergent work before uploading its evidence. Git also rechecks at push time.
      if (tips.has(ref)) {
        try { git(vault.root, 'merge-base', '--is-ancestor', tips.get(ref), head); }
        catch { requireThat(false, 'TOOL', 'The remote branch has diverged. Fetch its changes before retrying.'); }
      }
    }
    const store = await openStore(vault, { storeDir, cloud }, true);
    if (bare && store.root) requireThat(!inside(bare, store.root) && !inside(store.root, bare),
      'PATH', 'Keep Git and the object store separate');
    for (const m of sources) await store.push(m);
    git(vault.root, '-c', 'push.followTags=false', 'push', '--no-follow-tags', '--', url, head + ':' + ref);
    if (bare && !tips.size) git(bare, 'symbolic-ref', 'HEAD', ref);
    const networkGit = /^(?:https?|ssh|git):\/\//i.test(url) || /^[\w.-]+@[\w.-]+:/.test(url);
    return { state: store.type === 'drive' && networkGit ? 'synced' : 'synced-local', backend: store.type,
      vault: vault.config.id, branch: target, commit: head, verifiedObjects: sources.length };
  }
  if (remote) return publish(remoteUrl(vault, remote, true));
  const bare = await external(vault, gitDir);
  requireThat(git(bare, 'rev-parse', '--is-bare-repository').trim() === 'true'
    && await fs.realpath(git(bare, 'rev-parse', '--absolute-git-dir').trim()) === bare, 'GIT', 'Expected a bare repository root');
  return withLock(path.join(bare, 'knowpool-sync.lock'), () => publish(bare, bare));
}

export async function restore(vault, options) {
  const store = await openStore(vault, options);
  for (const m of await manifests(vault)) await store.pull(m);
  return verify(vault);
}

export async function pull(vault, { remote, storeDir, cloud }) {
  clean(vault);
  const head = git(vault.root, 'rev-parse', 'HEAD').trim();
  const target = branch(vault.root);
  const tip = fetchTip(vault, remoteUrl(vault, remote, false), 'refs/heads/' + target);
  if (tip !== head) {
    const base = git(vault.root, 'merge-base', head, tip).trim();
    requireThat(base === head || base === tip, 'DIVERGED', 'Fetch the other change and resolve the branch divergence');
    if (base === tip) return { state: 'ahead', commit: head, remoteCommit: tip };
  }
  historySources(vault, tip);
  const store = await openStore(vault, { storeDir, cloud });
  for (const m of snapshot(vault, tip).sources.values()) await store.pull(m);
  requireThat(branch(vault.root) === target && git(vault.root, 'rev-parse', 'HEAD').trim() === head,
    'STALE', 'Local branch moved during the transfer');
  git(vault.root, 'merge', '--ff-only', tip);
  return { state: 'restored', commit: tip, ...await verify(vault) };
}
