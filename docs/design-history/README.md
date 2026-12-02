# 设计讨论原稿

两次讨论分别从 GitHub 知识库的日常使用，以及原件、审核和团队协作出发。这里收录能从正文直接还原的结构图和图标。当前产品采用 **KnowPool**，实际行为以[架构图册](../architecture/README.md)和[数据协议](../PROTOCOL.md)为准。

## 讨论如何落到实现

| 原讨论中的小节 | 保留下来的设计问题 | 现行文档 |
| --- | --- | --- |
| 《GitHub知识库Skill推荐》中的「产品架构」与「知识库目录」 | Agent 在哪里作判断，以及谁负责校验、读写和版本管理 | [组件与数据归属](../architecture/README.md#system) |
| 分支讨论中的「GitHub + 网盘」与「大文件如何关联」 | 原件、来源清单、提炼后的笔记如何相互引用 | [从结论追到原件](../architecture/README.md#evidence) |
| 分支讨论中的「草稿与审批机制」 | 审阅时看到的修改如何与最后落盘的字节一致 | [草稿、基线与批准](../architecture/README.md#review) |
| 分支讨论中的「团队知识 PR」与「多知识库管理」 | 谁能提交和合并，如何在多个仓搜索并选择写入目标 | [团队 PR](../architecture/README.md#team) · [多仓与权限](../architecture/README.md#vaults) |
| 分支讨论中的「跨设备同步」与「可读导出视图」 | 怎样证明原件已到云端，以及退出工具后如何读回资料 | [同步与恢复](../architecture/README.md#sync) · [离线导出](../architecture/README.md#export) |

[六张文本结构原稿](original-layouts.md)保留了最初的目录、工具树、内容寻址示例和多仓结构，每张图都附有当前实现的对应位置。旧设计稿 `DESIGN.md`、`DESIGN-v0.3.md` 和 `DESIGN-v0.4.md` 在对话中保留了下载文字，当前引用未附文件内容。七张现行架构图依据可读取的讨论正文和 Alpha 实现重绘。

## 九份候选图标原稿

下表使用讨论正文里的 SVG 原始几何、配色与尺寸。点击名称可单独取用原稿。它们记录命名探索，现行产品名称与命令见[命名决策](../NAMING.md)。

| 候选草图 | 候选草图 | 候选草图 |
| --- | --- | --- |
| ![KnowCommit 提交节点](icons/knowcommit.svg)<br>[KnowCommit](icons/knowcommit.svg) · 提交节点 | ![KBloom 萌芽](icons/kbloom.svg)<br>[KBloom](icons/kbloom.svg) · 萌芽 | ![Knowary 书册](icons/knowary.svg)<br>[Knowary](icons/knowary.svg) · 书册 |
| ![Loreyard 庭院](icons/loreyard.svg)<br>[Loreyard](icons/loreyard.svg) · 庭院 | ![LoreParcel 包裹](icons/loreparcel.svg)<br>[LoreParcel](icons/loreparcel.svg) · 包裹 | ![LoreKiln 窑炉](icons/lorekiln.svg)<br>[LoreKiln](icons/lorekiln.svg) · 窑炉 |
| ![Knowmill 磨轮](icons/knowmill.svg)<br>[Knowmill](icons/knowmill.svg) · 磨轮 | ![Knowcrate 资产箱](icons/knowcrate.svg)<br>[Knowcrate](icons/knowcrate.svg) · 资产箱 | ![知仓 仓箱](icons/zhicang.svg)<br>[知仓 ZhiCang](icons/zhicang.svg) · 仓箱 |
