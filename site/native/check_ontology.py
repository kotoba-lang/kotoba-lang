#!/usr/bin/env python3
"""Observe native /ns/kotoba and /.well-known/kotoba-ontology.json publication and refusal controls."""
import argparse
import hashlib
import json
import shutil
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urlsplit
from build_support import ROOT, native_run, program_image, sha, write_bytes
from ontology_build import ONTOLOGY_FILES, ONTOLOGY_PAGES

B32 = 'abcdefghijklmnopqrstuvwxyz234567'


def base32_encode(data: bytes) -> str:
    acc = 0
    bits = 0
    out = []
    for b in data:
        acc = (acc << 8) | b
        bits += 8
        while bits >= 5:
            bits -= 5
            out.append(B32[(acc >> bits) & 31])
    if bits > 0:
        out.append(B32[(acc << (5 - bits)) & 31])
    return ''.join(out)


def dag_cbor_head(major: int, n: int) -> bytes:
    m = major << 5
    if n < 24:
        return bytes([m | n])
    if n < 0x100:
        return bytes([m | 24, n])
    if n < 0x10000:
        return bytes([m | 25]) + n.to_bytes(2, 'big')
    if n < 0x100000000:
        return bytes([m | 26]) + n.to_bytes(4, 'big')
    return bytes([m | 27]) + n.to_bytes(8, 'big')


def sform_to_dag_cbor_cid(src: str) -> str:
    """Independent Python verifier computing canonical DAG-CBOR CIDv1 of a pure Kotoba S-form."""
    n = len(src)

    def skip(i):
        while i < n:
            if src[i] in ' \t\r\n':
                i += 1
            elif src[i] == ';':
                while i < n and src[i] != '\n':
                    i += 1
            else:
                break
        return i

    def parse(i, top_level=False):
        i = skip(i)
        if i >= n:
            raise ValueError('unexpected EOF')
        c = src[i]
        if c == '"':
            j = i + 1
            out = []
            while j < n:
                ch = src[j]
                if ch == '\\':
                    j += 1
                    ec = src[j]
                    out.append({'\"': '\"', '\\': '\\', '/': '/', 'n': '\n', 'r': '\r', 't': '\t', 'b': '\b', 'f': '\f'}[ec])
                    j += 1
                elif ch == '"':
                    raw = ''.join(out).encode('utf-8')
                    return dag_cbor_head(3, len(raw)) + raw, j + 1
                else:
                    out.append(ch)
                    j += 1
            raise ValueError('unterminated string')
        if c == '(':
            j = skip(i + 1)
            items = []
            while j < n and src[j] != ')':
                item, j = parse(j)
                items.append(item)
                j = skip(j)
            if j >= n:
                raise ValueError('unterminated list')
            return dag_cbor_head(4, len(items)) + b''.join(items), j + 1
        if c == '[':
            j = skip(i + 1)
            items = []
            while j < n and src[j] != ']':
                item, j = parse(j)
                items.append(item)
                j = skip(j)
            if j >= n:
                raise ValueError('unterminated vector')
            return b'\xa1\x63vec' + dag_cbor_head(4, len(items)) + b''.join(items), j + 1
        if c == '#' and i + 1 < n and src[i + 1] == '{':
            j = skip(i + 2)
            items = []
            while j < n and src[j] != '}':
                item, j = parse(j)
                items.append(item)
                j = skip(j)
            if j >= n:
                raise ValueError('unterminated set')
            items.sort()
            return b'\xa1\x63set' + dag_cbor_head(4, len(items)) + b''.join(items), j + 1
        if c == '{':
            j = skip(i + 1)
            pairs = []
            while j < n and src[j] != '}':
                k, j = parse(j)
                v, j = parse(j)
                pairs.append((k, v))
                j = skip(j)
            if j >= n:
                raise ValueError('unterminated map')
            pairs.sort(key=lambda kv: kv[0])
            return b'\xa1\x63map' + dag_cbor_head(4, len(pairs)) + b''.join(b'\x82' + k + v for k, v in pairs), j + 1
        if c in "'`~@^\\#)]}":
            raise ValueError(f'non-pure-form token {c!r} at {i}')
        j = i
        while j < n and src[j] not in ' \t\r\n()[]{};"':
            j += 1
        tok = src[i:j]
        if tok == 'true':
            return b'\xf5', j
        if tok == 'false':
            return b'\xf4', j
        if tok == 'nil':
            if top_level:
                raise ValueError('bare top-level nil')
            return b'\xf6', j
        if tok.startswith(':'):
            raw = tok[1:].encode('utf-8')
            return b'\xa1\x62kw' + dag_cbor_head(3, len(raw)) + raw, j
        if tok.lstrip('-').isdigit() and tok != '-':
            v = int(tok)
            return (dag_cbor_head(1, -1 - v) if v < 0 else dag_cbor_head(0, v)), j
        raw = tok.encode('utf-8')
        return b'\xa1\x63sym' + dag_cbor_head(3, len(raw)) + raw, j

    block, end = parse(0, top_level=True)
    if skip(end) != n:
        raise ValueError('trailing tokens after top-level form')
    digest = hashlib.sha256(block).digest()
    return 'b' + base32_encode(b'\x01\x71\x12\x20' + digest)


