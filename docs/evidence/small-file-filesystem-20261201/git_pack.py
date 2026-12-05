"""Measure Git pack creation and verified blob reads from a POSIX baseline."""
import argparse
import hashlib
import json
from pathlib import Path
import random
import subprocess

from posix_tree import measure, paths_for, payload


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("packed", type=Path)
    parser.add_argument("--count", type=int, default=100_000)
    parser.add_argument("--repeats", type=int, default=5)
    args = parser.parse_args()
    source = args.source.resolve()
    packed = args.packed.resolve()
    source_git = ["git", "-C", str(source)]
    packed_git = ["git", "--git-dir", str(packed)]
    subprocess.run(["git", "init", "--bare", "-q", str(packed)], check=True)
    tree = subprocess.check_output([*source_git, "ls-tree", "-rz", "HEAD"])
    objects = {}
    for entry in tree.rstrip(b"\0").split(b"\0"):
        metadata, path = entry.split(b"\t", 1)
        objects[path.decode()] = metadata.split()[2]

    def build():
        subprocess.run(
            [*source_git, "pack-objects", "--threads=1", "--revs",
             str(packed / "objects/pack/pack")],
            input=b"HEAD\n", stdout=subprocess.PIPE, check=True
        )

    results = {"build_from_git_objects": measure(build, 1)}
    subprocess.run([*packed_git, "fsck", "--no-reflogs", "--no-dangling",
                    subprocess.check_output([*source_git, "rev-parse", "HEAD"]).decode().strip()],
                   stdout=subprocess.PIPE, check=True)
    paths = paths_for(args.count)
    if len(objects) != len(paths):
        raise ValueError("wrong Git tree file count")
    selected = random.Random(1008).sample(paths, min(1000, len(paths)))

    def prepare_read(path_list):
        requests = b"".join(objects[path.as_posix()] + b"\n" for path in path_list)
        expected = hashlib.sha256()
        for path in path_list:
            expected.update(payload(path))
        return requests, expected.digest()

    def read(case):
        requests, expected = case
        digest = hashlib.sha256()
        with subprocess.Popen([*packed_git, "cat-file", "--batch"], stdin=subprocess.PIPE,
                              stdout=subprocess.PIPE) as reader:
            # Feed requests from a separate thread so pipe backpressure remains bounded.
            from concurrent.futures import ThreadPoolExecutor
            with ThreadPoolExecutor(max_workers=1) as feeder:
                def send():
                    with reader.stdin:
                        reader.stdin.write(requests)

                future = feeder.submit(send)
                for object_id in requests.splitlines():
                    output_id, kind, length = reader.stdout.readline().split()
                    if (output_id, kind, length) != (object_id, b"blob", b"1024"):
                        raise ValueError("unexpected batch response")
                    digest.update(reader.stdout.read(1024))
                    if reader.stdout.read(1) != b"\n":
                        raise ValueError("invalid batch framing")
                future.result()
            if reader.wait() or digest.digest() != expected:
                raise ValueError("Git pack digest mismatch")

    for name, path_list in [("read_all_sha256", paths), ("read_1000_random_sha256", selected)]:
        case = prepare_read(path_list)
        read(case)
        results[name] = measure(lambda: read(case), args.repeats)
    sizes = {path.suffix: path.stat().st_size for path in (packed / "objects/pack").glob("pack-*")}
    print(json.dumps({"count": args.count, "pack_bytes": sizes, "results": results}, indent=2))


if __name__ == "__main__":
    main()
