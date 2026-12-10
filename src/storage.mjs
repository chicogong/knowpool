import * as fs from 'node:fs/promises';
import path from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { checkBytes, dir, fingerprint, inside, objectPath, requireThat, run, statOrNull, storeBytes } from './io.mjs';

export async function external(vault, name) {
  const folder = await fs.realpath(name);
  requireThat((await fs.stat(folder)).isDirectory() && !inside(vault.root, folder) && !inside(folder, vault.root),
    'PATH', 'Choose a separate directory outside the vault');
  return folder;
}

async function transfer(from, to, m) {
  const target = await objectPath(to, m.sha256);
  if (await statOrNull(target)) { checkBytes(await fingerprint(target), m); return; }
  await storeBytes(to, await objectPath(from, m.sha256), m);
  checkBytes(await fingerprint(target), m);
}

const TRANSIENT_RCLONE_RE = /requests per minute|rateLimitExceeded|userRateLimitExceeded|429 Too Many Requests|500 Internal Server Error|502 Bad Gateway|503 Service Unavailable|504 Gateway Timeout|connection reset|i\/o timeout|unexpected EOF/i;

async function rclone(...args) {
  for (let attempt = 0; ; attempt++) {
    try {
      return run('rclone', [...args, '--retries', '2', '--low-level-retries', '3', '--contimeout', '15s',
        '--timeout', '2m', '--tpslimit', '2', '--tpslimit-burst', '1']);
    } catch (error) {
      if (attempt >= 2 || !TRANSIENT_RCLONE_RE.test(error.message)) throw error;
      const base = attempt === 0 ? 15000 : 45000;
      const jitter = Math.floor(Math.random() * 5000);
      await delay(base + jitter);
    }
  }
}

async function backend(name) {
  try {
    const list = (await rclone('listremotes', '--long')).split('\n').map(line => line.trim().split(/\s+/));
    return list.find(([remote]) => remote === name)?.[1];
  } catch (error) {
    if (!/unknown flag|flag provided but not defined/i.test(error.message)) throw error;
    const features = JSON.parse(await rclone('backend', 'features', name));
    if (features.Features?.IsLocal) return 'local';
    return /^Google drive root/i.test(features.String) ? 'drive' : 'other';
  }
}

export async function openStore(vault, { storeDir, cloud }, create = false) {
  requireThat(Boolean(storeDir) !== Boolean(cloud), 'USAGE', 'Select one store using --store or --cloud');
  if (storeDir) {
    const root = await external(vault, storeDir);
    const store = create ? await dir(root, vault.config.id) : path.join(root, vault.config.id);
    requireThat((await statOrNull(store))?.isDirectory(), 'STORE', 'No object namespace for this vault');
    return { type: 'directory', root, push: m => transfer(vault.local, store, m), pull: m => transfer(store, vault.local, m) };
  }
  const match = /^([A-Za-z0-9][\w.-]*):(.+)$/.exec(cloud);
  requireThat(match && !/[\x00-\x1f\\]/.test(cloud) && !match[2].split('/').includes('..'),
    'STORE', 'Supply a named rclone remote and its folder');
  const name = match[1] + ':';
  const type = await backend(name);
  requireThat(type === 'drive' || type === 'local', 'STORE', 'This release supports named Google Drive and local rclone backends');
  const prefix = cloud.replace(/\/+$/, '') + '/' + vault.config.id;
  const root = type === 'local' ? await external(vault, match[2]) : null;
  const remoteFile = m => prefix + '/objects/sha256/' + m.sha256.slice(0, 2) + '/' + m.sha256;
  async function receive(m, install) {
    const folder = await fs.mkdtemp(path.join(await dir(vault.local, 'tmp'), 'readback-'));
    const file = path.join(folder, 'object');
    try {
      await rclone('copyto', '--no-traverse', remoteFile(m), file);
      if (install) await storeBytes(vault.local, file, m);
      else checkBytes(await fingerprint(file), m);
    } catch (e) { throw Object.assign(new Error(m.id + ': ' + e.message), { code: e.code }); }
    finally { await fs.rm(folder, { recursive: true, force: true }); }
  }
  return {
    type, root,
    async push(m) {
      const file = await objectPath(vault.local, m.sha256);
      if (await statOrNull(file)) {
        checkBytes(await fingerprint(file), m);
        await rclone('copyto', '--no-traverse', file, remoteFile(m), '--ignore-existing');
      }
      await receive(m, false);
    },
    async pull(m) {
      const target = await objectPath(vault.local, m.sha256);
      if (await statOrNull(target)) checkBytes(await fingerprint(target), m);
      else await receive(m, true);
    }
  };
}
