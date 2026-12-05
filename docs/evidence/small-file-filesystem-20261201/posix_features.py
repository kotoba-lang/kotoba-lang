"""Record development-relevant filesystem semantics on an isolated volume."""
import argparse
import json
import os
from pathlib import Path
import stat


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("scratch", type=Path)
    args = parser.parse_args()
    root = args.scratch
    root.mkdir()
    target = root / "input.txt"
    target.write_bytes(b"baseline")
    results = {"alternate_case_resolves": (root / "INPUT.TXT").exists()}
    link = root / "alias.txt"
    try:
        link.symlink_to(target.name)
        results["symlink_readback"] = link.is_symlink() and link.read_bytes() == b"baseline"
    except OSError as error:
        results["symlink_errno"] = error.errno

    new_mode = 0o600
    try:
        target.chmod(new_mode)
        results["chmod_requested"] = new_mode
        results["chmod_readback"] = stat.S_IMODE(target.stat().st_mode)
    except OSError as error:
        results["chmod_errno"] = error.errno

    timestamp_ns = 1_790_000_000_123_456_789
    os.utime(target, ns=(timestamp_ns, timestamp_ns))
    results["mtime_rounding_ns"] = target.stat().st_mtime_ns - timestamp_ns

    replacement = root / "replacement.txt"
    replacement.write_bytes(b"replacement")
    replacement.replace(target)
    results["replace_readback"] = target.read_bytes() == b"replacement" and not replacement.exists()
    print(json.dumps(results, indent=2))


if __name__ == "__main__":
    main()
