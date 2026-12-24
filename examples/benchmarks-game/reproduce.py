#!/usr/bin/env python3
"""Reproduce the Benchmarks Game measurements of Kotoba with one command.

usage: reproduce.py [--out DIR] [--runs N] [--quick] [--smoke] [--offline] [--cache DIR]
       reproduce.py --fetch-only [--cache DIR]
       reproduce.py --verify BUNDLE.tar.gz

It downloads the Amu release named in kit.json (or takes it from the cache),
checks its SHA-256, checks the host, builds the three programs, checks their
output, and only then measures. The result is one archive that --verify checks
without a network or a compiler.

Python starts the programs and compares bytes. It is not part of what is
measured. Building and running happen without a network and with an empty PATH.

Exit: 0 done, 1 wrong result, 2 a prerequisite is missing, 3 the host is not fit
for timing.
"""
import argparse
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import platform
import shutil
import socket
import statistics
import subprocess
import sys
import tarfile
import tempfile
import urllib.request

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import check  # noqa: E402  (the same build and run as the correctness check)

SCHEMA = 'kotoba.benchmarks-game-kit.v1'
MAX_LOAD = 1.0


class Stop(Exception):
    def __init__(self, code, text):
        super().__init__(text)
        self.code = code


def digest(data):
    return hashlib.sha256(data).hexdigest()


def load_kit(folder=HERE):
    """The manifest and the plan, after checking every pinned file."""
    kit = json.loads((folder / 'kit.json').read_text())
    for name, want in kit['files'].items():
        path = folder / name
        have = digest(path.read_bytes()) if path.is_file() else 'missing'
        if have != want:
            raise Stop(1, f'{name} is not the file kit.json names (sha256 {have}). Restore it with git checkout.')
    return kit, json.loads((folder / 'programs.json').read_text())


def platform_key():
    return f'{platform.system().lower()}-{platform.machine().lower()}'


def release(kit, key):
    if key not in kit['release']['archives']:
        raise Stop(2, f'This system is {key}. The Amu release has archives for: {", ".join(sorted(kit["release"]["archives"]))}.')
    return kit['release']['archives'][key]


def fetch(kit, archive, cache, offline):
    """The archive bytes from the cache or, unless OFFLINE, from the release."""
    path = cache / archive['name']
    if not path.is_file():
        if offline:
            raise Stop(2, f'{archive["name"]} is not in {cache}. Run --fetch-only once with a network connection.')
        url = f'{kit["release"]["url"]}/{archive["name"]}'
        print(f'fetching {url}')
        try:
            with urllib.request.urlopen(url, timeout=120) as reply:
                data = reply.read(archive['bytes'] + 1)
        except OSError as error:
            raise Stop(2, f'Download failed: {error}. Download the file by hand into {cache} and use --offline.')
        cache.mkdir(parents=True, exist_ok=True)
        part = path.with_suffix('.part')
        part.write_bytes(data)
        part.replace(path)
    data = path.read_bytes()
    if digest(data) != archive['sha256']:
        raise Stop(1, f'{path} has sha256 {digest(data)}, expected {archive["sha256"]}. Delete it and fetch again.')
    return data


def unpack(data, folder):
    with tarfile.open(fileobj=io.BytesIO(data)) as tar:
        for member in tar.getmembers():
            target = (folder / member.name).resolve()
            if not (member.isfile() or member.isdir()) or folder.resolve() not in target.parents:
                raise Stop(1, f'The archive holds an entry that does not belong there: {member.name}')
            if member.isdir():
                target.mkdir(parents=True, exist_ok=True)
            else:
                target.parent.mkdir(parents=True, exist_ok=True)
                target.write_bytes(tar.extractfile(member).read())
                target.chmod(member.mode & 0o755)
    found = [p for p in folder.glob('*/amu') if p.is_file()]
    if len(found) != 1:
        raise Stop(1, 'The archive does not hold exactly one amu.')
    return found[0]


