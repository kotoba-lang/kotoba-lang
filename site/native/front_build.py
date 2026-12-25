"""Put the short front page at / and move the long page to /overview/.

This is the last step of the site build. The native program front_page renders
both pages from the finished long page of the same locale and the text data in
site/front. The same program sends links that pointed at sections of the former
home page to /overview/. Python only stages bytes, hashes and header rules.
"""
import concurrent.futures, json, os
from pathlib import Path
from build_support import ROOT, TAGS, native_run, program_image, sha, write_bytes

CSS = 'front.css'
DATA = ('front.css', 'page.edn', 'shout.kotoba', 'longest.kotoba')
RELEASE = 'amu-release.edn'  # the one place that names the released version
# Copied verbatim, digest-bound or authored elsewhere. check_front.py proves that
# none of them needs a new link, except the ontology table (see BUILD.md).
VERBATIM_KEYS = ('playFiles', 'tourFiles', 'growthFiles', 'ontologyFiles')
HEADERS = """
/front.css
  Cache-Control: public, max-age=31536000, immutable
  Content-Type: text/css; charset=utf-8

/overview/
  Cache-Control: public, no-cache

/overview/index.html
  Cache-Control: public, no-cache

/:locale/overview/
  Cache-Control: public, no-cache
"""


def home(tag): return 'index.html' if tag == 'en' else tag + '/index.html'
def overview(tag): return home(tag).replace('index.html', 'overview/index.html')


def insert_headers(text):
    at = text.rfind('\n/*\n')
    if at < 0 or '/front.css' in text: raise ValueError('unexpected _headers before the front page')
    return text[:at] + '\n' + HEADERS.strip('\n') + '\n' + text[at:]


def linked_pages(receipt):
    """Pages whose links are rewritten: everything but homes and verbatim files."""
    skip = {home(t) for t in TAGS}.union(*(receipt.get(k, []) for k in VERBATIM_KEYS))
    return sorted(n for n in receipt['files'] if n.endswith('.html') and n not in skip and not n.startswith('anatomy/'))


def run(build, folder, page, *args):
    write_bytes(folder / 'page.html', page)
    return native_run(program_image(build / 'front_page'), folder, args)


def locale_job(build, tag, css_version):
    build = Path(build); folder = build / 'front-jobs' / tag; folder.mkdir(parents=True)
    for name in DATA: write_bytes(folder / name, (ROOT / 'site/front' / name).read_bytes())
    write_bytes(folder / RELEASE, (ROOT / 'site' / RELEASE).read_bytes())
    write_bytes(folder / 'texts.edn', (ROOT / 'site/front/texts' / (tag + '.edn')).read_bytes())
    write_bytes(folder / 'corrections.edn', (ROOT / 'site/front/corrections' / (tag + '.edn')).read_bytes())
    page = (build / 'front-base-pages' / home(tag)).read_bytes()
    write_bytes(build / 'candidate' / overview(tag), run(build, folder, page, 'overview', tag))
    write_bytes(build / 'candidate' / home(tag), run(build, folder, page, 'front', tag, css_version))


def links_job(build, names, group):
    build = Path(build); folder = build / 'front-jobs' / ('links-' + str(group)); folder.mkdir(parents=True)
    for name in names:
        page = (build / 'candidate' / name).read_bytes(); new = run(build, folder, page, 'links')
        if new != page:
            write_bytes(build / 'front-base-pages' / name, page); write_bytes(build / 'candidate' / name, new)


def extend(build, jobs=1):
    build = Path(build).resolve(strict=True); candidate = build / 'candidate'
    receipt = json.loads((build / 'receipt.json').read_text())
    files = lambda: {str(p.relative_to(candidate)): sha(p) for p in sorted(candidate.rglob('*')) if p.is_file()}
    if receipt['files'] != files() or receipt.get('cljkInvoked') is not False: raise ValueError('expected an intact candidate before the front page')
    inputs = json.loads((build / 'inputs.json').read_text())
    if sha(build / 'inputs.json') != receipt['inputsSha256'] or any(sha(p) != pin for p, pin in inputs.items()): raise ValueError('input drift before the front page')
    # Pin the inputs first, so that an edit during the build is noticed at the end.
    own = [*(ROOT / 'site/front').rglob('*'), ROOT / 'site' / RELEASE, ROOT / 'site/native/front_build.py', ROOT / 'site/native/check_front.py']
    pins = {str(p): sha(p) for p in own if p.is_file() and p.name != '.DS_Store'}
    for tag in TAGS: write_bytes(build / 'front-base-pages' / home(tag), (candidate / home(tag)).read_bytes())
    folder = build / 'front-jobs/styles'; folder.mkdir(parents=True)
    write_bytes(folder / CSS, (ROOT / 'site/front/front.css').read_bytes())
    write_bytes(candidate / CSS, run(build, folder, (candidate / 'index.html').read_bytes(), 'styles'))
    version = sha(candidate / CSS)[:12]; names = linked_pages(receipt)
    with concurrent.futures.ProcessPoolExecutor(max_workers=jobs) as pool:
        work = [pool.submit(locale_job, str(build), tag, version) for tag in TAGS]
        work += [pool.submit(links_job, str(build), names[i::jobs], i) for i in range(jobs)]
        for future in work: future.result()
    write_bytes(candidate / '_headers', insert_headers((candidate / '_headers').read_text()).encode())
    folder = build / 'front-sitemap'; folder.mkdir()
    html = sorted(candidate.rglob('*.html'))
    for p in html: write_bytes(folder / 'pages' / p.relative_to(candidate), p.read_bytes())
    (folder / 'manifest.edn').write_text('[' + ' '.join(json.dumps('/pages/' + str(p.relative_to(candidate))) for p in html) + ']')
    write_bytes(candidate / 'sitemap.xml', native_run(program_image(build / 'sitemap'), folder))
    if any(sha(p) != pin for p, pin in pins.items()): raise ValueError('front page input changed during the build')
    inputs.update(pins); (build / 'inputs.json').write_text(json.dumps(inputs, indent=2) + '\n')
    base = {str(p.relative_to(build / 'front-base-pages')): sha(p) for p in sorted((build / 'front-base-pages').rglob('*.html'))}
    if any(receipt['files'][n] != pin for n, pin in base.items()): raise ValueError('front page base drift')
    receipt.update(files=files(), htmlPages=len(html), frontFiles=[CSS, *map(overview, TAGS)], frontPages=[*map(home, TAGS), *map(overview, TAGS)],
                   frontCssVersion=version, baseFilesBeforeFront=base, inputsSha256=sha(build / 'inputs.json'))
    (build / 'receipt.json').write_text(json.dumps(receipt, indent=2) + '\n')
    print('BUILT_FRONT', len(TAGS), 'locales;', len(base) - len(TAGS), 'pages relinked;', len(receipt['files']), 'total files', flush=True)
