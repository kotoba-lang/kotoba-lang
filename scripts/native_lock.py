#!/usr/bin/env python3
"""Write a KSL2 source lock for a native Kotoba entry (KOTOBA-1017).

Hosted CI tooling (AGENTS.md, JUN-974). It reads `(:require [NAME ...])`
clauses as a hint, resolves each NAME to ROOT/<a/b_c>.kotoba over the given
roots only, and writes `KSL2` / `entry` / `module NAME PATH` / `file SHA PATH`.
It decides nothing: amu re-verifies every digest and refuses a missed or
invented module. A module found on no root or on two roots is an error here.

  native_lock.py ENTRY --root DIR [--root DIR ...] --out FILE.ksl
"""
import argparse
import hashlib
import re
import sys
from pathlib import Path

NS = re.compile(r'\(ns\s+([^\s()\[\]{}]+)')
REQUIRE = re.compile(r'\(:require((?:[^()]|\([^()]*\))*)\)', re.S)
NAME = re.compile(r'\[\s*([A-Za-z][^\s\[\]{}()]*)')


def module_path(name):
    parts = name.split('.')
    return '/'.join(p.replace('-', '_') for p in parts) + '.kotoba'


def requires(text):
    out = []
    for clause in REQUIRE.findall(text):
        out.extend(NAME.findall(clause))
    return out


def resolve(name, roots):
    hits = [r / module_path(name) for r in roots if (r / module_path(name)).is_file()]
    if len(hits) != 1:
        raise SystemExit(f'{name}: found on {len(hits)} roots')
    return hits[0].resolve()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('entry', type=Path)
    p.add_argument('--root', type=Path, action='append', required=True)
    p.add_argument('--out', type=Path, required=True)
    a = p.parse_args()
    roots = list(dict.fromkeys(r.resolve() for r in a.root))
    entry = a.entry.resolve()
    text = entry.read_text()
    m = NS.search(text)
    if not m:
        raise SystemExit(f'{entry}: no ns form')
    entry_ns = m.group(1)
    modules = {entry_ns: entry}
    todo = requires(text)
    while todo:
        name = todo.pop()
        if name in modules:
            continue
        path = resolve(name, roots)
        modules[name] = path
        todo.extend(requires(path.read_text()))
    lines = ['KSL2', f'entry {entry}']
    lines += [f'module {n} {modules[n]}' for n in sorted(modules)]
    lines += [f'file {hashlib.sha256(f.read_bytes()).hexdigest()} {f}'
              for f in sorted(set(modules.values()))]
    a.out.write_text('\n'.join(lines) + '\n')
    print(f'{len(modules)} modules', file=sys.stderr)


if __name__ == '__main__':
    main()
