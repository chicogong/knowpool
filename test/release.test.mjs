import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, mkdirSync, existsSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { context, propose, cli, env } from './support.mjs';

test('portable export links notes to originals, disambiguates filenames and preserves existing files', t => {
  const c = context(t);
  const sources = [];
  for (const prefix of ['first', 'second']) {
    mkdirSync(path.join(c.root, prefix));
    const file = c.file(prefix + '/参考(一).md', prefix + '\nevidence\n');
    sources.push(c.ok('source', 'add', file));
  }
  const draft = propose(c, sources[0]);
  c.ok('approve', draft.draft, '--digest', draft.digest);
  const out = path.join(c.root, 'readable');
  const result = c.ok('export', '--out', out);
  assert.equal(result.sources, 2);
  assert.equal(result.notes, 1);
  const files = readdirSync(path.join(out, 'originals'));
  assert.equal(files.length, 2);
  assert.deepEqual(files.map(p => readFileSync(path.join(out, 'originals', p), 'utf8')).sort(), ['first\nevidence\n','second\nevidence\n']);
  const note = readFileSync(path.join(out, 'notes', readdirSync(path.join(out, 'notes'))[0]), 'utf8');
  const link = /\[原件\]\(([^)]+)\)/.exec(note)[1];
  assert.equal(readFileSync(path.resolve(out, 'notes', decodeURIComponent(link)), 'utf8'), 'first\nevidence\n');
  assert.match(readFileSync(result.index, 'utf8'), /line:2/);
  const catalog = readFileSync(path.join(out, 'catalog.csv'), 'utf8');
  for (const m of sources) assert(catalog.includes(m.sha256));
  writeFileSync(path.join(out, 'mine.txt'), 'keep');
  assert.equal(c.fail('export', '--out', out), 'EXPORT_EXISTS');
  assert.equal(readFileSync(path.join(out, 'mine.txt'), 'utf8'), 'keep');
  const m = sources[0];
  rmSync(path.join(c.vault, '.knowpool', 'objects', 'sha256', m.sha256.slice(0,2), m.sha256));
  const incomplete = path.join(c.root, 'incomplete');
  const failed = c.invoke(c.vault, 'export', '--out', incomplete);
  assert.equal(failed.status, 1);
  assert(failed.stderr.includes(m.id));
  assert(!existsSync(incomplete));
});

test('team export uses only local main, including its original-file manifest set', t => {
  const c = context(t, 'team');
  c.ok('commit', '--message', 'bootstrap');
  c.git('-C', c.vault, 'switch', '-c', 'knowledge/test');
  const src = c.ok('source', 'add', c.file('private.txt', 'report\nsecond paragraph'));
  const draft = propose(c, src);
  c.ok('approve', draft.draft, '--digest', draft.digest);
  c.ok('commit', '--message', 'unmerged knowledge');
  const e = c.ok('export', '--out', path.join(c.root, 'export'));
  assert.deepEqual([e.sources, e.notes], [0,0]);
});

test('rclone readback precedes push and pull restores objects before advancing HEAD',
  {skip: spawnSync('rclone', ['version']).status !== 0}, t => {
    const tmp = mkdtempSync(path.join(os.tmpdir(), 'knowpool-backend-'));
    t.after(() => rmSync(tmp, {recursive:true,force:true}));
    const config = path.join(tmp,'rclone.conf');
    writeFileSync(config, '[fixture]\ntype = local\n');
    const c = context(t, 'personal', { RCLONE_CONFIG: config });
    c.git('-C', c.vault, 'remote', 'add', 'origin', c.bare);
    const target = ['--remote','origin','--cloud','fixture:' + c.store];
    c.ok('commit','--message','empty vault');
    c.ok('sync',...target);
    const reader = path.join(c.root,'fresh');
    assert.equal(c.at(reader,'setup','--clone',c.bare).vault,c.id);
    assert.equal(c.at(reader,'setup','--clone',c.bare).vault,c.id);
    const before = c.git('-C',reader,'rev-parse','HEAD');
    const file = c.file('report.txt','evidence\nline two\n');
    const src = c.ok('source','add',file);
    const draft = propose(c,src);
    c.ok('approve',draft.draft,'--digest',draft.digest);
    c.ok('commit','--message','publish report');
    const sent = c.ok('sync',...target);
    assert.equal(sent.state,'synced-local');
    const remoteObject = path.join(c.store,c.id,'objects','sha256',src.sha256.slice(0,2),src.sha256);
    writeFileSync(remoteObject,'broken\n');
    assert.equal(JSON.parse(c.invoke(reader,'pull',...target).stderr).error,'INTEGRITY');
    assert.equal(c.git('-C',reader,'rev-parse','HEAD'),before);
    writeFileSync(remoteObject,readFileSync(file));
    assert.equal(c.at(reader,'pull',...target).commit,sent.commit);
    assert.equal(c.at(reader,'source','read',src.id,'--at','line:2').text,'line two');
    assert.equal(c.at(reader,'verify','--metadata-only').checks,'metadata');
    assert.equal(c.at(reader,'pull',...target).commit,sent.commit);
  });

test('metadata-only verification runs on a fresh Git clone and rejects unexpected tracked data', t => {
  const c = context(t);
  c.ok('source','add',c.file('report.txt','source'));
  c.ok('commit','--message','source');
  c.ok(...c.sync);
  const b = path.join(c.root,'clone');
  c.git('clone',c.bare,b);
  assert.equal(c.at(b,'verify','--metadata-only').sources,1);
  assert.equal(c.invoke(b,'verify').status,1);
  writeFileSync(path.join(b,'raw.dat'),'unintended');
  c.git('-C',b,'add','raw.dat');
  assert.equal(JSON.parse(c.invoke(b,'verify','--metadata-only').stderr).error,'HISTORY');
});

test('multiple registered vaults are identified by ID and cross-vault search reports unavailable entries', t => {
  const config = mkdtempSync(path.join(os.tmpdir(),'knowpool-registry-'));
  t.after(() => rmSync(config,{recursive:true,force:true}));
  const overrides = {KNOWPOOL_CONFIG_DIR:config};
  const a = context(t,'personal',overrides);
  const b = context(t,'personal',overrides);
  a.ok('vault','register','personal');
  b.ok('vault','register','project');
  assert.equal(b.fail('vault','register','personal'),'CONTEXT');
  const src = a.ok('source','add',a.file('meeting.md','one\ntwo'));
  const d = propose(a,src,'persisted knowledge');
  a.ok('approve',d.draft,'--digest',d.digest);
  const call = (...args) => {
    const p=spawnSync(process.execPath,[cli,...args],{env:{...env,...overrides},encoding:'utf8'});
    assert.equal(p.status,0,p.stderr);
    return JSON.parse(p.stdout);
  };
  assert.equal(call('search','persisted','--context','personal').matches.length,1);
  const found=call('search','persisted','--all');
  assert.equal(found.complete,true);
  assert.deepEqual(found.results.map(x=>x.matches.length),[1,0]);
  rmSync(path.join(b.vault,'knowpool.json'));
  assert.equal(call('search','persisted','--all').complete,false);
});
