<h1 align="center"><img src="docs/brand/knowpool.svg" width="52" height="52" alt="" /> KnowPool</h1>
<p align="center"><strong>Keep notes, citations and review history together in Git</strong></p>
<p align="center"><a href="README.md" lang="zh-CN">简体中文</a> · <strong>English</strong> &nbsp; | &nbsp; <a href="#install-and-set-up-a-vault">Install</a> · <a href="CHANGELOG.md">Changelog</a></p>

<p align="center">
  <a href="https://www.npmjs.com/package/knowpool?activeTab=versions"><img alt="npm alpha version" src="https://img.shields.io/npm/v/knowpool/alpha?label=npm%20alpha&amp;color=287265" /></a>
  <a href="https://github.com/chicogong/knowpool/actions/workflows/test.yml"><img alt="Tests on main" src="https://github.com/chicogong/knowpool/actions/workflows/test.yml/badge.svg?branch=main" /></a>
  <a href="package.json"><img alt="Requires Node.js 22 or later" src="https://img.shields.io/badge/Node.js-22%2B-356757" /></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/badge/license-MIT-536d82" /></a>
</p>

Three months after a speech pilot, someone asks why the team chose a 450 ms endpoint threshold. With KnowPool, you can find the decision, reopen the exact page or paragraph the team cited, and see how the decision changed. The same format works for personal research, project handovers and team decisions.

| When this happens | What KnowPool keeps |
| --- | --- |
| An AI summary quotes a number, but the report has since changed | A copy of the original, identified by its SHA-256 hash, with citations to a physical PDF page, a paragraph in a saved web page, or a line of text |
| A proposed edit looks like an accepted team decision | A draft with the proposed text and evidence. A person approves that version. Teams review diffs in pull requests and search their local merged `main` |
| You change AI tools or hand a project to someone else | Markdown notes and manifests in Git, originals in storage you control, a CLI that local agents can share, and an export you can open with ordinary tools |

![Archive the original, draft a note with a citation, review it against the source, then find the note and reopen its evidence.](docs/brand/workflow.svg)