def read(path):
    try:
        return Path(path).read_text().strip()
    except OSError:
        return None


def host():
    """What the result depends on. No host name, user name or path."""
    out = {'system': platform.system(), 'release': platform.release(), 'machine': platform.machine(),
           'cpus': os.cpu_count(), 'load1': round(os.getloadavg()[0], 2), 'python': platform.python_version()}
    if sys.platform == 'linux':
        model = [l.split(':', 1)[1].strip() for l in (read('/proc/cpuinfo') or '').splitlines() if l.startswith('model name')]
        out.update(cpu=model[0] if model else None, governor=read('/sys/devices/system/cpu/cpu0/cpufreq/scaling_governor'),
                   cpuQuota=read('/sys/fs/cgroup/cpu.max'))
    elif sys.platform == 'darwin':
        out['cpu'] = subprocess.run(['/usr/sbin/sysctl', '-n', 'machdep.cpu.brand_string'], capture_output=True, text=True).stdout.strip()
    return out


def timing_problems(facts):
    """Why this host is not fit for timing; an empty list means it is."""
    out = []
    if facts['load1'] > MAX_LOAD:
        out.append(f'The load average is {facts["load1"]}, the limit is {MAX_LOAD}. Stop other work and wait a minute.')
    if facts.get('governor') not in (None, 'performance'):
        out.append(f'The CPU governor is {facts["governor"]}. Set it to performance: sudo cpupower frequency-set -g performance')
    quota = (facts.get('cpuQuota') or 'max').split()
    if quota[0] != 'max' and int(quota[0]) < int(quota[1]):
        out.append('This container may use less than one CPU. Remove its CPU limit.')
    return out


def isolated(arguments):
    """The command that runs this script again without a network, or None."""
    me = [sys.executable, str(Path(__file__).resolve()), *arguments, '--inside', '--offline']
    tools = {'linux': (['unshare', '--map-root-user', '--net'], 'network namespace'),
             'darwin': (['sandbox-exec', '-p', '(version 1)(allow default)(deny network*)'], 'sandbox profile')}
    if sys.platform not in tools:
        return None
    prefix = tools[sys.platform][0]
    if not shutil.which(prefix[0]) or subprocess.run([*prefix, sys.executable, '-c', ''], capture_output=True).returncode:
        return None
    return [*prefix, *me]


def network_reachable():
    try:
        with socket.create_connection(('1.1.1.1', 443), timeout=2):
            return True
    except OSError:
        return False


def measure(kit, plan, amu, args, facts):
    report = {'schema': SCHEMA, 'mode': 'smoke' if args.smoke else 'timing', 'release': kit['release']['tag'],
              'platform': platform_key(), 'amuSha256': check.sha256(amu), 'compile': check.COMMAND,
              'programEnvironment': check.PROGRAM_ENV, 'network': 'denied' if args.inside else 'not denied',
              'host': facts, 'runsPerSize': args.runs, 'programs': []}
    with tempfile.TemporaryDirectory() as tmp:
        jobs = []
        for item in plan['programs']:
            program = Path(tmp) / item['name']
            check.build(amu, HERE / item['name'], item['entry'], program)
            sizes = [item['check']] if args.smoke else item['sizes'][:1] if args.quick else item['sizes']
            row = {'name': item['name'], 'sourceSha256': check.sha256(HERE / item['name'] / item['entry']),
                   'programSha256': check.sha256(program), 'sizes': [{'size': s, 'runs': []} for s in sizes]}
            first = check.run(program, item['check'], tmp)
            if first['exit'] or first['output'] != item['expected'][str(item['check'])]:
                raise Stop(1, f'{item["name"]} gives a wrong result at size {item["check"]}: {first["output"][:200]!r} {first["stderr"]!r}')
            print(f'correct  {item["name"]} {item["check"]}', flush=True)
            report['programs'].append(row)
            jobs += [(item, program, slot) for slot in row['sizes']]
        # One run of every job, then the next round, so that a slow phase of the
        # host does not fall on one program only.
        for turn in range(args.runs):
            for item, program, slot in jobs[turn % len(jobs):] + jobs[:turn % len(jobs)]:
                got = check.run(program, slot['size'], tmp)
                if got['exit'] or got['output'] != item['expected'][str(slot['size'])]:
                    raise Stop(1, f'{item["name"]} gives a wrong result at size {slot["size"]}: {got["output"][:200]!r} {got["stderr"]!r}')
                slot['runs'].append({k: got[k] for k in ('output', 'elapsedSeconds', 'cpuSeconds', 'peakResidentBytes')})
                print(f'run {turn + 1}/{args.runs}  {item["name"]} {slot["size"]}  {got["elapsedSeconds"]} s', flush=True)
    for row in report['programs']:
        for slot in row['sizes']:
            slot['medianSeconds'] = statistics.median(r['elapsedSeconds'] for r in slot['runs'])
    report['loadAfter'] = round(os.getloadavg()[0], 2)
    return report


