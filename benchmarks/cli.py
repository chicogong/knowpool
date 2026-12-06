"""End-to-end KnowPool CLI timings. Use --cli /path/to/knowpool --out results.json."""

import argparse
import datetime
import hashlib
import json
import os
import pathlib
import platform
import statistics
import subprocess
import tempfile
import time
import uuid
from collections import Counter

parser = argparse.ArgumentParser()
parser.add_argument("--cli", required=True, type=pathlib.Path)
parser.add_argument("--out", required=True, type=pathlib.Path)
parser.add_argument("--trials", type=int, default=5)
parser.add_argument("--sizes", type=int, nargs="+", default=[100, 500, 1000])
parser.add_argument(
    "--compare-cli",
    type=pathlib.Path,
    help="Check the second CLI against the first on identical team vaults and time its reads",
)
parser.add_argument(
    "--interleave",
    action="store_true",
    help="With --compare-cli, time both versions on the same commit in alternating order",
)
args = parser.parse_args()
if args.trials < 1 or min(args.sizes) < 1:
    parser.error("trials and sizes must be positive")
if args.interleave and not args.compare_cli:
    parser.error("--interleave requires --compare-cli")
cli = args.cli.resolve()
env = dict(
    os.environ,
    GIT_CONFIG_NOSYSTEM="1",
    GIT_CONFIG_GLOBAL=os.devnull,
    GIT_AUTHOR_NAME="KnowPool benchmark",
    GIT_AUTHOR_EMAIL="benchmark@localhost",
    GIT_COMMITTER_NAME="KnowPool benchmark",
    GIT_COMMITTER_EMAIL="benchmark@localhost",
)
rows = []
profiles = []
version = subprocess.check_output([str(cli), "--version"], text=True).strip()
meta = {
    "version": version,
    "host": platform.platform(),
    "arch": platform.machine(),
    "node": subprocess.check_output(["node", "--version"], text=True).strip(),
    "git": subprocess.check_output(["git", "--version"], text=True).strip(),
    "trials": args.trials,
    "sizes": args.sizes,
    "clock": "wall time includes fresh CLI and Git child processes",
    "created": datetime.datetime.now().astimezone().isoformat(timespec="seconds"),
}


def flush():
    args.out.write_text(
        json.dumps(
            {"environment": meta, "metrics": rows, "gitProfiles": profiles},
            ensure_ascii=False,
            indent=2,
        )
        + "\n"
    )


def run(argv, extra=None):
    result = subprocess.run(
        [str(a) for a in argv],
        env={**env, **(extra or {})},
        capture_output=True,
        text=True,
        check=False,
    )
    if result.returncode:
        raise RuntimeError(f"{argv[:4]} ({result.returncode}): {result.stderr[:800]}")
    return result.stdout


def call(where, *argv, extra=None, binary=cli):
    return json.loads(run([binary, "--vault", where, *argv], extra))


def git(where, *argv):
    return run(["git", "-C", where, *argv]).strip()


def measure(label, shape, setup, check, binary=cli):
    # setup creates any independent input (clone or destination) outside the stopwatch.
    elapsed = []
    for i in range(args.trials + 1):
        where, argv = setup(i)
        start = time.perf_counter()
        result = call(where, *argv, binary=binary)
        seconds = time.perf_counter() - start
        assert check(result), (label, shape, result)
        if i:
            elapsed.append(round(seconds * 1000, 2))
    record_times(label, shape, elapsed)


def record_times(label, shape, elapsed):
    rows.append(
        {
            "metric": label,
            "shape": shape,
            "samplesMs": elapsed,
            "medianMs": round(statistics.median(elapsed), 2),
            "minMs": min(elapsed),
            "maxMs": max(elapsed),
        }
    )
    flush()
    print(label, shape, rows[-1]["medianMs"], flush=True)


def fixed(where, *argv):
    return lambda _i: (where, argv)


