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
import shutil
import subprocess
import sys
import tempfile
import time

HERE = Path(__file__).resolve().parent


def sha256(path):
    return hashlib.sha256(Path(path).read_bytes()).hexdigest()


# The macOS and Linux previews of Amu have different command lines. On Linux the
# compiler and the program get their capabilities (35 files below one directory,
# 37 to 39 standard streams and arguments) from the environment.
LINUX = sys.platform == 'linux'
COMMAND = ('KEXE_ALLOW=35,37,38,39 KEXE_CAP_RESOURCES_35=DIR KEXE_STACK_BYTES=8388608 amu compile ENTRY --output OUTPUT --format static'
           if LINUX else 'amu compile ENTRY --source-path DIR --runtime-profile amu-command -o OUTPUT')
PROGRAM_ENV = {'KEXE_COMMAND': '1', 'KEXE_ALLOW': '37,38,39', 'KEXE_FUEL': 'off'} if LINUX else {}


def build(amu, source_dir, entry, out):
    if LINUX:
        folder = Path(tempfile.mkdtemp(dir=out.parent)).resolve()
        shutil.copy(source_dir / entry, folder / entry)
        cmd = [str(amu), 'compile', str(folder / entry), '--output', str(folder / 'program'), '--format', 'static']
        env = {'KEXE_ALLOW': '35,37,38,39', 'KEXE_CAP_RESOURCES_35': str(folder), 'KEXE_STACK_BYTES': '8388608'}
    else:
        cmd = [str(amu), 'compile', str(source_dir / entry), '--source-path', str(source_dir),
               '--runtime-profile', 'amu-command', '-o', str(out)]
        env = {'PATH': '/usr/bin:/bin'}
    done = subprocess.run(cmd, capture_output=True, text=True, timeout=120, env=env)
    if LINUX and not done.returncode:
        (folder / 'program').rename(out)
        out.chmod(0o755)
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
