# KnowPool

KnowPool 让个人和团队用 Git 维护可追溯的知识。AI 用同一套 CLI 查资料、提出修订。每条笔记引用固定版本的原件，可以定位到 PDF 的具体页、网页快照的段落或文本行。

![KnowPool 组件与数据归属。人或 Agent 使用 CLI，Git 管笔记和清单，原件可同步到 Google Drive。](docs/architecture/svg/system.svg)

[阅读七张架构图](docs/architecture/README.md) · [下载离线图册（PDF）](https://raw.githubusercontent.com/chicogong/knowpool/main/docs/architecture/knowpool-architecture.pdf)

## 安装与首次使用

需要 Node.js 22+ 和 Git。npm 的公开 `alpha` 标签提供试用版。

```sh
npm install --global knowpool@alpha
knowpool doctor
knowpool setup --vault ./vault-personal
```

要复现本次发行，请安装 `knowpool@0.1.0-alpha.2`。npm 与 GitHub 提供的压缩包已逐字节核对。[npm 发行页](https://www.npmjs.com/package/knowpool/v/0.1.0-alpha.2) · [GitHub 发行附件](https://github.com/chicogong/knowpool/releases/tag/v0.1.0-alpha.2)

`setup` 初始化独立 Git 仓，并安装项目级 Agent Skill。已有知识仓可直接加入：

```sh
knowpool setup --clone https://github.com/OWNER/VAULT.git --vault ./vault-team
```

在支持本地命令和项目 Skill 的 Agent 中打开知识仓后，可以说“从试点复盘第 2、3 段提炼结论，做成草稿，把原文和改动给我看”。草稿绑定目标笔记的基线和本次实际内容，旧批复无法覆盖更新的笔记。

## 保存第一条可查证的知识

以下命令在临时目录里建一个个人仓。示例只需要 Node.js 和 Git，可以在 macOS 或 Linux 的同一终端逐段运行。先保存两行原文，检查引用位置，再提出一条结论。

```sh
cd "$(mktemp -d)"
kp() { knowpool --vault ./vault-personal "$@"; }
kp setup
printf '%s\n' '语音试点复盘' '本轮端点阈值为 450 毫秒。' > review.txt
kp source add ./review.txt > source.json
source_id=$(node -p 'require("./source.json").id')
kp source read "$source_id" --at line:2

printf '%s\n' '本轮语音试点采用 450 毫秒的端点阈值。' > decision.md
kp draft create --title '语音试点' --body-file decision.md \
  --source "$source_id" --at line:2 > draft.json
draft_id=$(node -p 'require("./draft.json").draft')
kp draft show "$draft_id" > preview.json
cat preview.json
```

核对 `markdown` 中的拟议正文和 `evidence` 中的原文。确认后，在同一终端批准这版草稿。此时检索会返回带引用的条目。

```sh
digest=$(node -p 'require("./preview.json").digest')
kp approve "$draft_id" --digest "$digest"
kp search '端点阈值'
kp export --out ./knowledge-export
```

导出目录带 `index.html`、可读 Markdown、原件和 `catalog.csv`。索引和笔记中的链接直达原件，PDF 链接保留物理页码。已有用户文件受保护。同名文件按哈希消歧。团队导出以本机已合并的 main 为准。

可显式注册多个仓，跨仓回顾时结果带各自的仓 ID 和版本：

```sh
knowpool vault register personal --vault ./vault-personal
knowpool vault list
knowpool search "端点阈值" --all
```

## GitHub 与 Google Drive

Git 保存 Markdown、清单和审核历史。原件由仓主保存。首次配置时准备专属 Git 远端和自己的 rclone Google Drive 目录。以下示例假设已配置 Git 作者姓名、邮箱、仓的 `origin` 和 rclone 的 `gdrive:`。

```sh
knowpool commit --vault ./vault-personal --message "Record the pilot decision"
knowpool sync --vault ./vault-personal --remote origin --cloud gdrive:KnowPool
knowpool setup --clone https://github.com/OWNER/VAULT.git --vault ./vault-on-laptop
knowpool restore --vault ./vault-on-laptop --cloud gdrive:KnowPool
knowpool pull --vault ./vault-on-laptop --remote origin --cloud gdrive:KnowPool
```

`sync` 固定待推送的 Git 提交并遍历可达历史。从云端重新下载每个所需原件，比对 SHA-256 和字节数后再推分支。`pull` 在快进分支前恢复目标提交的原件。只使用本地存储时可选择 `--store DIR`，本地裸仓使用 `--git-dir BARE`。

团队在 `knowledge/<topic>` 分支编辑、批准和提交，再同步并执行 `knowpool pr create --title "更新试点结论" --body-file ./pr.md`。GitHub CLI 负责创建 PR，重复调用会返回同一份开放 PR。默认检索读取本机 main。托管审核规则和成员权限由仓所有者配置。

## 从源码验证

```sh
git clone https://github.com/chicogong/knowpool.git
cd knowpool
npm ci --offline --ignore-scripts
npm test
npm run demo
```

演示用合成的[语音试点网页](examples/review.html)跑通草稿、审核、Git 和两个独立检出目录，从恢复的原件读回第 2 段并逐字节比较。基础运行没有第三方 npm 依赖。HTML 与 SQLite 适配器需要 Python 3，PDF 页级提取需要 Poppler 的 `pdftotext`，云盘传输需要 rclone，GitHub PR 需要已授权的 gh。`doctor` 报告本机可用的组件。

- [全流程设计](docs/DESIGN.md)
- [来源、结论与证据的建模提案](docs/KNOWLEDGE-MODEL.md)
- [数据协议、命令与错误恢复](docs/PROTOCOL.md)
- [路线图与验收边界](docs/ROADMAP.md)
- [产品与仓库命名](docs/NAMING.md)
- [Agent Skill](skills/knowpool/SKILL.md)
- [MIT 许可证](LICENSE)
