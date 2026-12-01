"""Verify open-handle and directory-sync behavior on a caller-selected volume."""
import argparse
import json
import os
import platform
import plistlib
import statistics
import subprocess
import time
from pathlib import Path


def volume_type(folder):
    if platform.system() == "Darwin":
        mount = next(p for p in (folder, *folder.parents) if p.is_mount())
        info = subprocess.check_output(["diskutil", "info", "-plist", str(mount)])
        return plistlib.loads(info)["FilesystemType"]
    return subprocess.check_output(
        ["findmnt", "--noheadings", "--output", "FSTYPE", "--target", str(folder)],
        text=True,
    ).strip()


def verify_open_file(fd, expected_inode, content):
    assert os.fstat(fd).st_ino == expected_inode
    assert os.pread(fd, len(content), 0) == content


def measure(action, count):
    times = []
    for _ in range(5):
        start = time.perf_counter_ns()
        for _ in range(count):
            action()
        times.append((time.perf_counter_ns() - start) / 1e6)
    return {"samples_ms": times, "median_ms": statistics.median(times)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("volume", type=Path)
    parser.add_argument("scratch_name")
    parser.add_argument("--expect-fstype", required=True)
    parser.add_argument("--host-control", action="store_true")
    args = parser.parse_args()
    root = args.volume.resolve(strict=True)
    assert root.is_mount() or args.host_control, "mount root required for mounted trials"
    assert Path(args.scratch_name).name == args.scratch_name and args.scratch_name not in (".", "..")
    actual_type = volume_type(root)
    assert actual_type == args.expect_fstype, actual_type
    scratch = root / args.scratch_name
    scratch.mkdir()
    left, right = scratch / "left", scratch / "right"
    left.mkdir()
    right.mkdir()
    first, second = left / "test.bin", right / "test.bin"
    content = b"benchmark-file" * 73 + b"42"
    with first.open("xb+") as file:
        file.write(content)
        file.flush()
        os.fsync(file.fileno())
        fd = file.fileno()
        inode = os.fstat(fd).st_ino

        left_dir = os.open(left, os.O_RDONLY | os.O_DIRECTORY)
        right_dir = os.open(right, os.O_RDONLY | os.O_DIRECTORY)
        try:
            def rename_round(sync=False):
                for source, target, source_dir, target_dir in (
                    (first, second, left_dir, right_dir),
                    (second, first, right_dir, left_dir),
                ):
                    source.rename(target)
                    if sync:
                        os.fsync(source_dir)
                        os.fsync(target_dir)
                    assert not source.exists() and target.stat().st_ino == inode
                    verify_open_file(fd, inode, content)

            results = {
                "rename_open_handle_1000_round_trips": measure(rename_round, 1000),
                "rename_with_four_directory_fsyncs_100_round_trips": measure(
                    lambda: rename_round(sync=True), 100
                ),
            }
            os.link(first, second)
            assert second.stat().st_ino == inode and os.fstat(fd).st_nlink == 2
            first.unlink()
            assert os.fstat(fd).st_nlink == 1
            verify_open_file(fd, inode, content)
            second.unlink()
            assert os.fstat(fd).st_nlink == 0
            verify_open_file(fd, inode, content)
        finally:
            os.close(right_dir)
            os.close(left_dir)
    assert not first.exists() and not second.exists()
    print(json.dumps({"host": platform.platform(), "filesystem": actual_type,
                      "host_control": args.host_control, "verified_unlink_and_hard_link": True,
                      "results": results}, indent=2))


if __name__ == "__main__":
    main()
