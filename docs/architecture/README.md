# KnowPool 架构图册

图册绘制于 `0.1.0-alpha.1`，适用于 `0.1.0-alpha.2` 的知识仓协议 `format: 1`。第一次了解产品可以先读组件图，再跟着语音试点样本，从笔记追到网页和 PDF 的原文。带图的离线版可直接转交给团队。

[下载离线图册（PDF）](https://raw.githubusercontent.com/chicogong/knowpool/main/docs/architecture/knowpool-architecture.pdf) · [全流程设计](../DESIGN.md) · [讨论原稿与候选图标](../design-history/README.md)

| 想了解的流程 | 图解 |
| --- | --- |
| 一句“把这份复盘存下来”会经过哪些组件？ | [组件与数据归属](#system) |
| 怎样核对“32 段录音，端点阈值 450 毫秒”这句话？ | [从结论追到原件](#evidence) |
| 审阅之后，提案或原笔记又变了会怎样？ | [草稿、基线与批准](#review) |
| 作者已经批准，团队成员什么时候能搜到这次更新？ | [团队 PR 与默认知识](#team) |
| 怎样避免 Git 中已经看到笔记，云盘却找不到原件？ | [远端同步与恢复](#sync) |
| 同时检索个人、项目和团队，写回时如何选中正确的仓？ | [多仓检索与权限](#vaults) |
| 接手人只有一个普通文件夹，也能从笔记打开原件吗？ | [离线导出与移交](#export) |

<a id="system"></a>

## 组件与数据归属

一句“把这份复盘存下来”会经过哪些组件？

![Agent 和用户调用 CLI，笔记和清单进入 Git，按哈希存储的原件通过 rclone 写入 Drive。](svg/system.svg)

用户选定知识仓，Agent 按项目 Skill 提炼内容，CLI 负责文件、摘要、Git 操作和校验。也可以从终端直接操作。知道仓路径与 Git 版本就能定位笔记。

Git 记录笔记、来源清单和历史。原件保存在本机的内容寻址存储（CAS），需要远端备份时按仓同步到 Drive。拿到仓的阅读权与拿到云盘原件的访问权是两个独立授权。

[可编辑图源](sources/system.mmd) · [命令入口](../../bin/knowpool.mjs) · [存储适配器](../../src/storage.mjs) · [从源码复测](../../README.md#从源码验证)

<a id="evidence"></a>

## 从结论追到原件

怎样核对“32 段录音，端点阈值 450 毫秒”这句话？

![一条笔记通过来源 ID、段落号或页码，分别指向网页和 PDF 的固定版本。](svg/evidence.svg)

沿笔记的 `sources` 找来源 ID 与定位，再查清单中的原文件名、大小和 SHA-256。`source read` 先核对字节，再提取 `para:N`、`page:N` 或 `line:N`。同名文件换了内容，会得到新的来源 ID。

用随仓样本核对时，网页第 2 段给出样本数和阈值，PDF 第 2 页只确认样本数。网页第 3 段注明错误率尚未测量，审阅者据此保留生产选型问题。

[可编辑图源](sources/evidence.mmd) · [网页原件](../../examples/review.html) · [PDF 原件](../../test/fixtures/two-pages.pdf) · [来源协议](../PROTOCOL.md#来源引用与正式知识)

<a id="review"></a>

## 草稿、基线与批准

审阅之后，提案或原笔记又变了会怎样？

![预览展示旧文、拟议正文和证据。批准时检查摘要和基线，过时的提案返回重新审阅或起草。](svg/review.svg)

`draft create` 把仓 ID、笔记 ID、旧版本摘要和拟议全文写入本地草稿。`draft show` 展示旧文、拟议全文、证据及本次 `digest`。批准后，个人仓读工作区，团队仓的改动留在贡献分支。

若信封字节改变，`approve` 返回 `REVIEW_CHANGED`，需要重新预览。若另一人已改动原笔记，返回 `STALE`，要依据新版本重建草稿。重复批准同一份已落地的内容会返回 `repeated`。

[可编辑图源](sources/review.mmd) · [批准逻辑](../../src/notes.mjs) · [摘要与并发回归](../../test/workflow.test.mjs) · [协议](../PROTOCOL.md)

<a id="team"></a>

## 团队 PR 与默认知识

作者已经批准，团队成员什么时候能搜到这次更新？

![贡献分支通过回读后推送并开 PR。审阅者核对证据，合并 main 后，读者更新本地 main 才能搜到新版本。](svg/team.svg)

作者从 `knowledge/<topic>` 提交，`pr create` 核对本地提交与已推送分支一致。审阅者比较 Git diff 和原始材料。`verify --metadata-only` 可在 CI 检查清单与引用，原件回读由有存储权限的一端执行。

团队检索和导出的读取版本都是本机 `main`。托管端合并后，读者在本机 `main` 执行 `pull` 才会更新视图。CODEOWNERS、必过检查与审阅人数由仓主按托管能力配置。

[可编辑图源](sources/team.mmd) · [PR 实现](../../src/pr.mjs) · [团队读取视图](../../src/notes.mjs) · [合并可见性测试](../../test/workflow.test.mjs)

<a id="sync"></a>

## 远端同步与恢复

怎样避免 Git 中已经看到笔记，云盘却找不到原件？

![作者先验证云端原件再推 Git。读者 fetch 后取齐目标原件、校验并快进。](svg/sync.svg)

`sync` 固定 HEAD，检查可达历史需要的原件，包括旧提交仍引用的对象。Drive 路径按仓 ID 和哈希隔离。每个对象都重新下载并比对 SHA-256 与大小，通过后才推 Git。失败时可在修复原件或分叉后重试。

新目录可以 `setup --clone` 后用 `restore` 补当前检出的原件。已有仓用 `pull`，先处理目标提交的原件，再快进本机分支。Alpha 已用真实 Drive 和同一台 Mac 的两份独立检出复核网页、PDF 的字节。

[可编辑图源](sources/sync.mmd) · [同步与快进](../../src/versioning.mjs) · [Drive 回读](../../src/storage.mjs) · [失败恢复回归](../../test/release.test.mjs)

<a id="vaults"></a>

## 多仓检索与权限

同时检索个人、项目和团队，写回时如何选中正确的仓？

![跨仓检索通过本机别名注册表读取各仓视图并逐仓返回，写入显式选择单一仓。](svg/vaults.svg)

`vault register` 将别名、路径和仓 ID 绑定。`search --all` 逐个读取已登记的仓，返回每仓的命中、版本或错误。一仓暂时不可用时，其余结果仍可用。项目按协作方式选 `personal` 或 `team`。

写入用 `--vault` 或 `--context` 选一个目标。不同读取人群各用独立 Git 仓及原件权限。仓 ID 和哈希负责寻址，实际访问由文件系统、Git 与云盘管理。组织成员撤权和双人异机移交列入团队试点。

[可编辑图源](sources/vaults.mmd) · [本机注册表](../../src/contexts.mjs) · [多仓回归](../../test/release.test.mjs) · [试点目标](../ROADMAP.md#试点与下个版本)

<a id="export"></a>

## 离线导出与移交

接手人只有一个普通文件夹，也能从笔记打开原件吗？

![导出按仓的读取视图验证原件，生成 HTML 索引、Markdown、原件目录与哈希清单。](svg/export.svg)

`export --out` 选择新目录或空目录。团队使用本机 `main` 同一提交的笔记与清单，个人使用当前工作区。程序先在临时目录组装并校验全部对象，成功后一次性移入目标。

交接时先打开 `index.html`，从笔记点到原件。PDF 链接带物理页码，网页列出段号。`catalog.csv` 包含相对路径和完整哈希。同名文件会消歧，缺件时退出并保留已有内容。

[可编辑图源](sources/export.mmd) · [导出实现](../../src/export.mjs) · [导出与重名回归](../../test/release.test.mjs) · [导出协议](../PROTOCOL.md#导出与本机配置)

## 实现范围与验证证据

团队成员在较早的贡献分支也能从已合并条目追到 main 记录的来源。长中文名导出后仍保留文件类型。这两条路径和安装包中的资料链接均有[端到端回归](../../test/audit.test.mjs)。

当前按文件检索标题、正文和标签。HTML 用 Python 标准库取段，文字 PDF 用 Poppler 取页，SQLite 在导入时使用在线备份生成一致快照。Office 文件和扫描件可以原样归档。OCR、Office 内部定位、QMD、MCP 及其他云存储适配器进入后续评测。

发布验收在同一账号下走过真实私有仓 PR 和 Google Drive 回读，恢复的两份原件与输入逐字节相同。独立成员审阅、撤权与另一台设备接手仍需团队试点。[验收计划](../ROADMAP.md) · [公开代码测试](../../test/)

## 更新图册

每张图的 Mermaid 源文件位于 `sources/`，页面嵌入可单独下载的 `svg/` 矢量图。改动读写顺序、数据归属或错误处理时，同步核对相应实现和回归测试。制图工具只用于维护文档。[重新生成图和 PDF](BUILD.md)
