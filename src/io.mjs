import { createHash, randomUUID } from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawnSync } from 'node:child_process';

export function requireThat(ok, code, message) {
  if (!ok) throw Object.assign(new Error(message), { code });
}

export const sha = (value) => createHash('sha256').update(value).digest('hex');
export const json = (value) => JSON.stringify(value, null, 2) + '\n';
export const isHash = (value) => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);

export async function statOrNull(file) {
  try { return await fs.lstat(file); }
  catch (e) { if (e.code === 'ENOENT') return null; throw e; }
}

// Paths below a vault or store are managed by KnowPool. Check every component.
export async function dir(root, ...parts) {
  let here = root;
  for (const part of parts) {
    here = path.join(here, part);
    await fs.mkdir(here, { mode: 0o700 }).catch(e => { if (e.code !== 'EEXIST') throw e; });
    requireThat((await fs.lstat(here)).isDirectory(), 'PATH', 'Expected a directory: ' + here);
  }
  return here;
}

export async function readFile(file) {
  requireThat((await statOrNull(file))?.isFile(), 'FILE', 'Expected a regular file: ' + file);
  return fs.readFile(file, 'utf8');
}

export async function atomicText(file, contents, replace = false) {
  const temp = path.join(path.dirname(file), '.tmp-' + randomUUID());
  await fs.writeFile(temp, contents, { flag: 'wx', mode: 0o600 });
  try {
    if (replace) await fs.rename(temp, file);
    else await fs.link(temp, file);
  } finally { await fs.rm(temp, { force: true }); }
}

export async function withLock(file, action) {
  let handle;
  try { handle = await fs.open(file, 'wx', 0o600); }
  catch (e) {
    if (e.code === 'EEXIST') throw Object.assign(new Error('Writer lock exists: ' + file), { code: 'BUSY' });
    throw e;
  }
  try {
    await handle.writeFile(json({ pid: process.pid, at: new Date().toISOString() }));
    return await action();
  } finally { await handle.close(); await fs.unlink(file); }
}

export function run(command, args, cwd, options = {}) {
  const proc = spawnSync(command, args, {
    cwd, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024,
    env: { ...process.env, GIT_TERMINAL_PROMPT: '0' }, ...options
  });
  if (proc.error) throw proc.error;
  if (proc.status !== 0) {
    const message = proc.stderr?.length ? proc.stderr : proc.stdout;
    requireThat(false, 'TOOL', message?.length ? message.toString().trim() : command + ' failed');
  }
  return proc.stdout;
}
export const git = (cwd, ...args) => run('git', args, cwd);
export const branch = (root) => git(root, 'symbolic-ref', '--short', 'HEAD').trim();

function hashCounter() {
  const hash = createHash('sha256');
  let size = 0;
  const stream = new Transform({
    transform(chunk, _, done) {
      size += chunk.length;
      hash.update(chunk);
      done(null, chunk);
    }
  });
  return { stream, result: () => ({ sha256: hash.digest('hex'), size }) };
}

export async function fingerprint(file) {
  requireThat((await statOrNull(file))?.isFile(), 'OBJECT', 'Object is missing or is not a regular file: ' + file);
  const hash = createHash('sha256');
  let size = 0;
  for await (const chunk of createReadStream(file)) { hash.update(chunk); size += chunk.length; }
  return { sha256: hash.digest('hex'), size };
}

export function checkBytes(actual, expected) {
  requireThat(actual.sha256 === expected.sha256 && actual.size === expected.size,
    'INTEGRITY', 'Bytes do not match source ' + expected.id);
}

export async function objectPath(store, hash) {
  requireThat(isHash(hash), 'FORMAT', 'Invalid SHA-256');
  return path.join(await dir(store, 'objects', 'sha256', hash.slice(0, 2)), hash);
}

// Stage and hash the same byte stream; publish a complete file with no overwrite.
export async function copyBytes(input, stagingDir, destinationFor, expected) {
  requireThat((await statOrNull(input))?.isFile(), 'FILE', 'Expected a regular input file: ' + input);
  const temporary = path.join(stagingDir, '.tmp-' + randomUUID());
  const counter = hashCounter();
  try {
    await pipeline(createReadStream(input), counter.stream, createWriteStream(temporary, { flags: 'wx', mode: 0o600 }));
    const result = counter.result();
    if (expected) checkBytes(result, expected);
    const destination = await destinationFor(result.sha256);
    try { await fs.link(temporary, destination); }
    catch (e) {
      if (e.code !== 'EEXIST') throw e;
      checkBytes(await fingerprint(destination), { ...result, id: result.sha256 });
    }
    return result;
  } finally { await fs.rm(temporary, { force: true }); }
}

export async function storeBytes(store, input, expected) {
  return copyBytes(input, await dir(store, 'tmp'), (hash) => objectPath(store, hash), expected);
}

export function inside(root, other) {
  const relative = path.relative(root, other);
  return relative === '' || (!path.isAbsolute(relative) && relative !== '..' && !relative.startsWith('..' + path.sep));
}
