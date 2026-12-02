"""Print the architecture atlas and the archived drawings from their Markdown sources."""

import argparse
import html
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
from urllib.parse import quote


HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
HISTORY = HERE.parent / "design-history"
GITHUB = "https://github.com/chicogong/knowpool"
LINK = re.compile(r"\[([^\]]+)\]\(([^)]+)\)")
IMAGE = re.compile(r"!\[([^\]]+)\]\(([^)]+)\)")


def inline(text):
    return re.sub(r"`([^`]+)`", r"<code>\1</code>", html.escape(text))


def repo_link(label, source, parent=HERE):
    name, _, anchor = source.partition("#")
    file = (parent / name).resolve(strict=True)
    path = quote(file.relative_to(REPO).as_posix())
    kind = "tree" if file.is_dir() else "blob"
    url = f"{GITHUB}/{kind}/main/{path}"
    if anchor:
        url += "#" + quote(anchor)
    return f'<a href="{html.escape(url)}">{html.escape(label)}</a>'


def diagram_pages():
    pages = []
    for block in (HERE / "README.md").read_text(encoding="utf-8").split('\n<a id="')[1:]:
        marker, heading, question, picture, first, second, links = block.split("\n\n")[:7]
        key = marker.split('"')[0]
        title = heading.removeprefix("## ")
        alt, file = IMAGE.fullmatch(picture).groups()
        figure = f'<figure aria-label="{html.escape(alt)}">{(HERE / file).read_text(encoding="utf-8")}</figure>'
        notes = '<div class="notes"><p>' + inline(first) + '</p><p>' + inline(second) + '</p></div>'
        references = " · ".join(repo_link(name, url) for name, url in LINK.findall(links))
        layout = "side" if key in {"sync", "team", "export"} else "wide"
        pages.append((title, question, f'<div class="diagram {layout}">{figure}{notes}</div>', references))
    if not pages:
        raise ValueError("No architecture sections were found in README.md")
    return pages


def archive_pages():
    path = HISTORY / "original-layouts.md"
    layouts = re.findall(r"^## ([^\n]+)\n\n([^\n]+)\n\n```text\n(.*?)\n```", path.read_text(encoding="utf-8"), re.M | re.S)
    if len(layouts) != 6:
        raise ValueError("Expected the six archived structures")
    pages = []
    for title, lead, subset in [
        ("原稿中的知识仓与产品仓", "早期讨论分别画出了用户保存资料的目录和发布 CLI、Skill 的源码目录。", layouts[:2]),
        ("原稿中的工具、存储与多仓", "这四张草图记录了工具选型、哈希存储、可读导出和权限分仓的最初设想。", layouts[2:]),
    ]:
        tiles = []
        for name, caption, tree in subset:
            note = inline(LINK.sub("", caption).strip())
            tiles.append(f'<article><h2>{html.escape(name)}</h2><pre>{html.escape(tree)}</pre><p>{note}</p></article>')
        content = f'<div class="layouts count-{len(subset)}">{"".join(tiles)}</div>'
        links = repo_link("六张文本原稿与现行实现对照", "original-layouts.md", HISTORY)
        pages.append((title, lead, content, links))
    history = (HISTORY / "README.md").read_text(encoding="utf-8")
    icons = IMAGE.findall(history)
    if len(icons) != 9:
        raise ValueError("Expected nine archived SVGs")
    tiles = []
    for alt, file in icons:
        name, _, motif = alt.partition(" ")
        svg = (HISTORY / file).read_text(encoding="utf-8")
        tiles.append(f'<article>{svg}<div><h2>{html.escape(name)}</h2><p>{html.escape(motif)}</p></div></article>')
    pages.append(("候选品牌图稿", "九份图形保留了讨论中的路径、配色和比例。产品与命令最终定名为 KnowPool 和 knowpool。",
                  '<div class="icons">' + "".join(tiles) + '</div>',
                  repo_link("候选图标原稿", "README.md", HISTORY) + " · " + repo_link("命名决策", "../NAMING.md")))
    return pages


def document():
    pages = diagram_pages() + archive_pages()
    parts = []
    for i, (title, lead, content, links) in enumerate(pages, start=1):
        parts.append(f'''<section class="sheet">
<header><b>KnowPool</b><span>产品架构图册</span></header>
<h1>{html.escape(title)}</h1><p class="lead">{html.escape(lead)}</p>
{content}
<footer><div>{links}</div><span>0.1.0-alpha.1 · 协议 1 &nbsp; | &nbsp; {i} / {len(pages)}</span></footer>
</section>''')
    css = (HERE / "print.css").read_text(encoding="utf-8")
    return '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><title>KnowPool 架构图册</title><style>' + css + '</style><body>' + "".join(parts) + '</body></html>'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--chrome", help="Chrome or Chromium executable")
    opts = parser.parse_args()
    browser = opts.chrome or shutil.which("chromium") or shutil.which("google-chrome") or "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome"
    target = HERE / "knowpool-architecture.pdf"
    with tempfile.TemporaryDirectory() as temp:
        root = Path(temp)
        page = root / "atlas.html"
        page.write_text(document(), encoding="utf-8")
        output = root / "atlas.pdf"
        subprocess.run([browser, "--headless", "--disable-background-networking", "--no-first-run",
                        "--user-data-dir=" + str(root / "profile"), "--no-pdf-header-footer",
                        "--generate-pdf-document-outline", "--export-tagged-pdf",
                        "--print-to-pdf=" + str(output), page.as_uri()], check=True)
        if not output.is_file() or not output.read_bytes().startswith(b"%PDF-"):
            raise ValueError("Chrome did not produce a PDF")
        shutil.copyfile(output, target)
    print(target)


if __name__ == "__main__":
    main()
