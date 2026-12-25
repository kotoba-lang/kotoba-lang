#!/usr/bin/env python3
"""Checks of reproduce.py that need no compiler and no network."""
import gzip
import io
import json
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parent))
import reproduce as kit  # noqa: E402

GOOD_HOST = {'system': 'Linux', 'load1': 0.1, 'governor': 'performance', 'cpuQuota': 'max 100000'}


def report():
    manifest, plan = kit.load_kit()
    out = {'schema': kit.SCHEMA, 'mode': 'timing', 'release': manifest['release']['tag'], 'platform': 'linux-x86_64',
           'amuSha256': manifest['release']['archives']['linux-x86_64']['amuSha256'], 'network': 'denied',
           'host': dict(GOOD_HOST), 'runsPerSize': 3, 'programs': []}
    for item in plan['programs']:
        size = item['sizes'][0]
        runs = [{'output': item['expected'][str(size)], 'elapsedSeconds': s} for s in (1.0, 3.0, 2.0)]
        out['programs'].append({'name': item['name'], 'sourceSha256': kit.check.sha256(kit.HERE / item['name'] / item['entry']),
                                'sizes': [{'size': size, 'runs': runs, 'medianSeconds': 2.0}]})
    return out


def rewrite(path, name, change):
    """The bundle with one file changed; its SHA256SUMS stays as it was."""
    files = {}
    with tarfile.open(path) as tar:
        for m in tar.getmembers():
            files[m.name] = tar.extractfile(m).read()
    files[f'kotoba-benchmarks-game/{name}'] = change(files[f'kotoba-benchmarks-game/{name}'])
    raw = io.BytesIO()
    with tarfile.open(fileobj=raw, mode='w') as tar:
        for n, data in files.items():
            info = tarfile.TarInfo(n)
            info.size = len(data)
            tar.addfile(info, io.BytesIO(data))
    path.write_bytes(gzip.compress(raw.getvalue()))


class Kit(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.tmp = Path(folder.name)

    def problems(self, change=lambda r: None):
        r = report()
        change(r)
        return kit.bundle_problems(kit.bundle(r, self.tmp))

    def refused(self, text, change):
        found = self.problems(change)
        self.assertTrue(any(text in p for p in found), found)

    def test_a_good_bundle_passes_and_is_repeatable(self):
        self.assertEqual([], self.problems())
        one = kit.bundle(report(), self.tmp / 'a').read_bytes()
        self.assertEqual(one, kit.bundle(report(), self.tmp / 'b').read_bytes())

    def test_a_false_report_is_refused(self):
        self.refused('wrong output', lambda r: r['programs'][0]['sizes'][0]['runs'][1].update(output='0\n'))
        self.refused('median', lambda r: r['programs'][1]['sizes'][0].update(medianSeconds=1.0))
        self.refused('2 runs, expected 3', lambda r: r['programs'][2]['sizes'][0]['runs'].pop())
        self.refused('every program', lambda r: r['programs'].pop())
        self.refused('no runs', lambda r: r['programs'][0].update(sizes=[]))
        self.refused('another source', lambda r: r['programs'][0].update(sourceSha256='0' * 64))
        self.refused('release and compiler', lambda r: r.update(amuSha256='0' * 64))
        self.refused('with a network', lambda r: r.update(network='not denied'))
        self.refused('not fit', lambda r: r['host'].update(load1=9.0))

    def test_a_changed_archive_is_refused(self):
        path = kit.bundle(report(), self.tmp)
        rewrite(path, 'report.json', lambda b: b.replace(b'1.0', b'1.5', 1))
        self.assertIn('report.json: wrong SHA-256', kit.bundle_problems(path))
        path = kit.bundle(report(), self.tmp)
        rewrite(path, 'n-body/n_body.kotoba', lambda b: b + b' ')
        self.assertIn('n-body/n_body.kotoba: wrong SHA-256', kit.bundle_problems(path))
        path.write_bytes(path.read_bytes()[:200])
        self.assertEqual(1, kit.verify(path))

    def test_an_unfit_host_is_named(self):
        self.assertEqual([], kit.timing_problems(GOOD_HOST))
        for change, text in (({'load1': 1.01}, 'load average'), ({'governor': 'powersave'}, 'governor'),
                             ({'cpuQuota': '50000 100000'}, 'less than one CPU')):
            self.assertIn(text, ' '.join(kit.timing_problems({**GOOD_HOST, **change})))

    def test_missing_prerequisites_stop(self):
        manifest, _ = kit.load_kit()
        archive = kit.release(manifest, 'linux-x86_64')
        with self.assertRaises(kit.Stop) as no_file:
            kit.fetch(manifest, archive, self.tmp, offline=True)
        self.assertEqual(2, no_file.exception.code)
        (self.tmp / archive['name']).write_bytes(b'x')
        with self.assertRaises(kit.Stop) as bad_file:
            kit.fetch(manifest, archive, self.tmp, offline=True)
        self.assertEqual(1, bad_file.exception.code)
        with self.assertRaises(kit.Stop) as other:
            kit.release(manifest, 'linux-riscv64')
        self.assertEqual(2, other.exception.code)

    def test_an_archive_entry_outside_the_folder_is_refused(self):
        raw = io.BytesIO()
        with tarfile.open(fileobj=raw, mode='w') as tar:
            tar.addfile(tarfile.TarInfo('../amu'))
        with self.assertRaises(kit.Stop):
            kit.unpack(raw.getvalue(), self.tmp / 'x')

    def test_the_example_bundle_is_valid(self):
        self.assertEqual(0, kit.verify(kit.HERE / 'example-bundle.tar.gz'))


if __name__ == '__main__':
    unittest.main()
