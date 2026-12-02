import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { cli, context, env } from './support.mjs';

const pdfTool = process.env.KNOWPOOL_PDFTOTEXT || 'pdftotext';
const hasPdfTool = spawnSync(pdfTool, ['-v']).status === 0;
test('PDF anchors use physical pages and export preserves the original', { skip: !hasPdfTool }, t => {
  const c = context(t);
  const fixture = fileURLToPath(new URL('./fixtures/two-pages.pdf', import.meta.url));
  const pdf = c.ok('source', 'add', fixture);
  assert.equal(pdf.kind, 'pdf');
  const evidence = c.ok('source', 'read', pdf.id, '--at', 'page:2');
  assert.match(evidence.text, /32 sample recordings/);
  assert.doesNotMatch(evidence.text, /background/);
  assert(c.fail('source', 'read', pdf.id, '--at', 'page:8'));
  const draft = c.ok('draft', 'create', '--title', 'PDF evidence', '--body-file', c.file('proposed.md', '32 recordings'),
    '--source', pdf.id, '--at', 'page:2');
  c.ok('approve', draft.draft, '--digest', c.ok('draft', 'show', draft.draft).digest);
  c.ok('commit', '--message', 'record PDF evidence');
  c.ok(...c.sync);
  const clone = path.join(c.root, 'pdf-clone');
  c.git('clone', c.bare, clone);
  c.at(clone, 'restore', '--store', c.store);
  const ref = c.at(clone, 'search', 'recordings').matches[0].sources[0];
  assert.equal(c.at(clone, 'source', 'read', ref.id, '--at', ref.at).text, evidence.text);
  const out = path.join(c.root, 'human-readable.pdf');
  c.at(clone, 'source', 'get', pdf.id, '--out', out);
  assert.deepEqual(readFileSync(fixture), readFileSync(out));
});

test('online SQLite backup includes committed rows while the WAL is still open', t => {
  const c = context(t);
  const script = `
import json, pathlib, sqlite3, subprocess, sys
node, cli, vault, root = sys.argv[1:]
db = pathlib.Path(root, "live.db")
conn = sqlite3.connect(db)
conn.execute("pragma journal_mode=wal")
conn.execute("pragma wal_autocheckpoint=0")
conn.execute("create table facts(value)")
conn.execute("insert into facts values ('still-in-wal')")
conn.commit()
assert pathlib.Path(str(db) + "-wal").stat().st_size > 0
args = [node, cli, "--vault", vault]
s = json.loads(subprocess.check_output(args + ["source", "add", str(db)]))
assert s["kind"] == "sqlite"
out = pathlib.Path(root, "snapshot.sqlite")
subprocess.check_call(args + ["source", "get", s["id"], "--out", str(out)], stdout=subprocess.DEVNULL)
with sqlite3.connect(out.as_uri() + "?mode=ro", uri=True) as restored:
    assert restored.execute("select value from facts").fetchone() == ("still-in-wal",)
conn.close()
`;
  const python = process.env.KNOWPOOL_PYTHON || 'python3';
  const p = spawnSync(python, ['-c', script, process.execPath, cli, c.vault, c.root], { encoding: 'utf8', env });
  assert.equal(p.status, 0, p.stderr);
});
