"""Stage inputs and observe native Research page generation, never render in Python."""
import json
from pathlib import Path
from build_support import ROOT, native_run, program_image, sha, write_bytes

RESEARCH_ROUTES = (
    ('research-index', 'en', 'research/index.html'),
    ('research-index', 'ja', 'ja/research/index.html'),
    ('research', 'en', 'research/disk-format-filesystem-20261201/index.html'),
    ('research', 'ja', 'ja/research/disk-format-filesystem-20261201/index.html'),
    ('oac12', 'en', 'research/ontology-as-code-12-models-20261220/index.html'),
    ('oac12', 'ja', 'ja/research/ontology-as-code-12-models-20261220/index.html'),
    ('wt', 'en', 'research/git-worktree-disk-oac-20261220/index.html'),
    ('wt', 'ja', 'ja/research/git-worktree-disk-oac-20261220/index.html'),
)
RESEARCH_PAGES = [dest for _, _, dest in RESEARCH_ROUTES]
FORBIDDEN = (
    b'KOTOBA_',
    b'UNQUALIFIED EVIDENCE FOR TEST',
    b'UNQUALIFIED LIBRARY STATUS FOR TEST',
)


def extend(build):
    build = Path(build).resolve(strict=True)
    receipt = json.loads((build / 'receipt.json').read_text())
    candidate = build / 'candidate'
    actual = {
        str(p.relative_to(candidate)): sha(p)
        for p in candidate.rglob('*')
        if p.is_file()
    }
    if receipt['files'] != actual or receipt.get('cljkInvoked') is not False:
        raise ValueError('expected an intact native site candidate')
    inputs = json.loads((build / 'inputs.json').read_text())
    if sha(build / 'inputs.json') != receipt['inputsSha256'] or any(
        sha(path) != pin for path, pin in inputs.items()
    ):
        raise ValueError('input drift before native research extension')

    folder = build / 'research-job'
    folder.mkdir()
    data = json.loads((build / 'data.json').read_text())
    for name, path in data.items():
        write_bytes(folder / name, Path(path).read_bytes())

    article_prog = program_image(build / 'article_page')
    docs_prog = program_image(build / 'docs_page')
    for route, tag, dest in RESEARCH_ROUTES:
        raw = native_run(article_prog, folder, [route, tag])
        write_bytes(folder / 'page.html', raw)
        integrated = native_run(docs_prog, folder, ['integrate', tag, ''])
        for marker in FORBIDDEN:
            if marker in integrated:
                raise ValueError('unfilled/test fragment ' + dest)
        write_bytes(candidate / dest, integrated)

    # Re-run the existing native sitemap over the complete final page set.
    sitemap_folder = build / 'research-sitemap'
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

    research_script = (ROOT / 'site/native/research_build.py').resolve(strict=True)
    inputs[str(research_script)] = sha(research_script)
    (build / 'inputs.json').write_text(json.dumps(inputs, indent=2) + '\n')
    final = {
        str(p.relative_to(candidate)): sha(p)
        for p in sorted(candidate.rglob('*'))
        if p.is_file()
    }
    receipt.update(
        files=final,
        htmlPages=len(html),
        researchFiles=list(RESEARCH_PAGES),
        researchPages=list(RESEARCH_PAGES),
        inputsSha256=sha(build / 'inputs.json'),
    )
    (build / 'receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print(
        'BUILT_NATIVE_RESEARCH',
        len(RESEARCH_PAGES),
        'pages;',
        len(final),
        'total files',
        flush=True,
    )
    return list(RESEARCH_PAGES)
