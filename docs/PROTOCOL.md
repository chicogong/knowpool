# 数据协议与 CLI 契约

协议 `format: 1`，实现 `0.1.0-alpha.2`。所有时间由 CLI 以 UTC ISO 8601 写入。ID 可移植，仓库中的数据不记录开发者的 home 路径、令牌、设备名或具体存储账号。正文、来源 URL 与原始文件名仍可能含有作者提供的敏感信息，提交者需要按目标仓的可见范围检查内容。

## 一个知识仓的布局

从笔记的来源 ID 到具体页、段或行的查询路径见[从结论追到原件](architecture/README.md#evidence)。读者接手普通文件夹时的目录与链接见[离线导出与移交](architecture/README.md#export)。

```text
vault-team-speech/
  .git/
  knowpool.json
  .gitignore
  knowledge/note_<UUID>.md
  sources/src_<SHA256>.json
  .knowpool/                          # Git 忽略
    objects/sha256/<前2位>/<SHA256>    # 已落地、不可变的原件
    drafts/draft_<UUID>.json          # 本地评审信封
    tmp/                             # 同卷临时文件
    write.lock                       # 受管写操作进行时存在
  .agents/skills/knowpool/SKILL.md    # 项目级安装，Git 忽略
```

`knowledge/` 和 `sources/` 按需创建。独立目录存储后端再加一层 `<存储根>/vault_<UUID>/` 后使用同样的 `objects/sha256/…` 布局。Git 承载引用，目录承载字节。草稿、临时文件和未来可重建的搜索索引属于本机。当前按文件搜索，只有用户导入 SQLite 原件时才使用数据库备份适配器。

一个团队仓的已跟踪配置示例：

```json
{
  "format": 1,
  "id": "vault_6a04410b-1700-43a5-b235-949a7862c113",
  "mode": "team",
  "defaultBranch": "main"
}
```

当前接受 `personal`、`team` 两种模式。`id` 随仓克隆，另建仓时重新生成。基线对不支持的格式、模式和默认分支返回错误。后续迁移工具先以只读方式检查格式，给出变更清单、可回退的 Git 引用和逐仓迁移结果。旧 KBloom 原型的元数据需要拿到实际样本后才能声明兼容。

## 来源、引用与正式知识

下面的哈希和字节数来自仓库随附的 [review.html](../examples/review.html)，时间仅作字段示例。

```json
{
  "format": 1,
  "id": "src_69ad50fd0ec81b36affee6fd67294632d8b4ca62bb48ffe9dc27166c729f5cda",
  "sha256": "69ad50fd0ec81b36affee6fd67294632d8b4ca62bb48ffe9dc27166c729f5cda",
  "size": 411,
  "filename": "review.html",
  "kind": "html",
  "url": "https://example.org/pilot/review",
  "created": "2026-12-02T15:00:00.000Z"
}
```

相同字节重入时保留第一次登记的文件名与 URL，返回 `duplicate: true`。内容更新后形成新 ID。URL 可为空，提供时须为 HTTP(S)，应选可长期分享的稳定地址。导入已保存的网页不会发出网络请求。源 ID 由 CLI 校验后映射到仓内路径；显示文件名与对象路径独立。

```markdown
---
format: 1
id: "note_90957fef-8ee6-408f-8a49-d6898a4aa446"
title: "语音试点的端点设置"
type: "decision"
tags: ["ASR"]
created: "2026-12-02T15:10:00.000Z"
updated: "2026-12-02T15:10:00.000Z"
sources: [{"id":"src_69ad50fd0ec81b36affee6fd67294632d8b4ca62bb48ffe9dc27166c729f5cda","at":"para:2"},{"id":"src_69ad50fd0ec81b36affee6fd67294632d8b4ca62bb48ffe9dc27166c729f5cda","at":"para:3"}]
---

本轮试验在 32 段录音上使用 450 毫秒端点阈值。错误率待测，生产选型暂缓。
```

front matter 是 YAML 的一个受限子集，每行一个键，值须能单独按 JSON 解析。这样可以使用 Node 标准库读写，也便于 Git 逐行比较。正文为 UTF-8 Markdown。`type` 取 `note`、`research` 或 `decision`。`sources` 至少一项，顺序与作者给出的证据顺序一致。代码验证来源与定位，审阅者负责判断引用是否支持具体断言。

| 输入 | 归档内容 | 当前可核对的定位 |
| --- | --- | --- |
| UTF-8 TXT / Markdown / CSV / TSV | 原始字节 | `line:N`，物理行号从 1 起；CSV 带换行的单元格可跨多行 |
| UTF-8 HTML 快照 | 原始 HTML 与可选原网址 | `para:N`，文档顺序中的第 N 个 `<p>`，忽略脚本、样式、模板和 noscript 的正文，段内合并空白。空段仍计数 |
| 有文字层的 PDF | 原始 PDF | `page:N`，物理页从 1 起。目录页也计数；打印页码可在正文另注。当前提供整页提取文本 |
| 扫描 PDF / DOCX / XLSX / 图片等普通文件 | 原始字节，可原样导出 | OCR、章节、工作表及区域提取列入后续；不会为缺失的证据生成页码 |
| SQLite | 用 Online Backup 取得一致快照，切为可独立只读打开的日志模式 | 当前可恢复数据库再自行使用。清单哈希描述快照字节。表级定位与只读查询列入后续 |

## CLI 与读写边界

所有下列命令均已实现。`--vault DIR` 选择仓根目录，省略时使用当前目录。结果默认为 JSON，`--json` 等价；`--help`、`--version` 面向终端显示。失败退出 1，stderr 含 `error` 和 `message`。调用方先判断退出码，再解析结果。

| 命令 | 主要结果 / 约束 |
| --- | --- |
| `doctor` / `init [--mode team]` | 返回本机已发现的工具版本；在新路径或空目录原子初始化仓，已有同一仓返回其 ID |
| `setup [--clone URL] [--mode team]` | 初始化或加入仓，安装本机 Skill，返回依赖诊断；既有安装可重入 |
| `vault register NAME` / `vault list` / `search QUERY --all` | 显式注册仓路径与仓 ID。命令可用 `--context NAME`；跨仓搜索逐仓返回版本和错误 |
| `source add FILE [--url URL]` | 返回清单与 duplicate；先流式写临时对象并计算哈希，再发布对象和清单 |
| `source read ID --at LOC` / `source get ID --out FILE` | 返回校验后的原文片段 / 原件。导出目标父目录需存在；已存在同内容可重入，异内容保留并报错 |
| `draft create --title T --body-file F --source S --at LOC` | 返回 draft、note、base、digest。可重复来源与定位参数；`--update NOTE` 指定修订目标 |
| `draft show ID` / `approve ID --digest H` | 查看旧文、拟议全文、证据、stale，再按这个摘要批准。重复批准同一版本返回 repeated |
| `search QUERY` / `show NOTE` | 读正式条目并返回读取视图。个人为本地已批准的工作区，团队为本机 main 的提交号 |
| `verify` / `status` / `history` | 检查当前原件哈希、字节数、笔记及引用结构；列出当前分支和改动；返回提交号、作者时间、主题 |
| `commit --message M` | 审核工作区后只暂存并提交协议路径。发现与操作无关的已暂存文件时停止；Git 身份由用户配置 |
| `sync` | 选择 `--remote NAME` 或 `--git-dir BARE`，搭配 `--cloud NAME:FOLDER` 或 `--store DIR`。校验历史和原件后推送固定提交；空远端从 main 开始 |
| `restore --cloud NAME:FOLDER` / `restore --store DIR` | 为当前检出的清单恢复并校验对象；已有对象被重新计算哈希 |
| `pull --remote NAME` 加存储参数 | 取回远端，校验仓 ID 和目标快照，恢复所需对象，最后快进。分叉停下；本地领先时报告两个提交 |
| `export --out DIR` | 输出 HTML 索引、带相对来源链接的 Markdown、原件及 CSV。目标为新目录或空目录；生成中断保留已有文件 |
| `pr create --title T --body-file FILE` / `pr status` | 在团队贡献分支上通过已授权的 gh 打开或查询 PR。创建前核对远端分支与被审提交一致 |
| `verify --metadata-only` | 在无原件缓存的干净 clone 检查清单、引用和 Git 跟踪路径。完整字节验证使用普通 verify |
| `skill install` | 安装到当前仓的 `.agents/skills/knowpool/`；可更新已知原版，自定义文件保留并报错 |

`verify` 检查结构、引用类型与字节完整性。用 `source read` 实际解析锚点可确认该位置有可提取原文；草稿创建和批准都会执行这个步骤。摘要不是授权凭据。持有仓写权限的用户可以直接编辑 Git 文件；托管端保护与人类审阅决定团队的采纳。

## 审批与并发

1. 草稿信封包含仓 ID、草稿 ID、目标笔记 ID、基线笔记字节 SHA-256（新建为 `null`）与拟议 Markdown 全文。`digest` 是此信封实际 UTF-8 字节的 SHA-256。
2. `draft show` 返回当下正文、提案和证据。作者拿到对该版本的批准后，`approve` 对同一信封重新求哈希并比较目标基线；更新中以原子替换写入。相同结果重复批准不会再生成条目。
3. 每个检出目录以独占写锁串行受管写操作。不同 clone 可以并行；推送以已校验的固定 commit 为源，Git 拒绝非快进更新。新提交引入了其他人的修改时，先读差异、再生成或批准新的提案。
4. 新草稿处于本机暂存区。批准进入个人正式工作区或团队贡献分支。团队 main 的生效点是托管端合并；本地演练用人工执行 Git 合并模拟该事件。

## 同步状态、恢复与错误处理

| 状态 | 谁能证明 | 下一步 |
| --- | --- | --- |
| `local-ready` | 本机归档对象读回与来源清单一致 | 可离线引用，选定目标后复制 |
| `synced-local` | 目录或本地 rclone 后端已校验，Git 已接收固定提交 | 在新目录 clone，restore 并核对原件。目标若碰巧在网盘同步目录，状态仍是 synced-local |
| `upload-pending` / `cloud-unverified` | 后续持久任务状态，表示等待上传或服务端证据不足 | 保留本地清单和可续传任务，等待后端读回 |
| `remote-verified` / `synced` | Google Drive 适配器回读验证对象，再将固定提交推到配置的 Git 远端；完成后 CLI 返回 synced | 在新的检出目录使用同一仓域的存储恢复 |
| `unavailable` | 恢复时后端拒绝、对象缺失或校验失败 | 说明具体来源与错误，保留已有检出和本地原件 |

基线固定 HEAD，遍历其可达提交，拒绝异仓历史、意外文件类型或路径，验证各版本中的笔记均有对应来源；即使一份清单已从当前版本删除，旧版本引用的原件仍需可恢复。目标 Git 仓须为空或属于同一仓。对象复制按哈希幂等，回读通过后执行一次无强推的 ref 更新。中断可能在原件空间留下尚未被远端 Git 引用的对象，重试可复用已校验对象。无自动垃圾回收。恢复只取当前检出所需对象，回看历史可用单独 clone 检出旧提交再执行 `restore`。

| 现象 / 错误码示例 | 可以采取的恢复操作 |
| --- | --- |
| `REVIEW_CHANGED` / `STALE` | 展示新的草稿与目标正文，从现有版本重新生成修订，由审阅者判断 |
| `BUSY` | 等待正在运行的写操作。若进程已异常退出，检查报出的锁文件中的 PID、时间和工作区状态，确认无人使用后清理该锁并重试 |
| `INTEGRITY` / `OBJECT` / `FILE` | 核对具体清单，从另一可信副本取相同哈希原件；损坏副本先另存，再恢复。推送失败不会使目标分支前移 |
| `BRANCH` / `DIRTY` / `STAGED` | 建贡献分支，或处理明确列出的工作区、暂存区变更。保留用户已有操作 |
| `TOOL` 报非快进 | 取回目标提交，对照 diff 解决分叉，再重试普通推送 |
| 解析器缺失 / 无有效定位 | `doctor` 检查可执行文件，用 `source get` 取原件人工核查；补齐解析器后对同一来源 ID 重试 |
| 目标仓 ID 不匹配 | 返回 `VAULT`，重新选择属于该仓的 Git 与原件目标；跨域转移需形成独立、经授权的新贡献 |

本地文件系统需支持同卷临时文件、硬链接和原子改名。协议本身只依赖字节及摘要；不具备这些文件系统能力的云后端应实现独立上传、远端读取和确认逻辑。Alpha 的全历史校验以正确性为先；Beta 需在相同可信基线下按提交 / blob 缓存校验结果，并测量规模上限。

## 导出与本机配置

团队的 `source read` 和 `source get` 优先使用本机 main 的来源清单。仅存在于贡献分支的原件仍可查阅。创建、展示和批准草稿都按当前工作区的清单核对证据。

导出过程中按标题生成笔记名，文件名按 Unicode 规范化和大小写比较，重名追加标识，在 UTF-8 文件名长度限制内保留常用扩展名；笔记中的 PDF 链接带物理页片段。个人导出当前工作区，团队导出本机 main 的笔记和同一提交的来源清单。对象先写入临时导出目录并校验，全部成功后原子改名。

别名只在显式注册时写入本机配置，优先使用 KNOWPOOL_CONFIG_DIR，其次使用 XDG_CONFIG_HOME 下的 knowpool 或用户 .config/knowpool。每次解析别名都会比对仓 ID。Google Drive 通过 rclone 已配置的命名 remote 访问；KnowPool 不保存后端凭据。
