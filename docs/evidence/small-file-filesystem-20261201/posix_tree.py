"""One-shot reference benchmark for POSIX development trees."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import random
import statistics
import subprocess
import time


def paths_for(count):
    return [Path(f"pkg{i // 500:04d}/f{i:06d}.txt") for i in range(count)]


def payload(path):
    return (f"dependency record {path.as_posix()}\n".encode() * 40)[:1024]


def prepare(root, paths):
    root.mkdir()
    for parent in sorted({path.parent for path in paths}):
        (root / parent).mkdir()
    for path in paths:
        (root / path).write_bytes(payload(path))


def tree_digest(root, paths):
    digest = hashlib.sha256()
    for path in paths:
        digest.update((root / path).read_bytes())
    return digest.hexdigest()


def measure(action, repeats):
    samples = []
    for _ in range(repeats):
        start = time.perf_counter_ns()
        action()
        samples.append((time.perf_counter_ns() - start) / 1e6)
    return {"samples_ms": samples, "median_ms": statistics.median(samples)}


def write_batch(root, paths, durable):
    for path in paths:
        with (root / path).open("r+b") as output:
            output.write(b"changed at benchmark\n")
            if durable:
                output.flush()
                os.fsync(output.fileno())


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("root", type=Path)
    parser.add_argument("--count", type=int, default=100_000)
    parser.add_argument("--repeats", type=int, default=5)
    parser.add_argument("--prepare", action="store_true")
    parser.add_argument("--git", action="store_true")
    args = parser.parse_args()
    root = args.root.resolve()
    paths = paths_for(args.count)
    selected = random.Random(1008).sample(paths, min(1000, len(paths)))
    results = {}
    if args.prepare:
        results["create"] = measure(lambda: prepare(root, paths), 1)
    expected = hashlib.sha256()
    for path in paths:
        expected.update(payload(path))
    before = tree_digest(root, paths)
    if before != expected.hexdigest():
        raise ValueError("corpus digest mismatch")

    apple_double_files = 0

    def walk_stat():
        nonlocal apple_double_files
        count = 0
        sidecars = 0
        for folder, dirs, files in os.walk(root):
            if ".git" in dirs:
                dirs.remove(".git")
            for name in files:
                os.stat(os.path.join(folder, name))
                if name.startswith("._"):
                    sidecars += 1
                else:
                    count += 1
        apple_double_files = sidecars
        if count != len(paths):
            raise ValueError("wrong file count")

    results["walk_stat"] = measure(walk_stat, args.repeats)
    results["read_all_sha256"] = measure(lambda: tree_digest(root, paths), args.repeats)
    results["read_1000_random_sha256"] = measure(
        lambda: tree_digest(root, selected), args.repeats
    )
    if args.git:
        def git(*arguments):
            return subprocess.check_output(["git", "-C", str(root), *arguments])

        git("init", "-q")
        with (root / ".git/info/exclude").open("a") as excludes:
            excludes.write("\n._*\n")
        git("add", ".")
        git("-c", "user.name=Benchmark", "-c", "user.email=bench@example.invalid",
            "commit", "-qm", "baseline")
        results["git_status_clean"] = measure(
            lambda: git("status", "--porcelain"), args.repeats
        )
        results["overwrite_1000_buffered"] = measure(
            lambda: write_batch(root, selected, False), args.repeats
        )
        results["overwrite_1000_fsync"] = measure(
            lambda: write_batch(root, selected, True), args.repeats
        )
        if len(git("status", "--porcelain").splitlines()) != len(selected):
            raise ValueError("wrong Git change count")
        results["git_status_changed"] = measure(
            lambda: git("status", "--porcelain"), args.repeats
        )
    print(json.dumps({"count": args.count, "corpus_sha256": before,
                      "apple_double_files": apple_double_files, "results": results},
                     indent=2))


if __name__ == "__main__":
    main()
