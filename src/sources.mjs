import * as fs from 'node:fs/promises';
import path from 'node:path';
import { createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import { fileURLToPath } from 'node:url';
import { allowContribution, idOf, idTypes, localMainCommit } from './vault.mjs';
import { atomicText, checkBytes, copyBytes, dir, fingerprint, git, inside, json, objectPath, readFile,
  requireThat, run, statOrNull, storeBytes } from './io.mjs';

const adapter = fileURLToPath(new URL('./extract.py', import.meta.url));
const kinds = ['text', 'html', 'pdf', 'sqlite', 'binary'];
const locatorKinds = { text: 'line', html: 'para', pdf: 'page' };

function validUrl(raw) {
  if (raw === null) return null;
  const url = new URL(raw);
  requireThat(['http:', 'https:'].includes(url.protocol) && !url.username && !url.password,
    'URL', 'Use an HTTP(S) origin URL without embedded credentials');
  return url.href;
}

export function parseManifest(text, id) {
  idOf('source', id);
  const m = JSON.parse(text);
  requireThat(m.format === 1 && m.id === id && 'src_' + m.sha256 === id
    && Number.isSafeInteger(m.size) && m.size >= 0 && kinds.includes(m.kind)
    && typeof m.filename === 'string' && m.filename.length > 0 && !/[\/\\\x00-\x1f]/.test(m.filename)
    && !['.', '..'].includes(m.filename) && typeof m.created === 'string', 'FORMAT', 'Invalid source manifest: ' + id);
  validUrl(m.url);
  return m;
}

export async function manifest(vault, id) {
  idOf('source', id);
  return parseManifest(await readFile(path.join(await dir(vault.root, 'sources'), id + '.json')), id);
}

export async function readableManifest(vault, id) {
  idOf('source', id);
  if (vault.config.mode === 'team') {
    const ref = localMainCommit(vault);
    const file = 'sources/' + id + '.json';
    if (ref && git(vault.root, 'ls-tree', '-z', '--name-only', ref, '--', file))
      return parseManifest(git(vault.root, 'show', ref + ':' + file), id);
  }
  return manifest(vault, id);
}

export async function manifests(vault) {
  const files = await fs.readdir(await dir(vault.root, 'sources'));
  return Promise.all(files.filter(f => f.endsWith('.json') && idTypes.source.test(f.slice(0, -5)))
    .sort().map(f => manifest(vault, f.slice(0, -5))));
}

export async function verifiedPath(vault, source) {
  const file = await objectPath(vault.local, source.sha256);
  checkBytes(await fingerprint(file), source);
  return file;
}

async function detectKind(file) {
  requireThat(!/-(wal|shm|journal)$/i.test(file), 'SQLITE', 'Import the SQLite database itself for an online backup');
  const handle = await fs.open(file, 'r');
  const header = Buffer.alloc(16);
  try { await handle.read(header, 0, header.length, 0); } finally { await handle.close(); }
  if (header.toString('latin1') === 'SQLite format 3\u0000' || /\.(sqlite3?|db)$/i.test(file)) return 'sqlite';
  if (header.subarray(0, 5).toString() === '%PDF-') return 'pdf';
  const ext = path.extname(file).toLowerCase();
  if (['.txt', '.md', '.csv', '.tsv'].includes(ext)) return 'text';
  if (['.html', '.htm'].includes(ext)) return 'html';
  return 'binary';
}

function python(command, args) {
  return run(process.env.KNOWPOOL_PYTHON || 'python3', ['-I', adapter, command, ...args]);
}

export async function addSource(vault, fileName, url = null) {
  allowContribution(vault);
  const input = path.resolve(fileName);
  requireThat((await statOrNull(input))?.isFile(), 'FILE', 'Import a regular file');
  const origin = validUrl(url);
  const kind = await detectKind(input);
  let data;
  if (kind === 'sqlite') {
    const folder = await fs.mkdtemp(path.join(await dir(vault.local, 'tmp'), 'backup-'));
    const snap = path.join(folder, 'snapshot.sqlite');
    try { python('backup', [input, snap]); data = await storeBytes(vault.local, snap); }
    finally { await fs.rm(folder, { recursive: true, force: true }); }
  } else data = await storeBytes(vault.local, input);
  const id = 'src_' + data.sha256;
  const out = path.join(await dir(vault.root, 'sources'), id + '.json');
  if (await statOrNull(out)) return { ...await manifest(vault, id), duplicate: true };
  const m = { format: 1, id, ...data, filename: path.basename(input), kind, url: origin, created: new Date().toISOString() };
  parseManifest(json(m), id);
  await atomicText(out, json(m));
  return { ...m, duplicate: false };
}

export function validateLocator(source, at) {
  const match = /^(line|para|page):([1-9]\d*)$/.exec(at);
  requireThat(match && Number.isSafeInteger(Number(match[2])) && match[1] === locatorKinds[source.kind],
    'LOCATOR', 'Expected a supported locator for ' + source.kind + ': ' + (locatorKinds[source.kind] || 'archive only'));
  return Number(match[2]);
}

export async function readAt(vault, id, at, lookup = manifest) {
  const m = await lookup(vault, id);
  const number = validateLocator(m, at);
  const file = await verifiedPath(vault, m);
  let text;
  if (m.kind === 'text') {
    const stream = createReadStream(file, { encoding: 'utf8' });
    const lines = createInterface({ input: stream, crlfDelay: Infinity });
    let index = 0;
    try { for await (const line of lines) { if (++index === number) { text = line; break; } } }
    finally { lines.close(); stream.destroy(); }
  } else if (m.kind === 'html') {
    text = python('paragraph', [file, String(number)]);
  } else {
    text = run(process.env.KNOWPOOL_PDFTOTEXT || 'pdftotext',
      ['-f', String(number), '-l', String(number), '-enc', 'UTF-8', '-layout', file, '-']);
  }
  requireThat(text?.trim(), 'LOCATOR', 'No extractable text at ' + at);
  return { source: id, filename: m.filename, at, text: text.trim() };
}

export async function getSource(vault, id, name) {
  const m = await readableManifest(vault, id);
  const out = path.resolve(name);
  const folder = await fs.realpath(path.dirname(out));
  const target = path.join(folder, path.basename(out));
  requireThat(!inside(vault.root, target), 'PATH', 'Export the original outside the vault');
  await copyBytes(await objectPath(vault.local, m.sha256), folder, () => target, m);
  return { source: id, path: target, sha256: m.sha256, bytes: m.size };
}
