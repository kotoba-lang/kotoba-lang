"""Check the guide for coding agents and the programs of the articles (KOTOBA-1074, KOTOBA-1087).

Stdlib only. Checks:
1. site/assets/llms-full.txt equals llms.txt (trailing newlines stripped) + "\\n\\n---\\n\\n" + agent-quickstart.md.
2. Every ```kotoba block in site/assets/agent-quickstart.md runs with `amu run` and prints the following ```text block exactly.
   Several ```kotoba blocks before one ```text block are the files of one program; the last ```sh block is its command.
3. The article about the release (ARTICLES): every ```text block repeats, for each line `$ amu ...`, what that command prints.
4. bench/agent-guide/run.py --score programs/new-guide passes 10/10 on both tasks/set-a.json and tasks/set-b.json.
5. The version written as `V=v...` in site/assets/agent-quickstart.md is the one that `amu --version` prints.
"""
import argparse
import codecs
import hashlib
import re
import shutil
import subprocess
import sys
import tarfile
import tempfile
import urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ARTICLES = ("preview-4.en.md", "preview-4.ja.md")  # written for the release in site/amu-release.edn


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


def groups(text: str) -> list[tuple[list[str], list[str], str]]:
    """[(files, commands, output)]: the blocks up to each ```text block that follows a ```kotoba block."""
    out, files, commands = [], [], []
    for kind, body in re.findall(r"^```([a-z]+)\n(.*?)^```$", text, re.S | re.M):
        if kind == "kotoba":
            files.append(body)
        elif kind == "sh":
            commands = body.strip().splitlines()
        elif kind == "text" and files:
            out.append((files, commands, body))
            files = []
        if kind != "sh":
            commands = []
    if files:
        raise ValueError(f"program without its output: {files[0][:60]!r}")
    return out


def namespace(source: str) -> str:
    return re.match(r"\(ns ([a-z0-9.-]+)", source).group(1)


def run_transcript(files: list[str], transcript: str, amu: str):
    """Run the commands of `$ [printf '...' | ]amu ...` (and `$ wasmtime ...`) lines beside the files; None, or what differs."""
    got = ""
    with tempfile.TemporaryDirectory(prefix="k1087-doc-") as tmp:
        for source in files:
            (Path(tmp) / (namespace(source) + ".kotoba")).write_text(source, encoding="utf-8")
        # Seed sample files referenced by --allow-read in the article transcripts (e.g. notes.txt).
        for read_name in re.findall(r"--allow-read\s+([A-Za-z0-9._-]+)", transcript):
            rp = Path(tmp) / read_name
            if not rp.exists():
                rp.write_text("hello\n", encoding="utf-8")
        for m in re.finditer(r"^\$ (?:printf '([^']*)' \| )?(amu|wasmtime) (.*)$", transcript, re.M):
            piped, tool, command = m.group(1), m.group(2), m.group(3)
            exe = amu if tool == "amu" else (shutil.which("wasmtime") or "wasmtime")
            stdin_bytes = codecs.decode(piped, "unicode_escape").encode("utf-8") if piped is not None else None
            proc = subprocess.run(
                [exe, *command.split()],
                cwd=tmp,
                input=stdin_bytes,
                stdin=subprocess.DEVNULL if stdin_bytes is None else None,
                stdout=subprocess.PIPE,
                stderr=subprocess.STDOUT,
                timeout=60,
            )
            # Linux prints technical lines before the sentence that says why a program stopped.
            lines = [x for x in proc.stdout.decode(errors="replace").splitlines(True) if not x.startswith("KEXE_")]
            prefix = f"printf '{piped}' | " if piped is not None else ""
            got += f"$ {prefix}{tool} {command}\n" + "".join(lines)
    return None if got == transcript else f"got {got[-600:]!r}, expected {transcript[-600:]!r}"


def check_programs(path: Path, amu: str) -> list[str]:
    text = path.read_text(encoding="utf-8")
    gaps = re.findall(r"<[A-Z][A-Z-]+>", text)
    errors = [f"{path.name}: gap to fill {gap}" for gap in gaps]
    examples = groups(text)
    if not examples:
        errors.append(f"{path.name}: no program found")
    def run(example):
        files, commands, output = example
        if not output.startswith("$ "):
            use_cmd = commands and re.match(r"^(?:printf '[^']*' \| )?amu ", commands[-1])
            command = commands[-1] if (len(files) > 1 or use_cmd) else f"amu run {namespace(files[-1])}.kotoba"
            output = f"$ {command}\n{output}"
        return run_transcript(files, output, amu)
    with ThreadPoolExecutor(4) as pool:
        problems = list(pool.map(run, examples))
    for (files, _, _), problem in zip(examples, problems):
        name = namespace(files[-1])
        print("BAD" if problem else "ok ", path.name, name)
        if problem:
            errors.append(f"{path.name}, program {name}: {problem}")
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


def released_archive(path: Path) -> tuple[str, str]:
    """URL and SHA-256 of the Linux archive in site/amu-release.edn."""
    m = re.search(r':linux-x86_64\s*\{[^{}]*?:url "([^"]+)"[^{}]*?:sha256 "([0-9a-f]{64})"', path.read_text(encoding="utf-8"))
    if not m:
        raise SystemExit(f"ERROR: {path} has no entry for x86_64-linux with a URL and a SHA-256")
    return m.group(1), m.group(2)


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
    p.add_argument("--amu-release", type=Path, help="site/amu-release.edn: download its x86_64-linux archive and check the SHA-256 before opening it")
    p.add_argument("--concat-only", action="store_true", help="Only verify llms-full.txt concatenation rule")
    args = p.parse_args()

    errors = check_llms_full(args.assets)
    if args.concat_only:
        for e in errors:
            print("ERROR:", e, file=sys.stderr)
        return 1 if errors else 0

    if not args.amu and not args.amu_release:
        p.error("pass --amu, --amu-release, or --concat-only")
    with tempfile.TemporaryDirectory(prefix="k1074-amu-") as tmp:
        amu = args.amu or str(download_amu(*released_archive(args.amu_release), Path(tmp)))
        guide = args.assets / "agent-quickstart.md"
        errors += check_version(guide, amu)
        for path in (guide, *(ROOT / "site/articles" / name for name in ARTICLES)):
            errors += check_programs(path, amu)
        errors += check_bench(args.bench, amu)

    for e in errors:
        print("ERROR:", e, file=sys.stderr)
    if not errors:
        print("PASS_AGENT_GUIDE")
    return 1 if errors else 0


if __name__ == "__main__":
    sys.exit(main())
