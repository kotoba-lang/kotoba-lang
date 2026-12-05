"""Run ripgrep and GNU Make through the ordinary POSIX interface."""
import argparse
import hashlib
import json
import statistics
import time
from pathlib import Path
import subprocess

from posix_tree import measure, paths_for


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("tree", type=Path)
    parser.add_argument("output", type=Path)
    parser.add_argument("--count", type=int, default=100_000)
    parser.add_argument("--repeats", type=int, default=5)
    parser.add_argument("--read-only", action="store_true")
    args = parser.parse_args()
    root = args.tree.resolve()
    output = args.output.resolve()
    output.mkdir()
    inputs = paths_for(args.count)

    def search():
        matches = subprocess.check_output(
            ["rg", "--no-config", "-l", "-F", "-g", "*.txt", "dependency record", "."],
            cwd=root,
        )
        if len(matches.splitlines()) != len(inputs):
            raise ValueError("search did not return every input file")

    results = {"rg_list_matches": measure(search, args.repeats)}
    groups = {}
    for path in inputs:
        groups.setdefault(path.parent.name, []).append(root / path)
    rules = ["all: " + " ".join(groups)]
    for group, paths in groups.items():
        rules.append(f"{group}: " + " ".join(map(str, paths)))
        rules.append("\t@cat $^ > $@")
    (output / "Makefile").write_text("\n".join(rules) + "\n")

    def build():
        subprocess.run(["make", "-j2"], cwd=output, stdout=subprocess.PIPE, check=True)

    def verify():
        expected = hashlib.sha256()
        actual = hashlib.sha256()
        for group, paths in groups.items():
            for path in paths:
                expected.update(path.read_bytes())
            actual.update((output / group).read_bytes())
        if expected.digest() != actual.digest():
            raise ValueError("Make output differs from its source")

    results["make_initial"] = measure(build, 1)
    verify()
    results["make_no_change"] = measure(build, args.repeats)
    if args.read_only:
        print(json.dumps(results, indent=2))
        return
    first = root / inputs[0]

    def edit_and_build():
        with first.open("r+b") as edited:
            value = edited.read(1)
            edited.seek(0)
            edited.write(b"A" if value == b"B" else b"B")
        build()

    # macOS ships GNU Make 3.81, which compares whole-second mtimes.
    # Wait outside the timer before each edit so it has an unambiguous newer mtime.
    incremental_samples = []
    for _ in range(args.repeats):
        last_build_second = int((output / first.parent.name).stat().st_mtime)
        next_second = last_build_second + 1
        while time.time() < next_second:
            time.sleep(0.01)
        incremental_samples.extend(measure(edit_and_build, 1)["samples_ms"])
    results["edit_and_make_incremental"] = {
        "samples_ms": incremental_samples,
        "median_ms": statistics.median(incremental_samples),
    }
    verify()
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
