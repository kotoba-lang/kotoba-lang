#!/usr/bin/env python3
"""Check and run the native typed tests under native/ (KOTOBA-1017).

Hosted CI tooling (AGENTS.md, JUN-974). It fetches the inputs pinned in
native/native.json (amu's macOS CLI and the libraries the sources require),
verifies every sha256, writes a KSL2 lock per test with scripts/native_lock.py,
then asks amu to `check` and `run` it. A test's `main` returns its failure
count. Every verdict is amu's; nothing falls back to the oracle under oracle/.

  native_check.py --work DIR            fetch the pinned inputs into DIR
  native_check.py --work DIR --amu-dir D  use an existing amu tree D instead
"""
import argparse
import hashlib
import json
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]


def fetch(repo, rev, path, expected, target):
    url = f'https://raw.githubusercontent.com/{repo}/{rev}/{path}'
    with urllib.request.urlopen(url, timeout=120) as response:
        data = response.read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != expected:
        raise SystemExit(f'digest mismatch for {url}: {digest}')
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_bytes(data)


def annotate(level, title, message):
    message = message.replace('%', '%25').replace('\r', '%0D').replace('\n', '%0A')
    print(f'::{level} title={title}::{message}', flush=True)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--work', type=Path, required=True)
    p.add_argument('--amu-dir', type=Path)
    a = p.parse_args()
    spec = json.loads((ROOT / 'native/native.json').read_text())
    work = a.work.resolve()
    work.mkdir(parents=True, exist_ok=True)
    amu = spec['amu']
    if a.amu_dir:
        cli_dir = a.amu_dir.resolve() / amu['dir']
    else:
        cli_dir = work / 'amu' / amu['dir']
        for name, digest in amu['files'].items():
            fetch(amu['repo'], amu['revision'], f"{amu['dir']}/{name}", digest, cli_dir / name)
        for name in amu['files']:
            if name.endswith('.macho'):
                (cli_dir / name).chmod(0o755)
    for name, digest in amu['files'].items():
        if hashlib.sha256((cli_dir / name).read_bytes()).hexdigest() != digest:
            raise SystemExit(f'amu input {name} does not match native/native.json')
    cli = cli_dir / amu['cli']
    roots = [ROOT / 'native/src', ROOT / 'native/test']
    for lib in spec['libraries']:
        lib_root = work / 'lib' / lib['repo'].replace('/', '_') / lib['revision'] / lib['root']
        for rel, digest in lib['files'].items():
            target = lib_root / rel
            if not target.is_file() or hashlib.sha256(target.read_bytes()).hexdigest() != digest:
                fetch(lib['repo'], lib['revision'], f"{lib['root']}/{rel}", digest, target)
        roots.append(lib_root)
    failed = 0
    results = []
    for test in spec['tests']:
        entry = ROOT / test
        name = Path(test).stem
        lock = work / f'{name}.ksl'
        subprocess.run([sys.executable, '-I', str(ROOT / 'scripts/native_lock.py'), str(entry),
                        *[x for r in roots for x in ('--root', str(r))], '--out', str(lock)],
                       check=True)
        check = subprocess.run([str(cli), 'check', str(entry), '--source-lock', str(lock)],
                               capture_output=True, text=True, timeout=900)
        check_text = (check.stdout + check.stderr).strip()
        run_text = ''
        if check_text == 'ok':
            run = subprocess.run([str(cli), 'run', str(entry), '--source-lock', str(lock)],
                                 capture_output=True, text=True, timeout=900)
            run_text = (run.stdout + run.stderr).strip()
        ok = check_text == 'ok' and run_text == '0'
        failed += 0 if ok else 1
        annotate('notice' if ok else 'error', f'native {name}',
                 f'check: {check_text[:600]} | run (failure count): {run_text[:300]}')
        results.append(dict(test=test, check=check_text, run=run_text, ok=ok))
    (work / 'summary.json').write_text(json.dumps(dict(amu=amu['revision'], results=results),
                                                  indent=2) + '\n')
    print(json.dumps(results, indent=2))
    return 1 if failed else 0


if __name__ == '__main__':
    sys.exit(main())
