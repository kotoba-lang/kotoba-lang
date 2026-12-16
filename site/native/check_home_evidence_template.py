#!/usr/bin/env python3
"""Check the last native homepage chapter against their source-derived references."""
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
MODULES = ['home_evidence_template', 'home_claims', 'home_contents', 'home_section', 'source_concat', 'locale_tree', 'locale_filter', 'locale_message', 'locale_catalog', 'locale_placeholders', 'locale_links', 'locale_rebase', 'input']

def sha(p):
    return hashlib.sha256(p.read_bytes()).hexdigest()

def chapters(html, fragment):
    tree=Tree();tree.feed(html);tree.close();found=[]
    def walk(node):
        if not isinstance(node,list):return
        if node[0]=='div' and dict(node[1]).get('class')=='kot-chapter-block':found.append(node);return
        for child in node[2]:walk(child)
    walk(tree.root)
    if len(tree.stack)!=1 or len(found)!=(1 if fragment else 5):raise ValueError('expected chapter blocks')
    node=found[0] if fragment else found[2]
    if fragment:
        provenance_links = 0
        claim_links = 0
        def unwrap_claims(n):
            nonlocal provenance_links, claim_links
            if not isinstance(n, list): return n
            attrs = dict(n[1])
            href = attrs.get('href', '')
            if n[0] == 'a' and href == '/ns/kotoba/claims.kotoba' and len(n[2]) == 1:
                child = n[2][0]
                if isinstance(child, list) and child[0] == 'code' and child[2] == ['lang/claims.kotoba']:
                    provenance_links += 1
                    return ['code', child[1], ['lang/safety-claims.edn']]
            if n[0] == 'a' and href.startswith('/ns/kotoba/#claim/') and len(n[2]) == 1:
                child = n[2][0]
                if isinstance(child, list) and child[0] == 'span':
                    claim_links += 1
                    return child
            n[2] = [unwrap_claims(c) for c in n[2]]
            return n
        node = unwrap_claims(node)
        if provenance_links != 1 or claim_links < 1:
            raise ValueError(('missing Phase 3 S-form provenance or claim anchor links', provenance_links, claim_links))
    if not fragment:
        matches=[i for i,c in enumerate(node[2]) if isinstance(c,list) and c[0]=='section' and dict(c[1]).get('id')=='benchmark']
        if len(matches)!=1:raise ValueError('benchmark slot missing')
        node[2][matches[0]]='KOTOBA_BENCHMARK_SLOT'
    return normalize(node)

def main():
    ap = argparse.ArgumentParser(description=__doc__)
    for name in ('compiler', 'packager', 'sha256-source', 'html-core', 'html-hiccup', 'dds-components', 'output'):
        ap.add_argument('--' + name, type=Path, required=True)
    ap.add_argument('--tag', choices=TAGS)
    a = ap.parse_args()
    selected = [a.tag] if a.tag else TAGS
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
    source += [(ROOT / 'test/site/native/home_evidence_template_file.kotoba', 'src/site/native/home_evidence_template_file.kotoba'),
               (sha_source, 'src/multiformats/sha256.kotoba'), (core, 'src/html_core.kotoba'), (components, 'src/components.kotoba'),
               (hiccup, 'src/html_hiccup.kotoba')]
    catalogs = [ROOT / 'site/i18n' / (tag + '.json') for tag in TAGS]
    references = [ROOT / 'site/dist' / ('' if tag == 'en' else tag) / 'index.html' for tag in TAGS]
    authorities = [ROOT/'site/benchmarks/embench-c-parity-20261015.json',ROOT/'lang/claims.kotoba',ROOT/'lang/site-registries.kotoba']
    pinned = {
        'embench-c-parity-20261015.json': '6352f6e90e7b456b77cbddc1edc2a91bfc3bd9f9a5f98dcc22fa788d51923411',
    }
    if any(sha(x) != pinned[x.name] for x in authorities if x.name in pinned): raise ValueError('authority drift')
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
    for authority,name in zip(authorities,('embench-parity.json','claims.kotoba','site-registries.kotoba')): shutil.copyfile(authority,out/name)
    lock = out / 'project.ksl'
    lock.write_text('KSL1\nentry /src/site/native/home_evidence_template_file.kotoba\nroot /src\n' +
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
        invoke(compiler, 'compile', '/src/site/native/home_evidence_template_file.kotoba', '--target', 'aarch64-macos',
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
            r = invoke(image, tag, expected=42)
            reference = ROOT / 'site/dist' / ('' if tag == 'en' else tag) / 'index.html'
            if chapters(r.stdout.decode(), True) != chapters(reference.read_text(), False): raise ValueError(('chapter mismatch',tag))
            print(tag, 'closing chapter pass', flush=True)
            return {'tag':tag,'sha256':hashlib.sha256(r.stdout).hexdigest()}
        with ThreadPoolExecutor(max_workers=3) as pool: results = list(pool.map(check, selected))
        invoke(image, '../ja', expected=7)
        for name in ('generator.cljk','embench-parity.json','claims.kotoba','site-registries.kotoba'):
            src=out/name; original=src.read_bytes()
            try:
                if name == 'claims.kotoba':
                    baseline = invoke(image, 'en', expected=42).stdout
                    src.write_bytes(original + b'\n; harmless comment\n')
                    if invoke(image, 'en', expected=42).stdout != baseline:
                        raise ValueError('claims.kotoba whitespace/comment invariance failed')
                    for mutated in (
                        original.replace(b'(:tcb', b'(:missing-tcb', 1),
                        original.replace(b'(:as-of "', b'(:as-of #inst "', 1),
                    ):
                        src.write_bytes(mutated); invoke(image, 'en', expected=7)
                elif name == 'site-registries.kotoba':
                    baseline = invoke(image, 'en', expected=42).stdout
                    src.write_bytes(original + b'\n; Phase 4A harmless comment\n')
                    if invoke(image, 'en', expected=42).stdout != baseline:
                        raise ValueError('site-registries.kotoba whitespace/comment invariance failed')
                    for mutated in (
                        original.replace(b'(:as-of "', b'(:as-of #inst "', 1),
                        original.replace(b':registry/docs-release', b':registry/missing-docs-release', 1),
                    ):
                        src.write_bytes(mutated); invoke(image, 'en', expected=7)
                else:
                    src.write_bytes(original + b' '); invoke(image, 'en', expected=7)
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
    receipt = {'status': 'PASS_NATIVE_HOME_EVIDENCE_TEMPLATE', 'testedLocales': selected, 'inputs': pins, 'sourceLockSha256': sha(lock),
               'binarySha256': sha(image), 'observations': results, 'invalidTagRefused': True,
               'modifiedSourceRefused': True, 'modifiedAuthorityRefused': True, 'unfilledBenchmarkSlot': True, 'completeHomepage': False, 'siteGenerated': False,
               'translationQualityQualified': False, 'publicationQualified': False}
    (out / 'receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(receipt['status'], flush=True)

if __name__ == '__main__':
    main()