def bundle(report, out):
    """One archive with the report, the kit and the sources; same input, same bytes."""
    kit = json.loads((HERE / 'kit.json').read_text())
    files = {'report.json': (json.dumps(report, indent=2) + '\n').encode(), 'kit.json': (HERE / 'kit.json').read_bytes()}
    files.update({name: (HERE / name).read_bytes() for name in kit['files']})
    files['SHA256SUMS'] = ''.join(f'{digest(files[n])}  {n}\n' for n in sorted(files)).encode()
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode='w', format=tarfile.USTAR_FORMAT) as tar:
        for name in sorted(files):
            info = tarfile.TarInfo(f'kotoba-benchmarks-game/{name}')
            info.size = len(files[name])
            tar.addfile(info, io.BytesIO(files[name]))
    out.mkdir(parents=True, exist_ok=True)
    path = out / f'kotoba-benchmarks-game-{report["platform"]}-{report["mode"]}.tar.gz'
    with open(path, 'wb') as raw_file, gzip.GzipFile(filename='', mode='wb', fileobj=raw_file, mtime=0) as stream:
        stream.write(raw.getvalue())
    return path


def bundle_problems(path):
    """Everything wrong with a bundle, read without running anything from it."""
    files = {}
    with tarfile.open(path) as tar:
        for member in tar.getmembers():
            if not member.isfile() or member.size > 10_000_000:
                return [f'unexpected entry {member.name}']
            files[member.name.split('/', 1)[-1]] = tar.extractfile(member).read()
    missing = [n for n in ('SHA256SUMS', 'report.json', 'kit.json', 'programs.json') if n not in files]
    if missing:
        return [f'missing: {", ".join(missing)}']
    out = []
    sums = dict(reversed(line.split('  ', 1)) for line in files['SHA256SUMS'].decode().splitlines())
    if set(sums) != set(files) - {'SHA256SUMS'}:
        out.append('SHA256SUMS does not name exactly the files of the bundle')
    out += [f'{n}: wrong SHA-256' for n, want in sums.items() if n in files and digest(files[n]) != want]
    kit, plan, report = (json.loads(files[n]) for n in ('kit.json', 'programs.json', 'report.json'))
    if files['kit.json'] != (HERE / 'kit.json').read_bytes():
        out.append('kit.json is not the one of this checkout, so the bundle comes from another version of the kit')
    out += [f'{n}: not the file kit.json names' for n, want in kit['files'].items() if digest(files.get(n, b'')) != want]
    archive = kit['release']['archives'].get(report.get('platform'), {})
    if report.get('schema') != SCHEMA or report.get('release') != kit['release']['tag'] or report.get('amuSha256') != archive.get('amuSha256'):
        out.append('the report does not name the release and compiler of kit.json')
    if report.get('mode') == 'timing' and timing_problems(report['host']):
        out.append('the host was not fit for timing')
    if report.get('network') != 'denied':
        out.append('the programs ran with a network')
    if [p['name'] for p in report['programs']] != [p['name'] for p in plan['programs']]:
        out.append('the report does not hold every program')
    want = {p['name']: p for p in plan['programs']}
    for row in report['programs']:
        item = want.get(row['name'])
        if not item:
            continue
        if row['sourceSha256'] != digest(files.get(f'{item["name"]}/{item["entry"]}', b'')):
            out.append(f'{row["name"]}: measured from another source')
        if not row['sizes']:
            out.append(f'{row["name"]}: no runs')
        for slot in row['sizes']:
            label = f'{row["name"]} {slot["size"]}'
            if len(slot['runs']) != report['runsPerSize'] or not slot['runs']:
                out.append(f'{label}: {len(slot["runs"])} runs, expected {report["runsPerSize"]}')
                continue
            if any(r['output'] != item['expected'].get(str(slot['size'])) for r in slot['runs']):
                out.append(f'{label}: wrong output')
            if slot['medianSeconds'] != statistics.median(r['elapsedSeconds'] for r in slot['runs']):
                out.append(f'{label}: the median does not follow from the runs')
    return out


