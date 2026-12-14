"""Stage canonical S-form ontology bytes and observe native Web publication, never render in Python."""
import json
import shutil
from pathlib import Path
from build_support import Build, ROOT, native_run, program_image, sha, write_bytes

ONTOLOGY_FILES = (
    'ns/kotoba/index.html',
    'ns/kotoba.kotoba',
    'ns/kotoba/claims.kotoba',
    'ns/kotoba.jsonld',
    'ns/kotoba.ttl',
    'ns/kotoba.osdk.json',
    '.well-known/kotoba-ontology.json',
)
ONTOLOGY_PAGES = ('ns/kotoba/index.html',)
FORBIDDEN = (
    b'KOTOBA_',
    b'UNQUALIFIED EVIDENCE FOR TEST',
    b'UNQUALIFIED LIBRARY STATUS FOR TEST',
)


def validate_existing_program(program, built):
    records = []
    for folder in (program, built):
        record = json.loads((folder / 'build.json').read_text())
        if sha(program_image(folder)) != record['binarySha256'] or sha(folder / 'project.ksl') != record['sourceLockSha256']:
            raise ValueError('Ontology program/lock drift')
        records.append({k: record.get(k) for k in ('profile', 'sources', 'data')})
    if records[0] != records[1]:
        raise ValueError('existing Ontology source/data differs')


def extend(build, compiler, packager, libraries, grammar, linux_inputs=None):
    build = Path(build).resolve(strict=True)
    receipt = json.loads((build / 'receipt.json').read_text())
    candidate = build / 'candidate'
    actual = {
        str(p.relative_to(candidate)): sha(p)
        for p in candidate.rglob('*')
        if p.is_file()
    }
    if receipt['files'] != actual or receipt.get('cljkInvoked') is not False:
        raise ValueError('expected an intact native site candidate before ontology extension')
    inputs = json.loads((build / 'inputs.json').read_text())
    if sha(build / 'inputs.json') != receipt['inputsSha256'] or any(
        sha(path) != pin for path, pin in inputs.items()
    ):
        raise ValueError('input drift before native ontology extension')

    if linux_inputs:
        from linux_build import LinuxBuild
        b = LinuxBuild(build / 'ontology-build', linux_inputs, libraries, grammar)
    else:
        b = Build(build / 'ontology-build', compiler, packager, libraries, grammar)

    built = b.compile('ontology_page')
    program = build / 'ontology_page'
    if program.exists():
        validate_existing_program(program, built)
    else:
        shutil.copytree(built, program)

    core_path = (ROOT / 'lang/ontology-as-code.kotoba').resolve(strict=True)
    claims_path = (ROOT / 'lang/claims.kotoba').resolve(strict=True)
    examples_path = (ROOT / 'lang/ontology-as-code-examples.kotoba').resolve(strict=True)
    conformance_path = (ROOT / 'lang/ontology-as-code-conformance/manifest.kotoba').resolve(strict=True)
    schema_path = (ROOT / 'lang/pure-form.ipldsch').resolve(strict=True)

    for p in (
        core_path,
        claims_path,
        examples_path,
        conformance_path,
        schema_path,
        (ROOT / 'site/native/ontology_build.py').resolve(strict=True),
        (ROOT / 'site/native/check_ontology.py').resolve(strict=True),
        (ROOT / 'site/native/build-components.json').resolve(strict=True),
    ):
        b.inputs[str(p)] = sha(p)

    folder = build / 'ontology-job'
    folder.mkdir()
    write_bytes(folder / 'ontology-core.kotoba', core_path.read_bytes())
    write_bytes(folder / 'ontology-claims.kotoba', claims_path.read_bytes())
    write_bytes(folder / 'ontology-examples.kotoba', examples_path.read_bytes())
    write_bytes(folder / 'ontology-conformance-manifest.kotoba', conformance_path.read_bytes())
    write_bytes(folder / 'pure-form.ipldsch', schema_path.read_bytes())
    write_bytes(folder / 'existing-headers.txt', (candidate / '_headers').read_bytes())

    core_sha = sha(core_path)
    claims_sha = sha(claims_path)
    prog = program_image(program)

    sform_out = native_run(prog, folder, ['sform', core_sha])
    claims_out = native_run(prog, folder, ['claims', claims_sha])
    jsonld_out = native_run(prog, folder, ['jsonld', core_sha, claims_sha])
    ttl_out = native_run(prog, folder, ['turtle', core_sha, claims_sha])
    osdk_out = native_run(prog, folder, ['osdk', core_sha])
    html_out = native_run(prog, folder, ['html', core_sha, claims_sha])
    headers_out = native_run(prog, folder, ['headers'])

    write_bytes(folder / 'out-sform.kotoba', sform_out)
    write_bytes(folder / 'out-claims.kotoba', claims_out)
    write_bytes(folder / 'out-jsonld.jsonld', jsonld_out)
    write_bytes(folder / 'out-ttl.ttl', ttl_out)
    write_bytes(folder / 'out-osdk.json', osdk_out)
    write_bytes(folder / 'out-html.html', html_out)

    manifest_out = native_run(prog, folder, ['manifest'])

    outputs = {
        'ns/kotoba/index.html': html_out,
        'ns/kotoba.kotoba': sform_out,
        'ns/kotoba/claims.kotoba': claims_out,
        'ns/kotoba.jsonld': jsonld_out,
        'ns/kotoba.ttl': ttl_out,
        'ns/kotoba.osdk.json': osdk_out,
        '.well-known/kotoba-ontology.json': manifest_out,
    }
    for dest, data in outputs.items():
        for marker in FORBIDDEN:
            if marker in data:
                raise ValueError('unfilled/test fragment ' + dest)
        write_bytes(candidate / dest, data)

    write_bytes(candidate / '_headers', headers_out)

    # Re-run the existing native sitemap over the complete final page set.
    sitemap_folder = build / 'ontology-sitemap'
    sitemap_folder.mkdir()
    html = sorted(candidate.rglob('*.html'))
    for p in html:
        write_bytes(sitemap_folder / 'pages' / p.relative_to(candidate), p.read_bytes())
    (sitemap_folder / 'manifest.edn').write_text(
        '['
        + ' '.join(
            json.dumps('/pages/' + str(p.relative_to(candidate))) for p in html
        )
        + ']'
    )
    write_bytes(
        candidate / 'sitemap.xml',
        native_run(program_image(build / 'sitemap'), sitemap_folder),
    )

    b.finish()
    for path, pin in b.inputs.items():
        if path in inputs and inputs[path] != pin:
            raise ValueError('shared base/Ontology input drift ' + path)
        inputs[path] = pin
    (build / 'inputs.json').write_text(json.dumps(inputs, indent=2) + '\n')

    final = {
        str(p.relative_to(candidate)): sha(p)
        for p in sorted(candidate.rglob('*'))
        if p.is_file()
    }
    receipt.update(
        files=final,
        htmlPages=len(html),
        ontologyFiles=list(ONTOLOGY_FILES),
        ontologyPages=list(ONTOLOGY_PAGES),
        inputsSha256=sha(build / 'inputs.json'),
    )
    (build / 'receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(
        'BUILT_NATIVE_ONTOLOGY',
        len(ONTOLOGY_FILES),
        'files;',
        len(final),
        'total files',
        flush=True,
    )
    return list(ONTOLOGY_FILES)
