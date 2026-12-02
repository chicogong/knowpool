# 维护架构图册

`README.md` 保存七张图的读者问题、解释与实现链接。`sources/` 中的 Mermaid 是架构图源，`svg/` 中的对应文件可直接在 GitHub、本地浏览器及离线 PDF 中阅读。历史文本图和九份候选 SVG 归档在相邻的 `design-history/` 目录。

## 更新一张图

从产品仓根目录进入 `docs/architecture`。文档制图使用 `@mermaid-js/mermaid-cli` 12.2.0。以下示例重建同步时序图，`npx` 将制图工具放在 npm 工具缓存中。

```sh
cd docs/architecture
npx --yes --package=@mermaid-js/mermaid-cli@12.2.0 mmdc \
  -i sources/sync.mmd -o svg/sync.svg -c mermaid.json \
  -I knowpool-sync -b white --no-font-embed
```

已安装 `mmdc` 时也可一次重建全部矢量图。可通过 `PUPPETEER_EXECUTABLE_PATH` 指向已有的 Chrome 或 Chromium 可执行文件。生成环境需要有能显示中文的系统字体。

```sh
for source in sources/*.mmd; do
  name=$(basename "$source" .mmd)
  mmdc -i "$source" -o "svg/$name.svg" -c mermaid.json \
    -I "knowpool-$name" -b white --no-font-embed
done
```

每张图在 `.mmd` 中包含 `accTitle` 与 `accDescr`，导出的 SVG 自带标题与无障碍说明。正文图片的替代文字另存于 README。加入新图时沿用现有小节结构，正文按问题、图、两段解释和相关链接排列。

## 生成离线 PDF

在同一目录运行 `python3 print.py`。工具使用 Python 3.9+ 标准库和 Chrome 或 Chromium 的打印功能，将架构解读、原始目录树与原始图标合为 `knowpool-architecture.pdf`。可用 `--chrome` 指定浏览器可执行文件。制图使用独立的临时浏览器配置。PDF 随 Git 仓保存，npm 安装包收录体积较小的矢量图与图源。

```sh
python3 print.py
```

提交前打开 PDF 核对中文、箭头、页边和链接。对涉及命令行为的改动，从仓根运行 `npm test` 与 `npm run demo`。本册用的两份语音试点原件见[网页快照](../../examples/review.html)和[双页 PDF](../../test/fixtures/two-pages.pdf)。[Mermaid CLI](https://github.com/mermaid-js/mermaid-cli) · [图表无障碍语法](https://mermaid.js.org/config/accessibility.html)