class OntologyHtmlObserver(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.links = []
        self.anchors = []
        self.ids = set()
        self.scripts = []
        self.h1 = 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if 'id' in a:
            self.ids.add(a['id'])
        if tag == 'link':
            self.links.append(a)
        elif tag == 'a':
            self.anchors.append(a)
        elif tag == 'script':
            self.scripts.append(a)
        elif tag == 'h1':
            self.h1 += 1


def parse_edn_or_sform(src: str):
    """Minimal deterministic reader for pure Kotoba S-forms and legacy EDN."""
    n = len(src)

    def skip(i):
        while i < n:
            if src[i] in ' \t\r\n,':
                i += 1
            elif src[i] == ';':
                while i < n and src[i] != '\n':
                    i += 1
            else:
                break
        return i

    def read_one(i):
        i = skip(i)
        if i >= n:
            raise ValueError('unexpected EOF')
        c = src[i]
        if c == '"':
            j = i + 1
            out = []
            while j < n:
                ch = src[j]
                if ch == '\\':
                    j += 1
                    ec = src[j]
                    out.append({'\"': '\"', '\\': '\\', '/': '/', 'n': '\n', 'r': '\r', 't': '\t', 'b': '\b', 'f': '\f'}[ec])
                    j += 1
                elif ch == '"':
                    return ''.join(out), j + 1
                else:
                    out.append(ch)
                    j += 1
            raise ValueError('unterminated string')
        if c == '(':
            j = skip(i + 1)
            items = []
            while j < n and src[j] != ')':
                v, j = read_one(j)
                items.append(v)
                j = skip(j)
            if j >= n:
                raise ValueError('unterminated list')
            return ('list', items), j + 1
        if c == '[':
            j = skip(i + 1)
            items = []
            while j < n and src[j] != ']':
                v, j = read_one(j)
                items.append(v)
                j = skip(j)
            if j >= n:
                raise ValueError('unterminated vector')
            return items, j + 1
        if c == '#' and i + 1 < n and src[i + 1] == '{':
            j = skip(i + 2)
            items = []
            while j < n and src[j] != '}':
                v, j = read_one(j)
                items.append(v)
                j = skip(j)
            if j >= n:
                raise ValueError('unterminated set')
            return ('set', items), j + 1
        if c == '{':
            j = skip(i + 1)
            m = {}
            while j < n and src[j] != '}':
                k, j = read_one(j)
                v, j = read_one(j)
                m[k] = v
                j = skip(j)
            if j >= n:
                raise ValueError('unterminated map')
            return m, j + 1
        j = i
        while j < n and src[j] not in ' \t\r\n,()[]{};"':
            j += 1
        tok = src[i:j]
        if tok == 'true':
            return True, j
        if tok == 'false':
            return False, j
        if tok == 'nil':
            return None, j
        if tok.lstrip('-').isdigit() and tok != '-':
            return int(tok), j
        return tok, j

    val, end = read_one(0)
    if skip(end) != n:
        raise ValueError('trailing tokens')
    return val


def verify_legacy_edn_equivalence(claims_src: str):
    """Fail-closed semantic equivalence check between lang/claims.kotoba SSOT and legacy .edn files."""
    root = parse_edn_or_sform(claims_src)
    if not (isinstance(root, tuple) and root[0] == 'list' and len(root[1]) >= 2 and root[1][0] == 'ontology'):
        raise ValueError('lang/claims.kotoba root is not (ontology ...)')
    hdr = {}
    safety_claims = []
    product_claims = []
    for item in root[1][2:]:
        if not (isinstance(item, tuple) and item[0] == 'list' and item[1]):
            continue
        head = item[1][0]
        if isinstance(head, str) and head.startswith(':') and len(item[1]) == 2:
            hdr[head] = item[1][1]
        elif head == 'claim' and len(item[1]) >= 3:
            cid = item[1][1]
            clauses = {}
            for cl in item[1][2:]:
                if isinstance(cl, tuple) and cl[0] == 'list' and len(cl[1]) == 2 and isinstance(cl[1][0], str):
                    clauses[cl[1][0]] = cl[1][1]
            kind = clauses.get(':kind')
            if kind == ':safety-claim':
                neg_refs = []
                for loc in clauses.get(':negative-evidence', []):
                    lm = {c[1][0]: c[1][1] for c in loc[1][1:] if isinstance(c, tuple) and c[0] == 'list' and len(c[1]) == 2}
                    neg_refs.append(lm[':source-ref'])
                safety_claims.append({
                    ':id': cid,
                    ':claim': clauses[':statement'],
                    ':owner': clauses[':owner'],
                    ':tcb': clauses[':tcb'],
                    ':negative-evidence': neg_refs,
                    ':residual-risk': clauses[':residual-risk'],
                })
            elif kind == ':product-claim':
                ev_refs = []
                for loc in clauses.get(':evidence', []):
                    lm = {c[1][0]: c[1][1] for c in loc[1][1:] if isinstance(c, tuple) and c[0] == 'list' and len(c[1]) == 2}
                    ev_refs.append(lm[':source-ref'])
                product_claims.append({
                    ':id': cid,
                    ':status': clauses[':qualification'],
                    ':headline': clauses[':headline'],
                    ':body': clauses[':statement'],
                    ':evidence': ev_refs,
                })
            else:
                raise ValueError(('unexpected claim kind in lang/claims.kotoba', cid, kind))

    legacy_safety = parse_edn_or_sform((ROOT / 'lang/safety-claims.edn').read_text())
    legacy_defaults = parse_edn_or_sform((ROOT / 'lang/product-defaults.edn').read_text())
    if (hdr.get(':safety-claims-as-of') != legacy_safety.get(':kotoba.lang.safety-claims/as-of') or
            hdr.get(':safety-claims-qualification') != legacy_safety.get(':kotoba.lang.safety-claims/qualification') or
            safety_claims != legacy_safety.get(':claims')):
        raise ValueError('semantic drift between lang/claims.kotoba (:safety-claim) and legacy lang/safety-claims.edn')
    if (hdr.get(':product-defaults-as-of') != legacy_defaults.get(':as-of') or
            product_claims != legacy_defaults.get(':claims')):
        raise ValueError('semantic drift between lang/claims.kotoba (:product-claim) and legacy lang/product-defaults.edn')
    return {
        'safetyClaimsCount': len(safety_claims),
        'productDefaultsCount': len(product_claims),
        'safetyClaimSlugs': [c[':id'][1:] for c in safety_claims],
        'productDefaultSlugs': [c[':id'][1:] for c in product_claims],
    }


def observe_ontology(build: Path):
    candidate = build / 'candidate'
    receipt = json.loads((build / 'receipt.json').read_text())
    if receipt.get('ontologyFiles') != list(ONTOLOGY_FILES) or receipt.get('ontologyPages') != list(ONTOLOGY_PAGES):
        raise ValueError('ontology route set mismatch in receipt')
    files = receipt['files']
    for rel in ONTOLOGY_FILES:
        p = candidate / rel
        if not p.is_file() or sha(p) != files.get(rel):
            raise ValueError('ontology file missing or hash drift: ' + rel)

    core_src = (ROOT / 'lang/ontology-as-code.kotoba').read_text()
    claims_src = (ROOT / 'lang/claims.kotoba').read_text()
    examples_src = (ROOT / 'lang/ontology-as-code-examples.kotoba').read_text()
    manifest_src = (ROOT / 'lang/ontology-as-code-conformance/manifest.kotoba').read_text()

    expected_core_cid = sform_to_dag_cbor_cid(core_src)
    expected_claims_cid = sform_to_dag_cbor_cid(claims_src)
    expected_examples_cid = sform_to_dag_cbor_cid(examples_src)
    expected_manifest_cid = sform_to_dag_cbor_cid(manifest_src)

    if (candidate / 'ns/kotoba.kotoba').read_bytes() != (ROOT / 'lang/ontology-as-code.kotoba').read_bytes():
        raise ValueError('/ns/kotoba.kotoba drifted from lang/ontology-as-code.kotoba')
    if (candidate / 'ns/kotoba/claims.kotoba').read_bytes() != (ROOT / 'lang/claims.kotoba').read_bytes():
        raise ValueError('/ns/kotoba/claims.kotoba drifted from lang/claims.kotoba')

    manifest = json.loads((candidate / '.well-known/kotoba-ontology.json').read_text())
    if manifest.get('schemaVersion') != 'kotoba/oac/v1':
        raise ValueError('unexpected ontology manifest schemaVersion')
    if manifest.get('iriBase') != 'https://kotoba-lang.org/ns/kotoba#':
        raise ValueError('unexpected ontology manifest iriBase')
    if manifest.get('ontologyCid') != expected_core_cid:
        raise ValueError(('ontologyCid mismatch', manifest.get('ontologyCid'), expected_core_cid))
    if manifest.get('claimsOntologyCid') != expected_claims_cid:
        raise ValueError(('claimsOntologyCid mismatch', manifest.get('claimsOntologyCid'), expected_claims_cid))
    if manifest.get('examplesOntologyCid') != expected_examples_cid:
        raise ValueError(('examplesOntologyCid mismatch', manifest.get('examplesOntologyCid'), expected_examples_cid))
    if manifest.get('conformanceManifestCid') != expected_manifest_cid:
        raise ValueError(('conformanceManifestCid mismatch', manifest.get('conformanceManifestCid'), expected_manifest_cid))
    if manifest.get('identityBoundary') != {'dataIsNotAuthority': True, 'payloadV2Modified': False, 'cidKindsDisjoint': True}:
        raise ValueError('unexpected identityBoundary in ontology manifest')

    route_to_file = {
        '/ns/kotoba.kotoba': 'ns/kotoba.kotoba',
        '/ns/kotoba/claims.kotoba': 'ns/kotoba/claims.kotoba',
        '/ns/kotoba/': 'ns/kotoba/index.html',
        '/ns/kotoba.jsonld': 'ns/kotoba.jsonld',
        '/ns/kotoba.ttl': 'ns/kotoba.ttl',
        '/ns/kotoba.osdk.json': 'ns/kotoba.osdk.json',
    }
    reps = manifest.get('representations', [])
    if len(reps) != len(route_to_file):
        raise ValueError('unexpected representation count in ontology manifest')
    for rep in reps:
        rel = route_to_file.get(rep['route'])
        if not rel or rep['sha256'] != sha(candidate / rel):
            raise ValueError(('representation digest drift', rep))

    jsonld = json.loads((candidate / 'ns/kotoba.jsonld').read_text())
    graph = jsonld.get('@graph', [])
    if not graph or graph[0].get('kotoba:ontologyCid') != expected_core_cid:
        raise ValueError('JSON-LD ontologyCid mismatch')
    if len(graph) < 100:
        raise ValueError('JSON-LD graph unexpectedly small')

    osdk = json.loads((candidate / 'ns/kotoba.osdk.json').read_text())
    if osdk.get('ontologyCid') != expected_core_cid or not osdk.get('lossDeclaration'):
        raise ValueError('OSDK projection missing ontologyCid or lossDeclaration')
    if len(osdk.get('objectTypes', [])) < 10 or len(osdk.get('linkTypes', [])) < 5:
        raise ValueError('OSDK projection missing ObjectTypes or LinkTypes')

    ttl = (candidate / 'ns/kotoba.ttl').read_text()
    if '@prefix kotoba: <https://kotoba-lang.org/ns/kotoba#> .' not in ttl or expected_core_cid not in ttl:
        raise ValueError('Turtle projection missing prefix or ontologyCid')

    html_text = (candidate / 'ns/kotoba/index.html').read_text()
    obs = OntologyHtmlObserver()
    obs.feed(html_text)
    obs.close()
    if obs.h1 != 1 or obs.scripts:
        raise ValueError('ns/kotoba/index.html heading or unexpected script')
    if expected_core_cid not in html_text or expected_claims_cid not in html_text:
        raise ValueError('ns/kotoba/index.html missing computed DAG-CBOR CIDs')
    for required_id in ('ProgramVersion', 'SafetyClaim', 'ProductDefault', 'ActionContract', 'claim/t3-confinement', 'product-default/auth'):
        if required_id not in obs.ids:
            raise ValueError('ns/kotoba/index.html missing required anchor: ' + required_id)
    for a in obs.anchors:
        href = a.get('href', '')
        if href.startswith('/'):
            sp = urlsplit(href).path
            if sp != '/' and sp.lstrip('/') not in files and (sp.rstrip('/') + '/index.html').lstrip('/') not in files:
                raise ValueError(('ns/kotoba broken same-origin route', href))

    headers = (candidate / '_headers').read_text()
    for needed in ('/ns/kotoba.kotoba', 'application/vnd.kotoba.form; charset=utf-8', '/ns/kotoba.jsonld', 'application/ld+json; charset=utf-8', '/ns/kotoba.ttl', 'text/turtle; charset=utf-8', '/.well-known/kotoba-ontology.json'):
        if needed not in headers:
            raise ValueError('_headers missing ontology header rule: ' + needed)

    equiv = verify_legacy_edn_equivalence(claims_src)
    home_obs = OntologyHtmlObserver()
    home_obs.feed((candidate / 'index.html').read_text())
    home_obs.close()
    home_hrefs = {a.get('href', '') for a in home_obs.anchors}
    if '/ns/kotoba/claims.kotoba' not in home_hrefs:
        raise ValueError('homepage missing direct /ns/kotoba/claims.kotoba link')
    for slug in equiv['safetyClaimSlugs']:
        anchor = 'claim/' + slug
        if anchor not in obs.ids or ('/ns/kotoba/#' + anchor) not in home_hrefs:
            raise ValueError(('homepage/ontology safety claim anchor mismatch', anchor))
    for slug in equiv['productDefaultSlugs']:
        anchor = 'product-default/' + slug
        if anchor not in obs.ids or ('/ns/kotoba/#' + anchor) not in home_hrefs:
            raise ValueError(('homepage/ontology product-default anchor mismatch', anchor))

    return {
        'files': len(ONTOLOGY_FILES),
        'ontologyCid': expected_core_cid,
        'claimsOntologyCid': expected_claims_cid,
        'jsonldNodes': len(graph),
        'osdkObjectTypes': len(osdk['objectTypes']),
        'sameOriginLinksVerified': True,
        'cidMatchesCanonicalDagCbor': True,
        'legacyEdnSemanticEquivalence': True,
        'homeClaimAnchorsVerified': equiv['safetyClaimsCount'] + equiv['productDefaultsCount'],
    }


def controls(build: Path):
    folder = build / 'ontology-controls'
    if folder.exists():
        shutil.rmtree(folder)
    shutil.copytree(build / 'ontology_page', folder)
    image = program_image(folder)
    results = []

    def run(name, args, expected):
        raw = native_run(image, folder, args, expected=expected)
        if expected == 7 and raw:
            raise ValueError('refusal emitted stdout: ' + name)
        results.append({'name': name, 'exit': expected, 'passed': True})

    core_path = folder / 'ontology-core.kotoba'
    claims_path = folder / 'ontology-claims.kotoba'
    write_bytes(core_path, (ROOT / 'lang/ontology-as-code.kotoba').read_bytes())
    write_bytes(claims_path, (ROOT / 'lang/claims.kotoba').read_bytes())

    # 1. Unknown mode refused
    run('unknown-mode', ['unknown'], 7)
    # 2. Tampered pin refused
    run('source-pin-mismatch', ['sform', '0' * 64], 7)
    # 3. Non-pure-form syntax (#inst) refused even with matching SHA-256 pin
    bad_pure = b'(ontology bad (:created #inst "2026-12-14"))\n'
    core_path.write_bytes(bad_pure)
    run('non-pure-form-syntax-refused', ['sform', hashlib.sha256(bad_pure).hexdigest()], 7)
    # 4. Non-ontology top-level form refused even with matching SHA-256 pin
    bad_root = b'(defn not-an-ontology [] 42)\n'
    core_path.write_bytes(bad_root)
    run('non-ontology-root-refused', ['sform', hashlib.sha256(bad_root).hexdigest()], 7)

    return results


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--build', type=Path, required=True)
    a = p.parse_args()
    build = a.build.resolve(strict=True)
    before = {str(x.relative_to(build / 'candidate')): sha(x) for x in (build / 'candidate').rglob('*') if x.is_file()}
    observed = observe_ontology(build)
    cases = controls(build)
    after = {str(x.relative_to(build / 'candidate')): sha(x) for x in (build / 'candidate').rglob('*') if x.is_file()}
    if before != after:
        raise ValueError('Ontology controls changed candidate')
    result = {
        'status': 'PASS_NATIVE_ONTOLOGY',
        'buildReceiptSha256': sha(build / 'receipt.json'),
        'files': list(ONTOLOGY_FILES),
        'observation': observed,
        'controls': cases,
        'candidateUnchanged': True,
        'rendererManifestSha256': sha(build / 'ontology_page/build.json'),
    }
    (build / 'ontology-validation.json').write_text(json.dumps(result, indent=2) + '\n')
    print(result['status'], observed)


if __name__ == '__main__':
    main()