def profile(where, argv, label, shape, root, binary=cli):
    trace = root / ("trace-" + uuid.uuid4().hex)
    call(where, *argv, extra={"GIT_TRACE2_EVENT": str(trace)}, binary=binary)
    commands = Counter()
    for line in trace.read_text().splitlines():
        e = json.loads(line)
        if e.get("event") == "cmd_name":
            commands[e["name"]] += 1
    profiles.append(
        {
            "metric": label,
            "shape": shape,
            "processes": sum(commands.values()),
            "commands": dict(commands),
        }
    )
    trace.unlink()
    flush()


def make_notes(root, mode, count):
    root.mkdir()
    vault = root / "vault"
    call(vault, "init", "--mode", mode)
    call(vault, "commit", "--message", "Initialize fixture")
    if mode == "team":
        git(vault, "switch", "-c", "knowledge/fixture")
    source = root / "evidence.txt"
    source.write_text("synthetic source\n450 milliseconds\n")
    m = call(vault, "source", "add", source)
    body = root / "body.md"
    body.write_text("KnowPool fixture. One experiment reports 450 milliseconds.\n")
    draft = call(
        vault,
        "draft",
        "create",
        "--title",
        "Fixture title",
        "--tag",
        "latency",
        "--body-file",
        body,
        "--source",
        m["id"],
        "--at",
        "line:2",
    )
    call(vault, "approve", draft["draft"], "--digest", draft["digest"])
    note_dir = vault / "knowledge"
    template = (note_dir / (draft["note"] + ".md")).read_text()
    (note_dir / (draft["note"] + ".md")).unlink()
    first = None
    for i in range(count):
        nid = "note_" + str(uuid.uuid5(uuid.NAMESPACE_URL, "knowpool-example-" + str(i)))
        if i == 0:
            first = nid
        (note_dir / (nid + ".md")).write_text(
            template.replace(draft["note"], nid).replace(
                "Fixture title", "测试条目-" + str(i).zfill(6)
            )
        )
    result = call(vault, "verify")
    assert result["notes"] == count and result["sources"] == 1
    call(vault, "commit", "--message", "Record synthetic notes")
    if mode == "team":
        git(vault, "switch", "main")
        git(vault, "merge", "--ff-only", "knowledge/fixture")
    return vault, first


def reader_suite(root):
    for count in args.sizes:
        for mode in ["personal", "team"]:
            v, nid = make_notes(root / (mode + "-" + str(count)), mode, count)
            shape = {"mode": mode, "notes": count, "uniqueSourceObjects": 1}
            term = "测试条目-000000"
            for label, argv, check in [
                (
                    "search",
                    ("search", term),
                    lambda r, nid=nid: len(r["matches"]) == 1 and r["matches"][0]["id"] == nid,
                ),
                ("show", ("show", nid), lambda r, nid=nid: r["note"]["id"] == nid),
            ]:
                measure(label, shape, fixed(v, *argv), check)
                if count == max(args.sizes):
                    profile(v, argv, label, shape, root)
            if mode == "personal":
                measure(
                    "verify",
                    shape,
                    fixed(v, "verify"),
                    lambda r, count=count: r["notes"] == count and r["verified"],
                )
                measure(
                    "export",
                    shape,
                    lambda i, v=v: (v, ("export", "--out", v.parent / ("export-" + str(i)))),
                    lambda r, count=count: r["notes"] == count and r["sources"] == 1,
                )


def history_suite(root):
    v, nid = make_notes(root / "history", "personal", 100)
    bare = root / "history.git"
    store = root / "history-store"
    store.mkdir()
    run(["git", "init", "--bare", "-b", "main", bare])
    git(v, "remote", "add", "origin", str(bare))
    sync = ("sync", "--remote", "origin", "--store", store)
    for commits in [2, 20, 60]:
        file = v / "knowledge" / (nid + ".md")
        while int(git(v, "rev-list", "--count", "HEAD")) < commits:
            with file.open("a") as fp:
                fp.write("\nrevision\n")
            git(v, "commit", "-qam", "Revise one note")
        head = git(v, "rev-parse", "HEAD")
        call(v, *sync)
        shape = {"mode": "personal", "notes": 100, "commits": commits, "uniqueSourceObjects": 1}
        measure(
            "unchanged-sync",
            shape,
            fixed(v, *sync),
            lambda r, head=head: (
                r["commit"] == head and r["verifiedObjects"] == 1 and r["state"] == "synced-local"
            ),
        )
        profile(v, sync, "unchanged-sync", shape, root)


