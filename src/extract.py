"""Optional adapters for saved HTML and live SQLite input. No network access."""
import sqlite3
import sys
from html.parser import HTMLParser
from pathlib import Path


class Paragraphs(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.skip = 0
        self.parts = None
        self.items = []

    def finish(self):
        if self.parts is not None:
            self.items.append(" ".join("".join(self.parts).split()))
            self.parts = None

    def handle_starttag(self, tag, attrs):
        if tag in ("script", "style", "template", "noscript"):
            self.skip += 1
        if self.skip:
            return
        if tag == "p":
            self.finish()
            self.parts = []
        elif tag == "br" and self.parts is not None:
            self.parts.append(" ")

    def handle_endtag(self, tag):
        if tag in ("script", "style", "template", "noscript") and self.skip:
            self.skip -= 1
        elif not self.skip and tag == "p":
            self.finish()

    def handle_data(self, data):
        if not self.skip and self.parts is not None:
            self.parts.append(data)


def main(action, source, argument):
    if action == "backup":
        # The read-only connection sees committed WAL transactions as well.
        with sqlite3.connect(Path(source).as_uri() + "?mode=ro", uri=True) as src:
            with sqlite3.connect(argument) as dst:
                src.backup(dst)
                # The exported snapshot must open read-only without WAL sidecars.
                dst.execute("PRAGMA journal_mode=DELETE")
        return
    if action != "paragraph":
        raise ValueError("Unknown adapter")
    parser = Paragraphs()
    with open(source, encoding="utf-8-sig") as document:
        for chunk in iter(lambda: document.read(65536), ""):
            parser.feed(chunk)
    parser.close()
    parser.finish()
    index = int(argument) - 1
    if 0 <= index < len(parser.items):
        print(parser.items[index])


if __name__ == "__main__":
    try:
        main(*sys.argv[1:])
    except (OSError, ValueError, sqlite3.Error) as error:
        sys.exit(str(error))