def verify(path):
    try:
        problems = bundle_problems(path)
    except (OSError, tarfile.TarError, EOFError, ValueError, KeyError, TypeError) as error:
        problems = [f'cannot be read as a bundle: {type(error).__name__}: {error}']
    print('\n'.join(f'FAIL {p}' for p in problems) if problems else 'ok: hashes, outputs, run counts and medians agree')
    return 1 if problems else 0


def main(arguments):
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument('--out', type=Path, default=Path('kotoba-benchmarks-game-result'))
    parser.add_argument('--cache', type=Path, default=Path.home() / '.cache' / 'kotoba-benchmarks-game')
    parser.add_argument('--runs', type=int, default=5)
    parser.add_argument('--quick', action='store_true', help='only the smallest upstream size of each program')
    parser.add_argument('--smoke', action='store_true', help='check the kit, not the speed: check sizes, any host')
    parser.add_argument('--offline', action='store_true')
    parser.add_argument('--fetch-only', action='store_true')
    parser.add_argument('--allow-network', action='store_true', help='run even if the network cannot be cut off; --verify then refuses the bundle')
    parser.add_argument('--verify', type=Path, metavar='BUNDLE')
    parser.add_argument('--inside', action='store_true', help=argparse.SUPPRESS)
    args = parser.parse_args(arguments)
    if sys.version_info < (3, 9):
        raise Stop(2, f'Python 3.9 or later is needed, this is {platform.python_version()}.')
    if args.verify:
        return verify(args.verify)
    if args.runs < 1:
        raise Stop(2, '--runs must be 1 or more.')
    kit, plan = load_kit()
    archive = release(kit, platform_key())
    data = fetch(kit, archive, args.cache, args.offline)
    if args.fetch_only:
        print(f'ok: {args.cache / archive["name"]}')
        return 0
    facts = host()
    if not args.smoke and timing_problems(facts):
        raise Stop(3, '\n'.join(timing_problems(facts)) + '\nUse --smoke to check the kit without measuring.')
    if not args.inside:
        again = isolated(arguments)
        if again:
            return subprocess.run(again).returncode
    # A host or container that has no network needs no isolation tool.
    args.inside = not network_reachable()
    if not args.inside and not args.allow_network:
        raise Stop(2, 'The network cannot be cut off for the programs. See "Troubleshooting" in REPRODUCE.md.')
    with tempfile.TemporaryDirectory() as tmp:
        amu = unpack(data, Path(tmp))
        if check.sha256(amu) != archive['amuSha256']:
            raise Stop(1, 'The amu in the archive is not the one kit.json names.')
        path = bundle(measure(kit, plan, amu, args, facts), args.out)
    print(f'bundle: {path}')
    return verify(path) if args.inside else 0


if __name__ == '__main__':
    try:
        raise SystemExit(main(sys.argv[1:]))
    except Stop as stop:
        print(stop, file=sys.stderr)
        raise SystemExit(stop.code)
