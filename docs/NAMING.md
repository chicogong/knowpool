# 命名决策

2026-12-02 启动基线。分支讨论最终倾向 KnowPool。Know 和 Pool 是容易输入、便于口头解释的英文词；“知识池”可以同时指一个人的积累、一个项目的决策或一个团队的共享资料。工程采用同一个英文词根，便于从命令、包和仓库名找到源代码。

## 对外名称与本地标识

| 对象 | 采用的名称 / 模式 | 用途与状态 |
| --- | --- | --- |
| 产品显示名 | **KnowPool** | 开发工作名；中文介绍使用“面向个人和团队的 Git 知识库” |
| 产品 Git 仓和根文件夹 | `knowpool` | 本地已建。托管路径规划为 `<实际维护者或组织>/knowpool` |
| npm 包 | `knowpool` | 本地 package.json 已使用，`private: true`。若需要命名空间，备选 `@<已控制的-scope>/knowpool` |
| 命令 | `knowpool` | 包的 `bin` 映射到 `bin/knowpool.mjs`；源码启动用 `node bin/knowpool.mjs` |
| Agent Skill | `knowpool` | 发布源位于 `skills/knowpool/SKILL.md`，项目安装到 `.agents/skills/knowpool/SKILL.md` |
| 本地状态目录 / 跟踪配置 | `.knowpool/` / `knowpool.json` | 前者保存本机对象、草稿、写锁；后者随 Git 克隆 |
| 软件版 / 协议版 | `0.1.0-dev.0` / `format: 1` | 可独立演进。正式发行再使用 `vX.Y.Z` 标签 |
| 维护者、域名、许可证 | 发行决策 | 由实际权利人与维护者确定；原讨论中的 MIT 为候选 |

默认命令使用全名，帮助、Skill、脚本均相同。`kp` 可作为用户自己的 shell 别名。公开包若采用 scope，安装名随 scope 变化，终端命令仍可保留 `knowpool`。[npm 的作用域公开包说明](https://docs.npmjs.com/creating-and-publishing-scoped-public-packages)

## 名称核查

| 检查对象 | 2026-12-02 的只读观察 | 决策意义 |
| --- | --- | --- |
| npm 裸包 | 官方 Registry 对 `/knowpool` 返回 HTTP 404 和 `{"error":"Not found"}`。同一轮请求 `/npm/latest` 返回 200 | 只反映当时的公开元数据。正式发布还涉及当时的包名规则和账户权限。[包接口](https://registry.npmjs.org/knowpool) · [对照接口](https://registry.npmjs.org/npm/latest) |
| GitHub 仓名 | `cluel3ss/KnowPool` 已存在，项目也涉及知识分享 | 其他 owner 可以有同名仓库，但公开品牌有混淆风险。[同名仓库](https://github.com/cluel3ss/KnowPool) |
| GitHub 账号路径 | 公开用户接口 `/users/knowpool` 当时返回 404 | 团队先选择实际控制的 owner；接口响应不能预留组织名。[GitHub 接口](https://api.github.com/users/knowpool) |
| `knowpool.com` | Verisign RDAP 返回 200 和 `KNOWPOOL.COM` 登记对象 | 官网规划不能假定持有该域名。[注册局 RDAP](https://rdap.verisign.com/com/v1/domain/knowpool.com) |
| 其他候选 | `knowset`、`knowdock` 裸包接口同日也返回 404；KnowDock 已有教育资源网站 | 保留为讨论记录。当前源码采用一套工程名称。[KnowSet Registry](https://registry.npmjs.org/knowset) · [KnowDock Registry](https://registry.npmjs.org/knowdock) · [同名网站](https://www.knowdock.top/) |

公开发布前复查包名和目标 owner 下的精确仓库路径，结合目标市场检索商标和同类产品，再确定对外展示名。此次没有进行商标检索或取得域名、组织、包名。若将来换名，保留已创建知识仓的 UUID、来源 ID 和协议读入能力。

## 产品仓、数据仓与对象存储

```text
<开发目录>/
  knowpool/                      # 产品仓
    bin/  src/                   # 可执行入口、协议及适配器
    skills/knowpool/             # 随产品分发的 Skill
    docs/  examples/  test/      # 设计、可运行范例、回归测试

<知识目录>/                      # 普通父目录
  vault-personal/                # 每个 vault-* 各有自己的 .git
  vault-project-speech-pilot/
  vault-team-speech/
<授权存储根>/vault_<UUID>/        # 自带存储下的对象命名空间
  objects/sha256/<前两位>/<完整哈希>
```

产品与数据可放在不同磁盘。个人仓为 `vault-personal`，项目仓用 `vault-project-<slug>`，团队仓用 `vault-team-<slug>`。`slug` 采用小写英文数字和单个连字符，例如 `speech-pilot`。个人项目可选 personal 模式，有审阅者的项目选 team 模式。目录改名不改变仓 ID。不同保密级别各有 Git 仓和有独立访问控制的原件空间，目录名或 UUID 只用于寻址。

## 文件与协作约定

| 对象 | 约定 | 实例 |
| --- | --- | --- |
| 原件清单 | `sources/src_<64位小写SHA-256>.json` | 同一仓中相同字节得到相同来源 ID。原文件名另存于清单 |
| 正式知识 | `knowledge/note_<UUID>.md` | 中文标题放在 front matter 的 `title` 中，改标题保留 ID |
| 待审草稿 | `.knowpool/drafts/draft_<UUID>.json` | 多人对同一条知识可以各自建立草稿 |
| 主分支 / 贡献分支 | `main` / `knowledge/<topic>` | `knowledge/asr-endpoint`；多个并行任务可以加简短序号 |
| 产品开发分支 | `feat/<topic>`、`fix/<topic>`、`docs/<topic>` | `feat/rclone-store` |
| Git 提交 | 范围加上可从历史读懂的动作 | `knowledge: record pilot endpoint decision` |
| 证据定位 | `page:N`、`para:N`、`line:N`，从 1 计数 | `page:4` 固定在对应内容哈希的物理第 4 页 |

用户可以保留原始中文文件名。可读导出提供显式目标文件名；批量导出的目录和重名规则见[路线图](ROADMAP.md)。本地开发包、个人知识和团队知识各自有独立的生命周期。
