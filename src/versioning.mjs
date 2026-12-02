import * as fs from 'node:fs/promises';
import path from 'node:path';
import { checkBytes, dir, fingerprint, git, inside, objectPath, requireThat,
  statOrNull, storeBytes, withLock, branch } from './io.mjs';
import { configFile, idTypes, parseConfig } from './vault.mjs';
import { manifests, parseManifest, verifiedPath } from './sources.mjs';
import { checkReferences, parseNote, workingNotes } from './notes.mjs';

function role(file) {
  if (file === configFile || file === '.gitignore') return 'config';
  if (file === 'README.md' || file === '.github/CODEOWNERS') return 'policy';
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

export async function verify(vault) {
  for (const folder of ['knowledge', 'sources']) {
    for (const file of await fs.readdir(await dir(vault.root, folder))) {
      requireThat(role(folder + '/' + file), 'FORMAT', 'Unexpected vault file: ' + folder + '/' + file);
    }
  }
  const sources = await manifests(vault);
  const map = new Map(sources.map(m => [m.id, m]));
  for (const m of sources) await verifiedPath(vault, m);
  const notes = await workingNotes(vault);
  for (const n of notes) checkReferences(n, map);
  return { vault: vault.config.id, sources: sources.length, notes: notes.length, verified: true };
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
function historySources(vault, head) {
  const all = new Map();
  const cache = new Map();
  const commits = git(vault.root, 'rev-list', head).trim().split('\n');
  function blob(oid) {
    if (!cache.has(oid)) cache.set(oid, git(vault.root, 'cat-file', 'blob', oid));
    return cache.get(oid);
  }
  for (const rev of commits) {
    let sameVault = false;
    const notes = [];
    const sources = new Map();
    for (const record of git(vault.root, 'ls-tree', '-r', '-z', rev).split('\0').filter(Boolean)) {
      const split = record.indexOf('\t');
      const [mode, , oid] = record.slice(0, split).split(' ');
      const file = record.slice(split + 1);
      const kind = role(file);
      requireThat(mode === '100644' && kind, 'HISTORY', 'Unexpected path or mode in ' + rev + ': ' + file);
      if (file === configFile) {
        const config = parseConfig(blob(oid));
        sameVault = config.id === vault.config.id && config.mode === vault.config.mode;
      } else if (kind === 'source') {
        const m = parseManifest(blob(oid), path.basename(file, '.json'));
        const earlier = all.get(m.id);
        requireThat(!earlier || earlier.size === m.size, 'HISTORY', 'Conflicting size for ' + m.id);
        sources.set(m.id, m);
        all.set(m.id, m);
      } else if (kind === 'note') notes.push(parseNote(blob(oid), path.basename(file, '.md')));
    }
    requireThat(sameVault, 'VAULT', 'History contains a different or unrecognized vault: ' + rev);
    for (const n of notes) checkReferences(n, sources);
  }
  return [...all.values()];
}

async function external(vault, name) {
  const folder = await fs.realpath(name);
  requireThat((await fs.stat(folder)).isDirectory() && !inside(vault.root, folder) && !inside(folder, vault.root),
    'PATH', 'Choose a separate directory outside the vault');
  return folder;
}

async function transfer(from, to, m) {
  const target = await objectPath(to, m.sha256);
  if (await statOrNull(target)) { checkBytes(await fingerprint(target), m); return; }
  await storeBytes(to, await objectPath(from, m.sha256), m);
  checkBytes(await fingerprint(target), m); // read back the published destination
}

export async function sync(vault, gitDir, storeDir) {
  const bare = await external(vault, gitDir);
  const base = await external(vault, storeDir);
  requireThat(!inside(bare, base) && !inside(base, bare), 'PATH', 'Keep Git and the object store separate');
  requireThat(git(bare, 'rev-parse', '--is-bare-repository').trim() === 'true'
    && await fs.realpath(git(bare, 'rev-parse', '--absolute-git-dir').trim()) === bare, 'GIT', 'Expected a bare repository root');
  const pending = changes(vault).filter(item => item.state !== '??' || role(item.file));
  requireThat(pending.length === 0, 'DIRTY', 'Commit pending vault changes: ' + pending.map(item => item.file).join(', '));
  requireThat(git(vault.root, 'rev-parse', '--is-shallow-repository').trim() === 'false', 'HISTORY', 'Use a complete clone');
  const targetBranch = branch(vault.root);
  const head = git(vault.root, 'rev-parse', 'HEAD').trim();
  const sources = historySources(vault, head);
  if (vault.config.mode === 'team' && targetBranch === 'main')
    requireThat(sources.length === 0, 'BRANCH', 'Push team contributions to their own branch');
  return withLock(path.join(bare, 'knowpool-sync.lock'), async () => {
    const tips = git(bare, 'for-each-ref', '--format=%(objectname)').trim().split('\n').filter(Boolean);
    requireThat(tips.length || targetBranch === vault.config.defaultBranch, 'BRANCH',
      'Bootstrap the empty bare repository from the default branch first');
    for (const tip of new Set(tips)) {
      const other = parseConfig(git(bare, 'show', tip + ':' + configFile));
      requireThat(other.id === vault.config.id && other.mode === vault.config.mode, 'VAULT', 'Destination belongs to a different vault');
    }
    const store = await dir(base, vault.config.id);
    for (const m of sources) await transfer(vault.local, store, m);
    git(vault.root, '-c', 'push.followTags=false', 'push', '--no-follow-tags', bare, head + ':refs/heads/' + targetBranch);
    if (!tips.length) git(bare, 'symbolic-ref', 'HEAD', 'refs/heads/' + targetBranch);
    return { state: 'synced-local', vault: vault.config.id, branch: targetBranch, commit: head, verifiedObjects: sources.length };
  });
}

export async function restore(vault, storeDir) {
  const base = await external(vault, storeDir);
  const store = path.join(base, vault.config.id);
  requireThat((await statOrNull(store))?.isDirectory(), 'STORE', 'No object namespace for this vault');
  for (const m of await manifests(vault)) await transfer(store, vault.local, m);
  return verify(vault);
}
