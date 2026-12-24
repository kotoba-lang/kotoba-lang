#!/usr/bin/env python3
"""Compile the three programs with one Amu binary, run them and compare the output.

usage: check.py AMU [--full] [--report FILE]

Without --full only the task's check size runs. With --full the sizes used for
measurement run too, one after another. Each program is also compiled with one
damaged line, and that copy must give another output. Exit 0 only if all hold.
"""
import argparse
import hashlib
import json
import os
from pathlib import Path
import platform
import resource
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


# A command must print only its own output. On macOS that is a compile option; the Linux
# preview takes it from the environment of the program, together with an unlimited step budget.
LINUX = sys.platform == 'linux'
PROFILE = [] if LINUX else ['--runtime-profile', 'amu-command']
PROGRAM_ENV = {'KEXE_COMMAND': '1', 'KEXE_FUEL': 'off'} if LINUX else {}
COMMAND = ' '.join(['amu compile ENTRY', *PROFILE, '-o OUTPUT'])


def build(amu, source_dir, entry, out):
    cmd = [str(amu), 'compile', str(source_dir / entry), *PROFILE, '-o', str(out)]
    done = subprocess.run(cmd, capture_output=True, text=True, timeout=120, env={'PATH': '/usr/bin:/bin'})
    if done.returncode:
        raise SystemExit(f'{entry}: compile failed: {done.stderr or done.stdout}')


def run(program, size, folder):
    """One process: output, elapsed and CPU seconds, peak resident bytes."""
    out = Path(folder) / 'stdout'
    with open(out, 'wb') as stream:
        start = time.perf_counter()
        child = subprocess.Popen([str(program), str(size)], stdout=stream, stderr=subprocess.PIPE, env=PROGRAM_ENV)
        _, status, usage = os.wait4(child.pid, 0)
        elapsed = time.perf_counter() - start
    child.returncode = os.waitstatus_to_exitcode(status)
    complaint = child.stderr.read(400).decode(errors='replace')
    child.stderr.close()
    peak = usage.ru_maxrss * (1 if sys.platform == 'darwin' else 1024)
    return {'size': size, 'exit': child.returncode, 'output': out.read_text(), 'elapsedSeconds': round(elapsed, 3),
            'cpuSeconds': round(usage.ru_utime + usage.ru_stime, 3), 'peakResidentBytes': peak,
            'stderr': complaint}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('amu', type=Path)
    parser.add_argument('--full', action='store_true')
    parser.add_argument('--report', type=Path)
    args = parser.parse_args()
    amu = args.amu.resolve(strict=True)
    plan = json.loads((HERE / 'programs.json').read_text())
    report = {'schema': 'kotoba.benchmarks-game.v1', 'authorRun': True, 'amuSha256': sha256(amu),
              'compile': COMMAND, 'programEnvironment': PROGRAM_ENV,
              'host': {'system': platform.system(), 'machine': platform.machine(), 'cpus': os.cpu_count(),
                       'release': platform.release()}, 'stackLimit': resource.getrlimit(resource.RLIMIT_STACK)[0],
              'programs': []}
    failed = []
    with tempfile.TemporaryDirectory() as tmp:
        for item in plan['programs']:
            source = HERE / item['name']
            program = Path(tmp) / item['name']
            build(amu, source, item['entry'], program)
            runs = []
            for size in [item['check']] + (item['sizes'] if args.full else []):
                result = run(program, size, tmp)
                result['correct'] = result['exit'] == 0 and result['output'] == item['expected'][str(size)]
                runs.append(result)
                print(f"{'ok  ' if result['correct'] else 'FAIL'} {item['name']} {size} {result['elapsedSeconds']} s", flush=True)
                if not result['correct']:
                    failed.append(f"{item['name']} {size}")
                    print(f"     exit {result['exit']}, output {result['output'][:200]!r}, stderr {result['stderr']!r}")
            refusal = run(program, 'x', tmp)
            if refusal['exit'] != 2 or refusal['output']:
                failed.append(f"{item['name']} accepts a size that is not a number")
            # Negative control: one changed line must change the output.
            text = (source / item['entry']).read_text()
            if text.count(item['damage']['from']) != 1:
                raise SystemExit(f"{item['name']}: the damaged line is not unique")
            bad = Path(tmp) / f"{item['name']}-damaged"
            bad.mkdir()
            (bad / item['entry']).write_text(text.replace(item['damage']['from'], item['damage']['to']))
            build(amu, bad, item['entry'], bad / 'program')
            caught = run(bad / 'program', item['check'], tmp)['output'] != item['expected'][str(item['check'])]
            print(f"{'ok  ' if caught else 'FAIL'} {item['name']} damaged copy is detected")
            if not caught:
                failed.append(f"{item['name']} damaged copy passes")
            report['programs'].append({'name': item['name'], 'sourceSha256': sha256(source / item['entry']),
                                       'programSha256': sha256(program), 'programBytes': program.stat().st_size,
                                       'damagedCopyDetected': caught, 'runs': runs})
    report['failed'] = failed
    if args.report:
        args.report.write_text(json.dumps(report, indent=2) + '\n')
    print('FAILED: ' + ', '.join(failed) if failed else 'all correct')
    return 1 if failed else 0


if __name__ == '__main__':
    raise SystemExit(main())