def object_suite(root):
    for mib in [1, 64]:
        block = (b"k" * 127 + b"\n") * 8192
        file = root / ("evidence-" + str(mib) + ".txt")
        with file.open("wb") as f:
            for _ in range(mib):
                f.write(block)
        v = root / ("bytes-vault-" + str(mib))
        call(v, "init")
        src = call(v, "source", "add", file)
        assert src["size"] == mib * 1024 * 1024
        call(v, "commit", "--message", "Record source")
        shape = {"MiB": mib, "files": 1}
        measure(
            "read-first-line",
            shape,
            fixed(v, "source", "read", src["id"], "--at", "line:1"),
            lambda r: r["text"] == "k" * 127,
        )
        measure(
            "verify-bytes", shape, fixed(v, "verify"), lambda r: r["verified"] and r["sources"] == 1
        )
        store = root / ("store-" + str(mib))
        store.mkdir()
        bare = root / ("bytes-" + str(mib) + ".git")
        run(["git", "init", "--bare", "-b", "main", bare])
        git(v, "remote", "add", "origin", str(bare))
        call(v, "sync", "--remote", "origin", "--store", store)

        def cold(i, mib=mib, bare=bare, store=store):
            fresh = root / ("reader-" + str(mib) + "-" + str(i))
            git(root, "clone", "--quiet", str(bare), str(fresh))
            assert not (fresh / ".knowpool/objects").exists()
            return fresh, ("restore", "--store", store)

        measure("empty-cache-restore", shape, cold, lambda r: r["verified"] and r["sources"] == 1)
        lastly = root / ("reader-" + str(mib) + "-" + str(args.trials))
        target = root / ("returned-" + str(mib) + ".txt")
        call(lastly, "source", "get", src["id"], "--out", target)
        dig = hashlib.sha256()
        with target.open("rb") as f:
            for b in iter(lambda: f.read(1024 * 1024), b""):
                dig.update(b)
        assert target.stat().st_size == src["size"] and dig.hexdigest() == src["sha256"]


def compare_reads(root):
    candidate = args.compare_cli.resolve()
    meta["comparison"] = (
        "Same team commit. One warm-up per CLI; alternating baseline/candidate order; complete JSON equality."
        if args.interleave
        else "Both binaries read the same team commit; latency samples are for the candidate."
    )
    meta["candidateVersion"] = run([candidate, "--version"]).strip()
    for count in args.sizes:
        v, nid = make_notes(root / ("team-" + str(count)), "team", count)
        shape = {"mode": "team", "notes": count, "uniqueSourceObjects": 1}
        for metric, argv in [("search", ("search", "测试条目-000000")), ("show", ("show", nid))]:
            expected = call(v, *argv)
            if args.interleave:
                assert call(v, *argv, binary=candidate) == expected
                binaries = [("baseline", cli), ("candidate", candidate)]
                samples = {role: [] for role, _ in binaries}
                for iteration in range(args.trials):
                    order = binaries if iteration % 2 == 0 else reversed(binaries)
                    for role, binary in order:
                        start = time.perf_counter()
                        actual = call(v, *argv, binary=binary)
                        elapsed = (time.perf_counter() - start) * 1000
                        assert actual == expected
                        samples[role].append(round(elapsed, 2))
                for role, timings in samples.items():
                    record_times(metric, dict(shape, implementation=role), timings)
            else:
                measure(
                    metric,
                    shape,
                    fixed(v, *argv),
                    lambda result, expected=expected: result == expected,
                    binary=candidate,
                )
            if count == max(args.sizes):
                profile(v, argv, metric, shape, root, binary=candidate)


with tempfile.TemporaryDirectory(prefix="knowpool-product-benchmark-") as tmp:
    root = pathlib.Path(tmp).resolve()
    env["KNOWPOOL_CONFIG_DIR"] = str(root / "isolated-config")
    if args.compare_cli:
        compare_reads(root)
    else:
        reader_suite(root)
        history_suite(root)
        object_suite(root)
