# 讨论中的结构原稿

这里保留两次讨论正文中的六张文本图。注释说明每项提案在 `0.1.0-alpha.1` 的落点，原始目录名和工具名保留原样。

## 个人知识仓目录

最初按 `inbox`、研究、项目和归档分区。Alpha 的知识与来源以稳定 ID 存放，分类可用标题和标签。[现行仓布局](../PROTOCOL.md#一个知识仓的布局)

```text
personal-knowledge-base/
├── AGENTS.md             # AI 操作规范
├── README.md             # 知识库入口
├── .agents/
│   └── skills/
│       └── knowledge-base/
│           └── SKILL.md
├── inbox/                # 待整理内容
├── knowledge/            # 长期知识
│   ├── AI/
│   ├── ASR/
│   ├── TTS/
│   └── Engineering/
├── projects/             # 项目进度及决策
├── research/             # 调研报告
├── memory/               # 长期记忆和偏好
├── sources/              # 原始资料
└── archive/              # 历史内容
```

## KBloom 原型产品仓

原型把命令行、Skill 和回归测试放在一起。KnowPool 延续这个分工，当前入口为 `bin/knowpool.mjs`。[产品架构](../architecture/README.md#system)

```text
kbloom/
├── bin/
│   └── kbloom.mjs
├── skills/
│   └── kbloom/
│       └── SKILL.md
├── test/
│   └── cli.test.mjs
├── package.json
├── README.md
├── README.zh-CN.md
└── LICENSE
```

## CLI 与候选工具

这张树记录当时评估的工具。已交付的云端适配器使用 rclone。QMD、MarkItDown、Docling 的评测列入后续。[能力与验收](../ROADMAP.md)

```text
我们的 CLI
    ├── Git          → 管理知识版本
    ├── rclone       → 管理原始文件
    ├── QMD          → 检索知识
    ├── MarkItDown   → 解析文档
    └── Docling      → 高级文档解析
```

## 按哈希保存原件

原稿用省略号示意对象键。Alpha 采用完整 SHA-256 和前两位分桶，云端路径另有仓 ID。[原件与出处](../architecture/README.md#evidence)

```text
objects/
└── sha256/
    ├── a3/
    │   └── a3f9…
    └── b8/
        └── b8e2…
```

## 按原名浏览的导出目录

原稿按主题分目录。Alpha 导出包含 `notes/`、`originals/`、`index.html` 和 `catalog.csv`。[可读导出](../architecture/README.md#export)

```text
exports/
├── AI/
│   ├── TTS报告.pdf
│   └── 模型对比.xlsx
├── Projects/
└── catalog.csv
```

## 多个独立知识仓

这张图表达个人、项目、团队分别拥有 Git 历史和原件权限。当前目录命名采用 `vault-personal`、`vault-project-<slug>` 和 `vault-team-<slug>`。[多仓与权限](../architecture/README.md#vaults)

```text
knowledge/
├── personal/          # 私人知识
├── research/          # 个人技术调研
├── project-a/         # 项目 A
├── project-b/         # 项目 B
├── team-ai/           # AI 团队共享知识
└── company/           # 公司公共知识
```
