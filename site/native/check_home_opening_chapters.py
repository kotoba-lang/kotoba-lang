#!/usr/bin/env python3
"""Check the first two native homepage chapters against their source-derived references."""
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
MODULES = ['home_opening_page', 'home_opening_chapters', 'home_contents', 'home_deliberate', 'home_section', 'source_concat', 'locale_tree', 'locale_filter', 'locale_message', 'locale_catalog', 'locale_placeholders', 'locale_links', 'locale_rebase', 'input']

def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def chapters(html, fragment):
    tree = Tree(); tree.feed(html); tree.close()
    found=[]
    def walk(node):
        if not isinstance(node,list): return
        if node[0]=='div' and dict(node[1]).get('class')=='kot-chapter-block': found.append(node); return
        for child in node[2]: walk(child)
    walk(tree.root)
    if len(tree.stack)!=1 or len(found)<2: raise ValueError('expected opening chapters')
    found=found[:2]
    if fragment:
        provenance_links = 0
        default_links = 0
        def unwrap_defaults(node):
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
            node[2] = [unwrap_defaults(c) for c in node[2]]
            return node
        found[1] = unwrap_defaults(found[1])
        if provenance_links != 1 or default_links < 1:
            raise ValueError(('missing Phase 3 S-form provenance or product-default anchor links', provenance_links, default_links))
    if not fragment:
        targets=[]
        def locate(node):
            if not isinstance(node,list):return
            if node[0]=='section' and not dict(node[1]).get('id') and any(isinstance(x,list) and dict(x[1]).get('class')=='kot-table-scroll' for x in node[2]): targets.append(node);return
            for child in node[2]:locate(child)
        locate(found[1])
        if len(targets)!=1:raise ValueError('deliberate section missing')
        def adjust(node):
            if not isinstance(node,list):return
            if node[0]=='tbody':
                if len(node[2])!=6:raise ValueError('unexpected reference rows')
                node[2].pop();code=node[2][2][2][0][2][0]
                if code[0]!='code' or len(code[2])!=1:raise ValueError('unexpected reference cell')
                code[2][0]='alter-var-root, binding, dosync, set!, var, volatile!'
            for child in node[2]:adjust(child)
        adjust(targets[0])
    return tuple(normalize(x) for x in found)

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    for name in ('compiler', 'packager', 'sha256-source', 'html-core', 'html-hiccup', 'dds-components', 'dds-table', 'output'):
        ap.add_argument('--' + name, type=Path, required=True)
    ap.add_argument('--tag', choices=TAGS)
    a = ap.parse_args()
    selected = [a.tag] if a.tag else TAGS
    if (platform.system(), platform.machine()) != ('Darwin', 'arm64'):
        raise ValueError('requires native macOS ARM64')
    compiler, packager, sha_source, core, hiccup, components, dds_table = [p.resolve(strict=True) for p in
        (a.compiler, a.packager, a.sha256_source, a.html_core, a.html_hiccup, a.dds_components, a.dds_table)]
    deps = ROOT / 'site/native/dependencies.json'
    html_deps = ROOT / 'site/native/html-dependencies.json'
    source_pins = ROOT / 'site/native/metadata-sources.json'
    d, h, s = [json.loads(p.read_text()) for p in (deps, html_deps, source_pins)]
    if (d['dependencies'][0]['sha256'] != sha(sha_source) or
        [x['sha256'] for x in h['dependencies']] != [sha(core), sha(hiccup)] or
        any(sha(ROOT / name) != digest for name, digest in s['files'].items())):
        raise ValueError('dependency or source drift')
    component_spec = json.loads((ROOT / 'site/native/dds-dependencies.json').read_text())
    if sha(components) != component_spec['dependencies'][0]['sha256'] or sha(dds_table) != component_spec['dependencies'][1]['sha256']: raise ValueError('component source drift')
    for p in (compiler, packager):
        subprocess.run(['/usr/bin/codesign', '--verify', '--strict', str(p)], check=True, capture_output=True, timeout=30)
    out = a.output.resolve()
    out.mkdir(parents=True, exist_ok=False)
    source = [(ROOT / 'site/native' / (n + '.kotoba'), 'src/site/native/' + n + '.kotoba') for n in MODULES]
    source += [(ROOT / 'test/site/native/home_opening_chapters_file.kotoba', 'src/site/native/home_opening_chapters_file.kotoba'),
               (sha_source, 'src/multiformats/sha256.kotoba'), (core, 'src/html_core.kotoba'), (components, 'src/components.kotoba'),
               (hiccup, 'src/html_hiccup.kotoba'), (dds_table, 'src/table.kotoba')]
    catalogs = [ROOT / 'site/i18n' / (tag + '.json') for tag in TAGS]
    references = [ROOT / 'site/dist' / ('' if tag == 'en' else tag) / 'index.html' for tag in TAGS]
    authorities = [ROOT/'lang'/x for x in ('claims.kotoba','site-registries.kotoba')]
    tracked = [*authorities, components, ROOT / 'site/native/dds-dependencies.json', compiler, packager, deps, html_deps, source_pins, ROOT / 'site/generate.cljk',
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
    for authority in authorities: shutil.copyfile(authority, out / authority.name)
    lock = out / 'project.ksl'
    lock.write_text('KSL1\nentry /src/site/native/home_opening_chapters_file.kotoba\nroot /src\n' +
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
        invoke(compiler, 'compile', '/src/site/native/home_opening_chapters_file.kotoba', '--target', 'aarch64-macos',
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
        def check(tag):
            r = invoke(image, 'opening', tag, expected=42)
            reference = ROOT / 'site/dist' / ('' if tag == 'en' else tag) / 'index.html'
            if chapters(r.stdout.decode(), True) != chapters(reference.read_text(), False): raise ValueError(('chapter mismatch',tag))
            print(tag, 'opening chapters pass', flush=True)
            return {'tag':tag,'sha256':hashlib.sha256(r.stdout).hexdigest()}
        with ThreadPoolExecutor(max_workers=3) as pool: results = list(pool.map(check, selected))
        invoke(image, 'opening', '../ja', expected=7)
        for name in ['generator.cljk',*[x.name for x in authorities]]:
            src=out/name; original=src.read_bytes()
            try:
                if name == 'claims.kotoba':
                    baseline = invoke(image, 'opening', 'en', expected=42).stdout
                    src.write_bytes(original + b'\n; harmless comment\n')
                    if invoke(image, 'opening', 'en', expected=42).stdout != baseline:
                        raise ValueError('claims.kotoba whitespace/comment invariance failed')
                    for mutated in (
                        original.replace(b'(:evidence\n', b'(:missing-evidence\n', 1),
                        original.replace(b'(:as-of "', b'(:as-of #inst "', 1),
                    ):
                        src.write_bytes(mutated); invoke(image, 'opening', 'en', expected=7)
                elif name == 'site-registries.kotoba':
                    baseline = invoke(image, 'opening', 'en', expected=42).stdout
                    src.write_bytes(original + b'\n; Phase 4A harmless comment\n')
                    if invoke(image, 'opening', 'en', expected=42).stdout != baseline:
                        raise ValueError('site-registries.kotoba whitespace/comment invariance failed')
                    for mutated in (
                        original.replace(b'(:as-of "', b'(:as-of #inst "', 1),
                        original.replace(b':registry/typed-eval', b':registry/missing-typed-eval', 1),
                    ):
                        src.write_bytes(mutated); invoke(image, 'opening', 'en', expected=7)
                else:
                    src.write_bytes(original + b' '); invoke(image, 'opening', 'en', expected=7)
            finally: src.write_bytes(original)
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
    receipt = {'status': 'PASS_NATIVE_HOME_OPENING_CHAPTERS', 'testedLocales': selected, 'inputs': pins, 'sourceLockSha256': sha(lock),
               'binarySha256': sha(image), 'observations': results, 'invalidTagRefused': True,
               'modifiedSourceRefused': True, 'modifiedAuthorityRefused': True, 'completeHomepage': False, 'siteGenerated': False,
               'translationQualityQualified': False, 'publicationQualified': False}
    (out / 'receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(receipt['status'], flush=True)

if __name__ == '__main__':
    main()