In the sample report, paragraph 2 records the threshold and sample size. Paragraph 3 says the error rate has yet to be measured. A reviewer can approve the setup and leave the effect on accuracy as an open question. [Sample report (Chinese)](examples/review.html) · [Design decisions (Chinese)](docs/DESIGN.md) · [Seven architecture diagrams (Chinese)](docs/architecture/README.md) · [Offline atlas (PDF)](https://raw.githubusercontent.com/chicogong/knowpool/main/docs/architecture/knowpool-architecture.pdf)

## Install and set up a vault

Install Node.js 22 or later and Git. The public preview is on npm's `alpha` tag. Run these commands in a regular directory outside the product checkout.

```sh
npm install --global knowpool@alpha
knowpool doctor
knowpool setup --vault ./vault-personal
```

To reproduce the published release, install `knowpool@0.1.0-alpha.2`. The npm tarball and GitHub release asset were verified byte for byte. [npm version](https://www.npmjs.com/package/knowpool/v/0.1.0-alpha.2) · [GitHub release](https://github.com/chicogong/knowpool/releases/tag/v0.1.0-alpha.2)

`setup` creates an independent Git repository and installs the project-level Agent Skill. To join an existing vault, substitute its Git URL below.

```sh
knowpool setup --clone https://github.com/OWNER/VAULT.git --vault ./vault-team
```

Open the vault in an agent that can run local commands and load project skills. Try asking it to draft a note from paragraphs 2 and 3 of the pilot report, then show the proposed changes alongside the original text.

## Save a note and check its source

The following example runs in one macOS or Linux shell. It creates a temporary vault and needs only Node.js and Git.

```sh
cd "$(mktemp -d)"
kp() { knowpool --vault ./vault-personal "$@"; }
kp setup
printf '%s\n' 'Speech pilot review' 'The endpoint threshold was 450 ms.' > review.txt
kp source add ./review.txt > source.json
source_id=$(node -p 'require("./source.json").id')
kp source read "$source_id" --at line:2

printf '%s\n' 'The speech pilot used a 450 ms endpoint threshold.' > decision.md
kp draft create --title 'Speech pilot' --body-file decision.md \
  --source "$source_id" --at line:2 > draft.json
draft_id=$(node -p 'require("./draft.json").draft')
kp draft show "$draft_id" > preview.json
cat preview.json
```

Read the proposed `markdown` next to the source text in `evidence`. Once you agree, approve the digest of that exact draft in the same shell.

```sh
digest=$(node -p 'require("./preview.json").digest')
kp approve "$draft_id" --digest "$digest"
kp search 'endpoint threshold'
kp export --out ./knowledge-export
```

Open `knowledge-export/index.html` to browse the notes and originals. The export also includes Markdown and a CSV catalog. PDF links include the cited page, and filename collisions are disambiguated.

![Offline exported static reader with keyword and tag filtering, inline full-body preview, and direct citation links to original files.](docs/brand/export-reader.png)

To search across vaults, register the ones you want to include. Each group of results carries its own vault ID and revision.

```sh
knowpool vault register personal --vault ./vault-personal
knowpool vault list
knowpool search 'endpoint threshold' --all
```

## GitHub and Google Drive

Git tracks the notes, source manifests and review history. The vault owner controls the original files. This example assumes a configured Git identity, an `origin` remote and an authorized rclone remote named `gdrive:`.

```sh
knowpool commit --vault ./vault-personal --message "Record the pilot decision"
knowpool sync --vault ./vault-personal --remote origin --cloud gdrive:KnowPool
knowpool setup --clone https://github.com/OWNER/VAULT.git --vault ./vault-on-laptop
knowpool restore --vault ./vault-on-laptop --cloud gdrive:KnowPool
knowpool pull --vault ./vault-on-laptop --remote origin --cloud gdrive:KnowPool
```

`sync` pins the commit, walks reachable history, and reads back each required original to verify its hash and size before pushing. `pull` restores the target commit's originals before fast-forwarding. For a directory-backed object store, use `--store DIR`. A local bare Git repository can be selected with `--git-dir BARE`.

Team contributors edit, approve and commit on a `knowledge/<topic>` branch. After syncing, run `knowpool pr create --title "Update the pilot decision" --body-file ./pr.md` with an authenticated GitHub CLI. The repository owner manages membership and review rules. After merging, update the reader's local `main` to see the accepted revision.

**Team pilot status.** On December 6, 2026, all three sample originals downloaded independently from Google Drive matched the expected bytes, and a directory-backed restore recovered every citation. A cold restore through rclone still encountered path lookup and quota errors. Test the direct restore with your team account and a second device before adopting it. [Acceptance results and benchmarks (Chinese)](docs/ROADMAP.md)

## Run the tests and demo

```sh
git clone https://github.com/chicogong/knowpool.git
cd knowpool
npm ci --offline --ignore-scripts
npm test
npm run demo
```

The demo archives the sample web page, reviews a draft, restores it in a second checkout and compares the recovered original byte for byte. The core CLI has zero third-party npm runtime dependencies. The optional adapters use Python 3 for HTML and SQLite, Poppler's `pdftotext` for PDF pages, rclone for cloud transfers, and `gh` for pull requests. Run `knowpool doctor` to check availability.

- [Changelog and commit history](CHANGELOG.md)
- [Product design (Chinese)](docs/DESIGN.md)
- [Proposed knowledge model (Chinese)](docs/KNOWLEDGE-MODEL.md)
- [Data protocol and recovery (Chinese)](docs/PROTOCOL.md)
- [Roadmap and acceptance criteria (Chinese)](docs/ROADMAP.md)
- [Project naming (Chinese)](docs/NAMING.md)
- [Agent Skill](skills/knowpool/SKILL.md) · [MIT license](LICENSE)
