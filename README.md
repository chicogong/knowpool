# KnowPool

个人和团队用 Git 维护知识，AI 通过同一个 CLI 查资料、引用原文、提出修订。每条知识可以追到具体版本的原件；换一个客户端或检出目录，仍能读 Markdown、检查修改历史、取回原件。

**当前版本 `0.1.0-dev.0`。** 本地开发仓已包含 CLI、Agent Skill、协议、演示和端到端测试。公开品牌沿用工作名 KnowPool，命名核查见下表中的决策文档。

| 从哪里读起 | 解决的问题 |
| --- | --- |
| [产品与全流程设计](docs/DESIGN.md) | 为谁做、从导入到恢复的体验、团队 PR、权限、维护和退出 |
| [协议与 CLI](docs/PROTOCOL.md) | 数据目录、字段、引用、审批、同步次序及故障恢复 |
| [命名决策](docs/NAMING.md) | 产品仓、数据仓、CLI、npm、文件与分支名称，公开重名核查 |
| [实施计划与验收](docs/ROADMAP.md) | 已交付基线、后续任务、依赖、工作量和上线判据 |
| [Agent Skill](skills/knowpool/SKILL.md) | 能使用本机 CLI 的 Agent 如何完成查、写、审、恢复 |

## 先跑一次

在本产品仓根目录执行。基础 CLI 使用 Node.js 22+ 和 Git 2.28+。演示会用 Python 3 标准库读取本地网页快照。整个过程离线，无需 npm 安装、模型密钥或 GitHub 登录。

```sh
node bin/knowpool.mjs doctor
node examples/demo.mjs
```

演示导入 [一份语音试点复盘](examples/review.html)，读取第 2、3 段，把拟议决策送审并提交。随后它向一个本地裸 Git 仓和独立原件目录同步，从第二个检出目录按 `para:2` 找回证据，再逐字节比较导出的 HTML。成功时可看到 `"state": "synced-local"`、`"byteIdentical": true` 及原件 SHA-256。示例正文模拟 Agent 的提炼，演示脚本模拟对该正文的批准。临时数据会随演示结束清理。

## 建一个自己可以留下的仓

以下命令适用于 macOS / Linux 的常用 shell。从产品仓根目录运行，产品源码与知识数据保存在相邻的目录。可以把 `vault` 改成自己选择的空目录。

```sh
cli="$PWD/bin/knowpool.mjs"
vault="$(dirname "$PWD")/vault-personal"
node "$cli" init --vault "$vault"
node "$cli" skill install --vault "$vault"
node "$cli" source add "$PWD/examples/review.html" --vault "$vault"
node "$cli" status --vault "$vault"
```

能运行本地命令的 Agent 可在该知识仓加载项目级 Skill，告诉它 CLI 的绝对路径，再试一句话：

> 请从这份试点复盘的第 2、3 段提炼端点阈值和仍待验证的问题，保存为待我审核的草稿，并把原文一起给我看。

团队仓使用 `init --mode team`，先提交仓配置，在 `knowledge/<topic>` 分支上贡献。完整的分支操作和审核责任见[团队工作流](docs/DESIGN.md#团队贡献与修改历史)。

## 本地开发

```sh
node bin/knowpool.mjs --help
node --test test/*.test.mjs
```

| 依赖 | 本基线的用途 |
| --- | --- |
| Node.js、Git | Markdown / UTF-8 文本导入、行号引用、审批、搜索、版本管理与目录同步 |
| Python 3 | HTML 的 `<p>` 段落定位、SQLite 在线一致性备份。可通过 `KNOWPOOL_PYTHON` 指定解释器 |
| Poppler 的 `pdftotext` | 文本型 PDF 的物理页定位。将它放入 PATH，或将 `KNOWPOOL_PDFTOTEXT` 设为可执行文件的绝对路径 |
| npm | 可选的本地安装、打包入口。若本机有 npm，可用 `npm test`、`npm run demo`、`npm pack --dry-run` |

源文件归档和归还独立于解析器。没有 PDF 提取器时仍可保存和取回 PDF。完整测试包含 HTML、SQLite 和 PDF，测试环境需提供对应工具；PDF 用例会明确报告跳过。首次在自己的数据仓执行 `commit` 时，Git 使用该仓已有的提交身份。演示和测试使用临时身份。

源码入口为 [bin/knowpool.mjs](bin/knowpool.mjs)。[src](src/) 包含确定性文件、知识和 Git 操作。产品仓只包含实现与合成用例，真实知识原件属于各自的数据仓。当前云端联调、托管 PR 和客户端兼容性进度记录在[验收计划](docs/ROADMAP.md)。
