#!/usr/bin/env python3
"""Check defaults homepage section and its pinned authority across locales."""
import argparse
from concurrent.futures import ThreadPoolExecutor
import hashlib
import json
import os
from pathlib import Path
import platform
import re
import shutil
import subprocess
from check_footers import Tree, normalize, TAGS, ARTICLES

ROOT = Path(__file__).resolve().parents[2]
MODULES = ['home_section', 'source_concat', 'locale_tree', 'locale_filter', 'locale_message', 'locale_catalog', 'locale_placeholders', 'locale_links', 'locale_rebase']

def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def nav(html, fragment, which):
    tree = Tree(); tree.feed(html); tree.close()
    found = []
    def walk(node):
        if not isinstance(node, list): return
        attrs = dict(node[1])
        if node[0] == 'section' and attrs.get('id') == which:
            found.append(node); return
        for item in node[2]: walk(item)
    walk(tree.root)
    if len(tree.stack) != 1 or len(found) != 1: raise ValueError('expected selected section')
    section = found[0]
    if fragment and which == 'defaults':
        provenance_links = 0
        default_links = 0
        def unwrap(node):
            nonlocal provenance_links, default_links
            if not isinstance(node, list): return node
            attrs = dict(node[1])
            href = attrs.get('href', '')
            if node[0] == 'a' and href == '/ns/kotoba/claims.kotoba' and len(node[2]) == 1:
                child = node[2][0]
                if isinstance(child, list) and child[0] == 'code' and child[2] == ['lang/claims.kotoba']:
                    provenance_links += 1
                    return ['code', child[1], ['lang/product-defaults.edn']]
            if node[0] == 'a' and href.startswith('/ns/kotoba/#product-default/') and len(node[2]) == 1:
                child = node[2][0]
                if isinstance(child, list) and child[0] == 'span':
                    default_links += 1
                    return child
            node[2] = [unwrap(c) for c in node[2]]
            return node
        section = unwrap(section)
        if provenance_links != 1 or default_links < 1:
            raise ValueError(('missing Phase 3 S-form provenance or product-default anchor links', provenance_links, default_links))
    if fragment and which == 'community':
        # Commit 92c1fd6d added the Reddit custom feed link to site/generate.cljk after site/dist was frozen.
        reddit = [c for c in section[2] if isinstance(c, list) and c[0] == 'p' and any(isinstance(a, list) and a[0] == 'a' and dict(a[1]).get('href') == 'https://www.reddit.com/user/com-junkawasaki/m/kotoba/' for a in c[2])]
        if len(reddit) != 1:
            raise ValueError('expected Reddit custom feed link in community section')
        section[2] = [c for c in section[2] if c is not reddit[0]]
    return (normalize(section),)

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    for name in ('compiler', 'packager', 'sha256-source', 'html-core', 'html-hiccup', 'dds-components', 'output'):
        ap.add_argument('--' + name, type=Path, required=True)
    a = ap.parse_args()
    if (platform.system(), platform.machine()) != ('Darwin', 'arm64'):
        raise ValueError('requires native macOS ARM64')
    compiler, packager, sha_source, core, hiccup, components = [p.resolve(strict=True) for p in
        (a.compiler, a.packager, a.sha256_source, a.html_core, a.html_hiccup, a.dds_components)]
    deps = ROOT / 'site/native/dependencies.json'
    html_deps = ROOT / 'site/native/html-dependencies.json'
    source_pins = ROOT / 'site/native/metadata-sources.json'
    d, h, s = [json.loads(p.read_text()) for p in (deps, html_deps, source_pins)]
    if (d['dependencies'][0]['sha256'] != sha(sha_source) or
        [x['sha256'] for x in h['dependencies']] != [sha(core), sha(hiccup)] or
        any(sha(ROOT / name) != digest for name, digest in s['files'].items())):
        raise ValueError('dependency or source drift')
    component_spec = json.loads((ROOT / 'site/native/dds-dependencies.json').read_text())
    if sha(components) != component_spec['dependencies'][0]['sha256']: raise ValueError('component source drift')
    for p in (compiler, packager):
        subprocess.run(['/usr/bin/codesign', '--verify', '--strict', str(p)], check=True, capture_output=True, timeout=30)
    out = a.output.resolve()
    out.mkdir(parents=True, exist_ok=False)
    source = [(ROOT / 'site/native' / (n + '.kotoba'), 'src/site/native/' + n + '.kotoba') for n in MODULES]
    source += [(ROOT / 'test/site/native/home_section_file.kotoba', 'src/site/native/home_section_file.kotoba'),
               (sha_source, 'src/multiformats/sha256.kotoba'), (core, 'src/html_core.kotoba'), (components, 'src/components.kotoba'),
               (hiccup, 'src/html_hiccup.kotoba')]
    catalogs = [ROOT / 'site/i18n' / (tag + '.json') for tag in TAGS]
    references = [ROOT / 'site/dist' / ('' if tag == 'en' else tag) / 'index.html' for tag in TAGS]
    authority = ROOT / 'lang/claims.kotoba'
    tracked = [authority, components, ROOT / 'site/native/dds-dependencies.json', compiler, packager, deps, html_deps, source_pins, ROOT / 'site/generate.cljk',
               *[p for p, _ in source], *catalogs, *references, Path(__file__).resolve(), ROOT / 'site/native/check_footers.py']
    pins = {str(p): sha(p) for p in tracked}
    for src, relative in source:
        target = out / relative
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, target)
    for src in catalogs:
        target = out / 'site/i18n' / src.name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(src, target)
    shutil.copyfile(ROOT / 'site/generate.cljk', out / 'generator.cljk')
    shutil.copyfile(authority, out / 'claims.kotoba')
    lock = out / 'project.ksl'
    lock.write_text('KSL1\nentry /src/site/native/home_section_file.kotoba\nroot /src\n' +
                    ''.join('file ' + sha(out / path) + ' /' + path + '\n' for _, path in sorted(source, key=lambda x: x[1])))
    fd = os.open(out, os.O_RDONLY | os.O_DIRECTORY)
    saved = None
    try:
        if fd != 3:
            try:
                saved = os.dup(3)
            except OSError:
                pass
            os.dup2(fd, 3)
        def invoke(image, *argv, expected=0):
            r = subprocess.run([str(image), *argv], cwd=out, env={'PATH': '/nonexistent', 'LANG': 'C'},
                               pass_fds=(3,), capture_output=True, timeout=300)
            if r.returncode != expected or r.stderr:
                raise RuntimeError(('native command failed', image.name, argv, r.returncode, r.stderr[-500:]))
            return r
        invoke(compiler, 'compile', '/src/site/native/home_section_file.kotoba', '--target', 'aarch64-macos',
               '--output', 'nav.kseed', '--source-path', '/src', '--source-lock', 'project.ksl', '--source-lock-sha256', sha(lock))
        r = invoke(compiler, 'extract-native', 'nav.kseed', '--symbol', 'main', '--output', 'nav.raw')
        match = re.search(rb':offset (\d+), :length (\d+), :arity 0}', r.stdout)
        if not match or int(match[2]) != (out / 'nav.raw').stat().st_size:
            raise ValueError('invalid native entry metadata')
        invoke(packager, 'nav-unsigned.macho', 'nav.raw', 'fs2-cli-stdio-general', match[1].decode())
        image = out / 'nav.macho'
        shutil.copyfile(out / 'nav-unsigned.macho', image)
        image.chmod(0o700)
        subprocess.run(['/usr/bin/codesign', '--force', '--sign', '-', str(image)], check=True, capture_output=True, timeout=30)
        def check(case):
            tag, which = case
            r = invoke(image, tag, which, expected=42)
            reference = ROOT / 'site/dist' / ('' if tag == 'en' else tag) / 'index.html'
            if nav(r.stdout.decode(), True, which) != nav(reference.read_text(), False, which):
                raise ValueError(('homepage section mismatch', tag, which))
            print(tag, which, 'home section pass', flush=True)
            return {'tag': tag, 'section': which, 'sha256': hashlib.sha256(r.stdout).hexdigest()}
        with ThreadPoolExecutor(max_workers=3) as pool:
            results = list(pool.map(check, [(tag, 'defaults') for tag in TAGS] + [('en', which) for which in ('why', 'what', 'docs', 'roadmap', 'community', 'cloud')]))
        invoke(image, '../ja', 'why', expected=7)
        invoke(image, 'en', 'unknown', expected=7)
        src = out / 'generator.cljk'; original = src.read_bytes()
        try:
            src.write_bytes(original + b' ')
            invoke(image, 'en', 'defaults', expected=7)
        finally:
            src.write_bytes(original)
        src = out / 'claims.kotoba'; original = src.read_bytes()
        baseline_en = invoke(image, 'en', 'defaults', expected=42).stdout
        try:
            # Positive invariance: harmless trailing comment & whitespace accepted with identical output
            src.write_bytes(original + b'\n; Phase 3 harmless trailing comment\n   \n')
            if invoke(image, 'en', 'defaults', expected=42).stdout != baseline_en:
                raise ValueError('claims.kotoba whitespace/comment invariance failed')
            # Schema-driven OaC ProductDefault refusals: missing evidence, missing TCB,
            # missing residual risk, forbidden absolute claim, non-pure-form syntax, bad schema
            for mutated in (
                original.replace(b'(:evidence\n', b'(:missing-evidence\n', 1),
                original.replace(b'(:tcb ["benchmark harness"', b'(:missing-tcb ["benchmark harness"', 1),
                original.replace(b'(:residual-risk\n      ["host load', b'(:missing-risk\n      ["host load', 1),
                original.replace(b'not an infinite-disk claim.', b'claims unlimited physical storage.', 1),
                original.replace(b'(:as-of "2026-12-14")', b'(:as-of #inst "2026-12-14")', 1),
                b'(ontology bad (:schema-version "invalid"))\n',
            ):
                src.write_bytes(mutated)
                invoke(image, 'en', 'defaults', expected=7)
        finally:
            src.write_bytes(original)
    finally:
        if fd != 3:
            if saved is None:
                os.close(3)
            else:
                os.dup2(saved, 3)
                os.close(saved)
        os.close(fd)
    if any(sha(p) != pins[str(p)] for p in tracked):
        raise ValueError('source changed during gate')
    receipt = {'status': 'PASS_NATIVE_HOME_DEFAULTS', 'inputs': pins, 'sourceLockSha256': sha(lock),
               'binarySha256': sha(image), 'observations': results, 'invalidTagRefused': True,
               'modifiedSourceRefused': True, 'modifiedAuthorityRefused': True, 'completeHomepage': False, 'siteGenerated': False,
               'translationQualityQualified': False, 'publicationQualified': False}
    (out / 'receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(receipt['status'], flush=True)

if __name__ == '__main__':
    main()
