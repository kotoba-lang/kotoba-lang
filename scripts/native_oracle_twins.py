#!/usr/bin/env python3
"""Native twins of the oracle reference implementations (KOTOBA-1017).

Hosted CI tooling (AGENTS.md, JUN-974): this script fetches the pinned amu,
asks amu to convert and check, and reports. Every verdict is amu's; the script
renders none of its own and never substitutes the oracle for a native result.

For each oracle source named below:
  1. `amu refactor to-kotoba SRC --out TMP` -- amu's mechanical conversion.
     DRIFT when TMP differs from the checked-in twin under lang/compat.
  2. `amu check TWIN --source-path lang/compat --jvm-free` on the checked-in
     twin -- the native verdict.

Outputs go to --output (converted twins, amu's stdout/stderr, summary.json).
One GitHub annotation per step, so the result is readable without the logs.
Exit 0 only when every twin converts without drift and checks.
"""
import argparse
import hashlib
import json
import subprocess
import sys
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]

# (oracle source, twin under lang/compat)
TWINS = [
    ('oracle/src/kotoba/lang/inc.cljc', 'kotoba/lang/inc.kotoba'),
    ('oracle/src/kotoba/lang/ripo.cljc', 'kotoba/lang/ripo.kotoba'),
    ('oracle/src/kotoba/lang/ripo_kinetic.cljc', 'kotoba/lang/ripo_kinetic.kotoba'),
]


def fetch_amu(profile, out):
    spec = json.loads((ROOT / 'site/native/linux_toolchain.json').read_text())
    pin = spec['profiles'][profile]
    url = ('https://raw.githubusercontent.com/kotoba-lang/amu/'
           f"{pin['amuRevision']}/{spec['compilerPath']}")
    with urllib.request.urlopen(url, timeout=120) as response:
        data = response.read()
    digest = hashlib.sha256(data).hexdigest()
    if digest != pin['compilerSha256']:
        raise SystemExit(f'amu digest mismatch: {digest}')
    path = out / 'amu.elf'
    path.write_bytes(data)
    path.chmod(0o700)
    return path, dict(url=url, sha256=digest, revision=pin['amuRevision'], profile=profile)


def run(cmd, log):
    r = subprocess.run(cmd, cwd=ROOT, capture_output=True, timeout=1800)
    text = r.stdout.decode('utf-8', 'replace') + r.stderr.decode('utf-8', 'replace')
    log.write_text(' '.join(map(str, cmd)) + '\n\nexit ' + str(r.returncode) + '\n\n' + text)
    return r.returncode, text


def excerpt(text, limit=900):
    one = ' | '.join(line.strip() for line in text.strip().splitlines() if line.strip())
    return one[:limit] + (' ...' if len(one) > limit else '')


def annotate(level, title, message):
    message = message.replace('%', '%25').replace('\r', '%0D').replace('\n', '%0A')
    print(f'::{level} title={title}::{message}', flush=True)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--output', type=Path, required=True)
    p.add_argument('--profile', default='current-source',
                   choices=['release-source', 'current-source'])
    a = p.parse_args()
    out = a.output.resolve()
    out.mkdir(parents=True, exist_ok=False)
    amu, provenance = fetch_amu(a.profile, out)
    twins = []
    ok = True
    for source, twin in TWINS:
        name = Path(twin).stem
        converted = out / 'converted' / twin
        converted.parent.mkdir(parents=True, exist_ok=True)
        rc, text = run([amu, 'refactor', 'to-kotoba', source, '--out', converted],
                       out / f'{name}.to-kotoba.log')
        checked_in = ROOT / 'lang/compat' / twin
        if rc != 0 or not converted.is_file():
            convert = 'REFUSED'
        elif not checked_in.is_file():
            convert = 'MISSING-TWIN'
        elif converted.read_bytes() != checked_in.read_bytes():
            convert = 'DRIFT'
        else:
            convert = 'OK'
        annotate('notice' if convert == 'OK' else 'error', f'to-kotoba {name}: {convert}',
                 f'exit {rc}: {excerpt(text)}')
        check, ctext, crc = 'NOT-RUN', '', None
        if checked_in.is_file():
            crc, ctext = run([amu, 'check', checked_in, '--source-path', ROOT / 'lang/compat',
                              '--jvm-free'], out / f'{name}.check.log')
            check = 'OK' if crc == 0 else 'REFUSED'
        annotate('notice' if check == 'OK' else 'error', f'amu check {name}: {check}',
                 f'exit {crc}: {excerpt(ctext)}')
        ok = ok and convert == 'OK' and check == 'OK'
        twins.append(dict(source=source, twin='lang/compat/' + twin,
                                     to_kotoba=dict(verdict=convert, exit=rc),
                                     check=dict(verdict=check, exit=crc)))
    summary = dict(amu=provenance, twins=twins)
    (out / 'summary.json').write_text(json.dumps(summary, indent=2) + '\n')
    print(json.dumps(summary, indent=2))
    return 0 if ok else 1


if __name__ == '__main__':
    sys.exit(main())
