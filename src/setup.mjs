import * as fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { atomicText, dir, git, readFile, requireThat, sha, statOrNull, withLock } from './io.mjs';
import { initVault, openVault } from './vault.mjs';

export async function installSkill(vault) {
  const source = fileURLToPath(new URL('../skills/knowpool/SKILL.md', import.meta.url));
  const contents = await readFile(source);
  const target = path.join(await dir(vault.root, '.agents', 'skills', 'knowpool'), 'SKILL.md');
  const marker = path.join(vault.local, 'installed-skill.sha256');
  const previous = await statOrNull(marker) ? (await readFile(marker)).trim() : null;
  if (await statOrNull(target)) {
    const current = await readFile(target);
    if (current !== contents) {
      requireThat(sha(current) === previous || sha(current) === '50ccea5befd6485fabe4a58e7b0ad354be099ea5292ef9bdd3584542e64d8292', 'EXISTS', 'An edited skill already exists at ' + target);
      await atomicText(target, contents, true);
    }
  } else await atomicText(target, contents);
  await atomicText(marker, sha(contents) + '\n', true);
  return { installed: target };
}

async function cloneEndpoint(url, base) {
  const remote = !path.isAbsolute(url) && /^[^/\\:]+:/.test(url);
  if (remote) return url;
  const local = path.resolve(base, url);
  return await statOrNull(local) ? fs.realpath(local) : local;
}

async function cloneVault(root, url, mode) {
  requireThat(url && !url.startsWith('-') && !url.includes('::') && !/[\r\n]/.test(url), 'REMOTE', 'Use an ordinary Git URL or path');
  if (/^https?:/i.test(url)) {
    const parsed = new URL(url);
    requireThat(!parsed.username && !parsed.password, 'REMOTE', 'Use a credential helper for HTTPS authentication');
  }
  const endpoint = await cloneEndpoint(url, process.cwd());
  await fs.mkdir(path.dirname(root), { recursive: true });
  if (await statOrNull(root)) {
    if ((await fs.readdir(root)).length) {
      const existing = await openVault(root);
      const origin = git(root, 'remote', 'get-url', 'origin').trim();
      requireThat(await cloneEndpoint(origin, root) === endpoint
        && (!mode || existing.config.mode === mode), 'VAULT', 'Existing vault points to a different remote or mode');
      return existing;
    }
  }
  const staging = await fs.mkdtemp(path.join(path.dirname(root), '.knowpool-clone-'));
  try {
    git(path.dirname(root), 'clone', '--', endpoint, staging);
    const clone = await openVault(staging);
    requireThat(!mode || clone.config.mode === mode, 'MODE', 'Cloned vault has a different mode');
    await fs.rename(staging, root);
  } finally { await fs.rm(staging, { recursive: true, force: true }); }
  return openVault(root);
}

export async function setup(root, mode, clone) {
  if (!clone) await initVault(root, mode);
  const vault = clone ? await cloneVault(root, clone, mode) : await openVault(root);
  const { installed } = await withLock(path.join(vault.local, 'write.lock'), () => installSkill(vault));
  return { vault: vault.config.id, mode: vault.config.mode, root: vault.root, skill: installed };
}
