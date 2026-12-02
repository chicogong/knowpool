import * as fs from 'node:fs/promises';
import { branch, git, requireThat, run } from './io.mjs';
import { allowContribution } from './vault.mjs';

export async function knowledgePr(vault, remote, options) {
  requireThat(vault.config.mode === 'team', 'MODE', 'Use a team vault for knowledge PRs');
  allowContribution(vault);
  requireThat(/^[a-zA-Z0-9][\w.-]*$/.test(remote), 'REMOTE', 'Choose a named Git remote');
  const url = git(vault.root, 'remote', 'get-url', '--push', remote).trim();
  const match = /^(?:https:\/\/github\.com\/|git@github\.com:|ssh:\/\/git@github\.com\/)([\w.-]+)\/([\w.-]+?)\/?$/.exec(url.replace(/\.git$/, ''));
  requireThat(match, 'REMOTE', 'Select a GitHub.com repository');
  const repo = match[1] + '/' + match[2];
  const head = branch(vault.root);
  const gh = (...args) => run('gh', ['pr', ...args, '--repo', repo], vault.root);
  const open = () => JSON.parse(gh('list', '--state', 'open', '--head', head, '--base', vault.config.defaultBranch, '--json', 'url,headRefOid,number'));
  if (!options) return { branch: head, pullRequests: open() };
  const commit = git(vault.root, 'rev-parse', 'HEAD').trim();
  const published = git(vault.root, 'ls-remote', '--heads', '--', url, 'refs/heads/' + head).trim().split('\t')[0];
  requireThat(published === commit, 'UNPUBLISHED', 'Sync the reviewed branch before opening its PR');
  const existing = open();
  if (existing.length) return { ...existing[0], existing: true };
  const file = await fs.realpath(options.bodyFile);
  requireThat((await fs.stat(file)).isFile(), 'FILE', 'Supply a PR description file');
  try {
    return { url: gh('create', '--base', vault.config.defaultBranch, '--head', head,
      '--title', options.title, '--body-file', file).trim(), commit, existing: false };
  } catch (error) {
    const raced = open();
    if (raced.length) return { ...raced[0], existing: true };
    throw error;
  }
}
