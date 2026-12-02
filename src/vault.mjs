import * as fs from 'node:fs/promises';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { atomicText, branch, dir, git, json, readFile, requireThat, statOrNull } from './io.mjs';

export const configFile = 'knowpool.json';
export const vaultIgnore = '/.knowpool/\n/.agents/skills/knowpool/\n.DS_Store\n';
const uuid = '[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
export const idTypes = {
  vault: new RegExp('^vault_' + uuid + '$'),
  note: new RegExp('^note_' + uuid + '$'),
  draft: new RegExp('^draft_' + uuid + '$'),
  source: /^src_[0-9a-f]{64}$/
};
export function idOf(type, value) {
  requireThat(typeof value === 'string' && idTypes[type].test(value), 'ID', 'Invalid ' + type + ' ID');
  return value;
}

export function parseConfig(text) {
  const value = JSON.parse(text);
  requireThat(value.format === 1 && ['personal', 'team'].includes(value.mode)
    && value.defaultBranch === 'main', 'FORMAT', 'Unsupported vault format, mode or default branch');
  idOf('vault', value.id);
  return value;
}

export async function openVault(name) {
  const root = await fs.realpath(name);
  const config = parseConfig(await readFile(path.join(root, configFile)));
  requireThat(await fs.realpath(git(root, 'rev-parse', '--show-toplevel').trim()) === root,
    'VAULT', 'Use the root of an independent knowledge repository');
  const local = await dir(root, '.knowpool');
  return { root, config, local };
}

export async function initVault(name, mode) {
  requireThat(mode === undefined || ['personal', 'team'].includes(mode), 'MODE', 'Choose personal or team');
  const absolute = path.resolve(name);
  await fs.mkdir(path.dirname(absolute), { recursive: true });
  const existing = await statOrNull(absolute);
  const root = existing ? await fs.realpath(absolute) : path.join(await fs.realpath(path.dirname(absolute)), path.basename(absolute));
  async function reopen() {
    const vault = await openVault(root);
    requireThat(mode === undefined || vault.config.mode === mode, 'MODE', 'Existing vault has a different mode');
    return { ...vault.config, root, existing: true };
  }
  if (existing && await statOrNull(path.join(root, configFile))) return reopen();
  requireThat(!existing || (await fs.readdir(root)).length === 0, 'VAULT', 'Initialize an empty directory');
  let parentRepo;
  try { parentRepo = git(path.dirname(root), 'rev-parse', '--show-toplevel').trim(); } catch { /* new repository */ }
  requireThat(!parentRepo, 'VAULT', 'Create the knowledge repository outside other Git worktrees');
  const config = { format: 1, id: 'vault_' + randomUUID(), mode: mode ?? 'personal', defaultBranch: 'main' };
  const staging = await fs.mkdtemp(path.join(path.dirname(root), '.knowpool-init-'));
  try {
    git(staging, 'init', '-b', 'main');
    await atomicText(path.join(staging, '.gitignore'), vaultIgnore);
    await atomicText(path.join(staging, configFile), json(config));
    if (existing) await fs.chmod(staging, (await fs.stat(root)).mode & 0o777);
    try { await fs.rename(staging, root); }
    catch (e) {
      if (['EEXIST', 'ENOTEMPTY'].includes(e.code) && await statOrNull(path.join(root, configFile))) return reopen();
      throw e;
    }
  } finally { await fs.rm(staging, { recursive: true, force: true }); }
  return { ...config, root, existing: false };
}

export function localMainCommit(vault) {
  const name = 'refs/heads/' + vault.config.defaultBranch;
  const refs = git(vault.root, 'for-each-ref', '--format=%(refname) %(objectname)', name);
  return refs.split('\n').find(line => line.startsWith(name + ' '))?.slice(name.length + 1);
}

export function allowContribution(vault) {
  if (vault.config.mode === 'team') requireThat(branch(vault.root) !== vault.config.defaultBranch,
    'BRANCH', 'Create a contribution branch before changing team knowledge');
}
