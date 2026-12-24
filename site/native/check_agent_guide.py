"""Check the AI agent guide assets and executable examples (KOTOBA-1074).

Stdlib only. Checks:
1. site/assets/llms-full.txt equals llms.txt (trailing newlines stripped) + "\\n\\n---\\n\\n" + agent-quickstart.md.
2. Every ```kotoba block in site/assets/agent-quickstart.md runs with `amu run` and matches the following ```text block exactly; counts match.
3. bench/agent-guide/run.py --score programs/new-guide passes 10/10 on both tasks/set-a.json and tasks/set-b.json.
4. The version written as `V=v...` in site/assets/agent-quickstart.md matches `amu --version`.
"""
import argparse
import hashlib
import re
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def sha256_file(path: Path) -> str:
    h = hashlib.sha256()
    with path.open("rb") as f:
        for chunk in iter(lambda: f.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


def check_llms_full(assets: Path) -> list[str]:
    errors: list[str] = []
    llms = (assets / "llms.txt").read_text(encoding="utf-8")
    qs = (assets / "agent-quickstart.md").read_text(encoding="utf-8")
    full = (assets / "llms-full.txt").read_text(encoding="utf-8")
    expected = llms.rstrip("\n") + "\n\n---\n\n" + qs
    if full != expected:
        errors.append(
            f"llms-full.txt mismatch: got {len(full)} chars, expected {len(expected)} chars"
        )
    else:
        print(f"OK llms-full.txt matches concat rule ({len(full)} chars)")
    return errors


def check_quickstart_examples(qs_path: Path, amu: str) -> list[str]:
    errors: list[str] = []
    text = qs_path.read_text(encoding="utf-8")
    pairs = re.findall(r"```kotoba\n(.*?)```\s*```text\n(.*?)```", text, re.S)
    total = len(re.findall(r"```kotoba\n", text))
    print(f"quickstart programs: {total}, with output block: {len(pairs)}")
    if total != len(pairs):
        errors.append(f"kotoba block count {total} != paired text output count {len(pairs)}")
    with tempfile.TemporaryDirectory(prefix="k1074-doc-") as tmp:
        for idx, (src, expected) in enumerate(pairs, 1):
            f = Path(tmp) / f"ex{idx}.kotoba"
            f.write_text(src, encoding="utf-8")
            proc = subprocess.run(
                [amu, "run", str(f)],
                capture_output=True,
                text=True,
                errors="replace",
                timeout=60,
            )
            label = src.split()[1] if len(src.split()) > 1 else f"#{idx}"
            if proc.returncode != 0 or proc.stdout != expected:
                errors.append(
                    f"example {idx} ({label}) mismatch: rc={proc.returncode} "
                    f"stdout={proc.stdout[:200]!r} expected={expected[:200]!r} stderr={proc.stderr[:200]!r}"
                )
                print(f"BAD {label}")
            else:
                print(f"ok  {label}")
    return errors


def check_bench(bench_dir: Path, amu: str) -> list[str]:
    errors: list[str] = []
    run_py = bench_dir / "run.py"
    score_dir = bench_dir / "programs" / "new-guide"
    for name in ("set-a.json", "set-b.json"):
        tasks = bench_dir / "tasks" / name
        proc = subprocess.run(
            [sys.executable, str(run_py), "--score", str(score_dir), "--tasks", str(tasks), "--amu", amu],
            capture_output=True,
            text=True,
            errors="replace",
            timeout=180,
        )
        print(f"=== bench {name} ===")
        print(proc.stdout.rstrip())
        if proc.returncode != 0 or "correct: 10 of 10" not in proc.stdout:
            errors.append(f"bench {name} failed (rc={proc.returncode}): {proc.stderr[:300]}")
    return errors


def check_version(qs_path: Path, amu: str) -> list[str]:
    errors: list[str] = []
    text = qs_path.read_text(encoding="utf-8")
    m = re.search(r"^V=(v\S+)$", text, re.M)
    if not m:
        return ["missing V=v... line in agent-quickstart.md"]
    doc_ver = m.group(1)
    proc = subprocess.run([amu, "--version"], capture_output=True, text=True, errors="replace", timeout=30)
    out = (proc.stdout + "\n" + proc.stderr).strip()
    if proc.returncode != 0:
        return [f"amu --version failed (rc={proc.returncode}): {out[:200]}"]
    ver_bare = doc_ver.lstrip("v")
    if doc_ver not in out and ver_bare not in out:
        errors.append(f"version mismatch: guide has {doc_ver!r}, amu --version printed {out!r}")
    else:
        print(f"OK version match: guide={doc_ver}, amu={out.splitlines()[0]}")
    return errors


def download_amu(url: str, expected_sha: str, dest_dir: Path) -> Path:
    archive = dest_dir / Path(url).name
    urllib.request.urlretrieve(url, archive)
    actual = sha256_file(archive)
    if actual != expected_sha:
        raise ValueError(f"amu archive sha256 mismatch: got {actual}, expected {expected_sha}")
    with tarfile.open(archive, "r:gz") as tf:
        tf.extractall(dest_dir)
    candidates = [p for p in dest_dir.rglob("amu") if p.is_file()]
    if len(candidates) != 1:
        raise ValueError(f"expected single amu binary in archive, got {candidates}")
    candidates[0].chmod(0o755)
    return candidates[0]


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--assets", type=Path, default=ROOT / "site/assets")
    p.add_argument("--bench", type=Path, default=ROOT / "bench/agent-guide")
    p.add_argument("--amu", help="Path to an existing amu executable")
    p.add_argument("--amu-url", help="Release tarball URL for amu")
    p.add_argument("--amu-sha256", help="Expected SHA-256 of the --amu-url tarball")
    p.add_argument("--concat-only", action="store_true", help="Only verify llms-full.txt concatenation rule")
    args = p.parse_args()

    errors = check_llms_full(args.assets)
    if args.concat_only:
        for e in errors:
            print("ERROR:", e, file=sys.stderr)
        return 1 if errors else 0

    if args.amu_url:
        if not args.amu_sha256:
            p.error("--amu-sha256 is required with --amu-url")
        with tempfile.TemporaryDirectory(prefix="k1074-amu-") as tmp:
            amu_bin = str(download_amu(args.amu_url, args.amu_sha256, Path(tmp)))
            qs = args.assets / "agent-quickstart.md"
            errors += check_version(qs, amu_bin)
            errors += check_quickstart_examples(qs, amu_bin)
            errors += check_bench(args.bench, amu_bin)
    elif args.amu:
        qs = args.assets / "agent-quickstart.md"
        errors += check_version(qs, args.amu)
        errors += check_quickstart_examples(qs, args.amu)
        errors += check_bench(args.bench, args.amu)
    else:
        p.error("pass --amu, --amu-url + --amu-sha256, or --concat-only")

    for e in errors:
        print("ERROR:", e, file=sys.stderr)
    if not errors:
        print("PASS_AGENT_GUIDE")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
