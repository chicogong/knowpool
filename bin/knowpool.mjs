#!/usr/bin/env node
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';
import { spawnSync } from 'node:child_process';
import { atomicText, branch, dir, git, json, readFile, requireThat, statOrNull, withLock } from '../src/io.mjs';
import { idOf, initVault, openVault } from '../src/vault.mjs';
import { addSource, getSource, readAt } from '../src/sources.mjs';
import { approve, createDraft, preview, readableNotes, search } from '../src/notes.mjs';
import { changes, commit, restore, sync, verify } from '../src/versioning.mjs';

const pkg = JSON.parse(await readFile(fileURLToPath(new URL('../package.json', import.meta.url))));
const help = `KnowPool ${pkg.version}    使用 --vault DIR 选择一个知识仓。默认使用当前目录。
结果以 JSON 写入 stdout。错误写入 stderr，退出码为 1。

  init [--mode personal|team]                     建立独立 Git 知识仓
  doctor                                          检查本机依赖
  source add FILE [--url URL]                     归档原件，记录来源
  source read SOURCE --at LOCATOR                 查看原文，如 line:2 / para:2 / page:2
  source get SOURCE --out FILE                    校验并导出原件
  draft create --title TITLE --body-file FILE --source SOURCE --at LOCATOR
               [--update NOTE] [--type note|research|decision] [--tag TAG]
  draft show DRAFT                                查看旧文、拟议全文、证据及摘要值
  approve DRAFT --digest SHA256                   将已审核的具体版本写入当前分支
  search QUERY                                    检索标题、标签和正文
  show NOTE                                       读取完整知识条目
  verify | status | history                       检查完整性、工作区或提交记录
  commit --message MESSAGE                        仅提交知识协议允许的路径
  sync --git-dir BARE --store DIR                 校验独立目录内的原件后推送至本地裸仓
  restore --store DIR                             为当前检出版本恢复并验证原件
  skill install                                   在知识仓中安装项目级 Skill

每条命令可带 --json。一个草稿可重复传 --source 和 --at，按顺序配对。`;

const options = {
  vault: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  version: { type: 'boolean' }
};
for (const key of ['mode', 'url', 'out', 'title', 'body-file', 'update', 'type', 'digest', 'message', 'git-dir', 'store'])
  options[key] = { type: 'string' };
for (const key of ['source', 'at', 'tag']) options[key] = { type: 'string', multiple: true };
const specs = {
  init: [0, 'mode'], doctor: [0], 'source add': [1, 'url'], 'source get': [1, 'out'],
  'source read': [1, 'at'], 'draft create': [0, 'title', 'body-file', 'source', 'at', 'update', 'type', 'tag'],
  'draft show': [1], approve: [1, 'digest'], search: [1], show: [1], verify: [0], status: [0],
  history: [0], commit: [0, 'message'], sync: [0, 'git-dir', 'store'], restore: [0, 'store'], 'skill install': [0]
};
const mutations = new Set(['source add', 'draft create', 'approve', 'commit', 'sync', 'restore', 'skill install']);

function doctor() {
  const version = (cmd, args) => {
    const p = spawnSync(cmd, args, { encoding: 'utf8' });
    return p.status === 0 ? (p.stdout || p.stderr).split('\n')[0].trim() : null;
  };
  return { node: process.version, git: version('git', ['--version']),
    python: version(process.env.KNOWPOOL_PYTHON || 'python3', ['--version']),
    pdftotext: version(process.env.KNOWPOOL_PDFTOTEXT || 'pdftotext', ['-v']) };
}

async function installSkill(vault) {
  const from = fileURLToPath(new URL('../skills/knowpool/SKILL.md', import.meta.url));
  const text = await readFile(from);
  const out = path.join(await dir(vault.root, '.agents', 'skills', 'knowpool'), 'SKILL.md');
  if (await statOrNull(out))
    requireThat(await readFile(out) === text, 'EXISTS', 'An edited skill already exists at ' + out);
  else await atomicText(out, text);
  return { installed: out };
}

async function main() {
  const { positionals, values: opt } = parseArgs({ options, allowPositionals: true });
  if (opt.version) return process.stdout.write(pkg.version + '\n');
  if (opt.help || !positionals.length) return process.stdout.write(help + '\n');
  let command = positionals.shift();
  if (['source', 'draft', 'skill'].includes(command)) command += ' ' + (positionals.shift() || '');
  requireThat(Object.hasOwn(specs, command), 'USAGE', 'Unknown command. Run knowpool --help');
  const [count, ...allowed] = specs[command];
  requireThat(positionals.length === count, 'USAGE', 'Unexpected or missing positional argument for ' + command);
  for (const key of Object.keys(opt)) requireThat(['vault', 'json', ...allowed].includes(key), 'USAGE', 'Unexpected option --' + key);
  function need(key) {
    requireThat(opt[key]?.length, 'USAGE', 'Supply --' + key + ' for ' + command);
    return opt[key];
  }
  const root = path.resolve(opt.vault ?? '.');
  const [arg] = positionals;
  if (command === 'doctor') return doctor();
  if (command === 'init') return initVault(root, opt.mode);
  const vault = await openVault(root);
  async function action() {
    switch (command) {
      case 'source add': return addSource(vault, arg, opt.url);
      case 'source get': return getSource(vault, arg, need('out'));
      case 'source read':
        requireThat(need('at').length === 1, 'USAGE', 'Select one evidence locator');
        return readAt(vault, arg, opt.at[0]);
      case 'draft create':
        return createDraft(vault, { title: need('title'), bodyFile: need('body-file'), sources: need('source'),
          locators: need('at'), update: opt.update, type: opt.type, tags: opt.tag });
      case 'draft show': return preview(vault, arg);
      case 'approve': return approve(vault, arg, need('digest'));
      case 'search': return search(vault, arg);
      case 'show': {
        idOf('note', arg);
        const { ref, notes } = await readableNotes(vault);
        const note = notes.find(n => n.id === arg);
        requireThat(note, 'NOTE', 'No published note with that ID in this view');
        return { ref, note };
      }
      case 'status': return { vault: vault.config.id, mode: vault.config.mode, branch: branch(vault.root), changes: changes(vault) };
      case 'history': {
        const head = spawnSync('git', ['rev-parse', '--verify', '--quiet', 'HEAD'], { cwd: vault.root });
        if (head.status === 1) return { commits: [] };
        const rows = git(vault.root, 'log', '-z', '--format=%H%x00%aI%x00%s').split('\0');
        const commits = [];
        for (let i = 0; i + 2 < rows.length; i += 3) commits.push({ commit: rows[i], date: rows[i+1], subject: rows[i+2] });
        return { commits };
      }
      case 'commit': return commit(vault, need('message'));
      case 'verify': return verify(vault);
      case 'sync': return sync(vault, need('git-dir'), need('store'));
      case 'restore': return restore(vault, need('store'));
      case 'skill install': return installSkill(vault);
    }
  }
  return mutations.has(command) ? withLock(path.join(vault.local, 'write.lock'), action) : action();
}

try {
  const result = await main();
  if (typeof result === 'object') process.stdout.write(json(result));
} catch (e) {
  process.stderr.write(json({ error: e.code || 'ERROR', message: e.message }));
  process.exitCode = 1;
}
