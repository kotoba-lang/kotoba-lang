"""Run the amu constraint probes on each amu CLI tree; write results.json (KOTOBA-1017)."""
import json, subprocess, sys, time, hashlib
from pathlib import Path
W = Path(sys.argv[1]); R = Path(sys.argv[2])
trees = {'82e89490': Path(sys.argv[3]), '04777a0d': W / 'amu-04777a0d'}
def sh(cmd, cwd):
    t = time.perf_counter()
    p = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True, timeout=900)
    return p.returncode, (p.stdout + p.stderr).strip(), round((time.perf_counter() - t) * 1000)
out = []
for rev, tree in trees.items():
    cli_dir = tree / 'seed/bootstrap/aarch64-macos'
    cli = str(cli_dir / 'amu-cli.macho')
    sha = hashlib.sha256((cli_dir / 'amu-cli.macho').read_bytes()).hexdigest()
    cases = [(d.name, d / 'e.kotoba', [d]) for d in sorted((W / 'probes').iterdir()) if not d.name.startswith('c7-')]
    lib = W.parent / 'nc2-lib'
    cases.append(('incidence-test', R / 'native/test/kotoba/lang/incidence_test.kotoba',
                  [R / 'native/src', R / 'native/test', lib]))
    for name, entry, roots in cases:
        lock = W / 'locks' / f'{rev}-{name}.ksl'; lock.parent.mkdir(exist_ok=True)
        subprocess.run([sys.executable, '-I', str(R / 'scripts/native_lock.py'), str(entry),
                        *[x for r in roots for x in ('--root', str(r))], '--out', str(lock)],
                       check=True, capture_output=True)
        c = sh([cli, 'check', str(entry), '--source-lock', str(lock)], cli_dir)
        r = sh([cli, 'run', str(entry), '--source-lock', str(lock)], cli_dir) if c[1] == 'ok' else None
        out.append(dict(amu=rev, cli_sha256=sha, probe=name, check_exit=c[0], check=c[1][:300],
                        check_ms=c[2], run_exit=r and r[0], run=r and r[1][:300], run_ms=r and r[2]))
    # source-path route (no lock): one module, then two
    for probe, d in (('c7-source-path-single', W / 'probes/c7-single'),
                     ('c7-source-path-multi', W / 'probes/c7-multi')):
        c = sh([cli, 'check', str(d / 'e.kotoba'), '--source-path', str(d)], cli_dir)
        out.append(dict(amu=rev, cli_sha256=sha, probe=probe, check_exit=c[0], check=c[1][:300], check_ms=c[2]))
    d = W / 'probes/c7-multi'
    c = sh([cli, 'run', str(d / 'e.kotoba'), '--source-path', str(d)], cli_dir)
    out.append(dict(amu=rev, cli_sha256=sha, probe='c7-run-source-path', check_exit=c[0], check=c[1][:120], check_ms=c[2]))
    c = sh([cli, 'check', str(R / 'native/test/kotoba/lang/incidence_test.kotoba'),
            '--source-path', str(R / 'native/src'), '--source-path', str(R / 'native/test'),
            '--source-path', str(W.parent / 'nc2-lib')], cli_dir)
    out.append(dict(amu=rev, cli_sha256=sha, probe='c7-source-path-incidence', check_exit=c[0], check=c[1][:300], check_ms=c[2]))
(W / 'results.json').write_text(json.dumps(out, indent=1) + '\n')
for o in out:
    print(o['amu'], o['probe'], '|', o['check'][:90], '|', o.get('run_exit'), (o.get('run') or '')[:40], o.get('run_ms'))
