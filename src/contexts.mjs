import * as fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { atomicText, json, readFile, requireThat, statOrNull, withLock } from './io.mjs';
import { openVault, idOf } from './vault.mjs';
import { search } from './notes.mjs';

const base = () => path.resolve(process.env.KNOWPOOL_CONFIG_DIR || path.join(process.env.XDG_CONFIG_HOME || path.join(os.homedir(), '.config'), 'knowpool'));
export async function contexts() {
  const file = path.join(base(), 'vaults.json');
  if (!await statOrNull(file)) return [];
  const list = JSON.parse(await readFile(file));
  requireThat(Array.isArray(list) && list.every(v => typeof v.name === 'string' && typeof v.root === 'string'
    && path.isAbsolute(v.root) && idOf('vault', v.id)), 'FORMAT', 'Invalid local vault registry');
  return list;
}
export async function registered(name) {
  const found = (await contexts()).find(v => v.name === name);
  requireThat(found, 'CONTEXT', 'Unknown registered vault: ' + name);
  const vault = await openVault(found.root);
  requireThat(vault.config.id === found.id, 'VAULT', 'The registered path now points to a different vault');
  return vault;
}
export async function register(vault, name) {
  requireThat(/^[a-z0-9]+(-[a-z0-9]+)*$/.test(name), 'CONTEXT', 'Choose a lowercase vault alias');
  await fs.mkdir(base(), { recursive: true, mode: 0o700 });
  return withLock(path.join(base(), 'write.lock'), async () => {
    const entries = await contexts();
    const found = entries.find(v => v.name === name);
    requireThat(!found || found.id === vault.config.id, 'CONTEXT', 'That alias belongs to a different vault');
    const entry = { name, id: vault.config.id, root: vault.root };
    const next = [...entries.filter(v => v.name !== name), entry].sort((a, b) => a.name.localeCompare(b.name));
    await atomicText(path.join(base(), 'vaults.json'), json(next), true);
    return entry;
  });
}
export async function searchRegistered(query) {
  const results = [];
  for (const { name } of await contexts()) {
    try { results.push({ name, ...await search(await registered(name), query) }); }
    catch (e) { results.push({ name, error: e.code || 'ERROR', message: e.message }); }
  }
  return { results, complete: results.every(result => !result.error) };
}
