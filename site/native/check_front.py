#!/usr/bin/env python3
"""Check the short front page and /overview/ in one built candidate.

Offline part (always): page structure, links, sizes, texts and numbers in all
locales, and a comparison of every changed page with its copy from before the
front page step. --amu runs the sample program. --online reads the published
results again at their pinned commit and asks every outside link for an answer.
This observer never writes to the candidate.
"""
import argparse, concurrent.futures, hashlib, json, re, statistics, subprocess, tempfile, urllib.error, urllib.request
from collections import Counter
from html import unescape
from html.parser import HTMLParser
from pathlib import Path
from build_support import ROOT, TAGS, native_run, program_image, sha, write_bytes
from front_build import DATA, RELEASE, VERBATIM_KEYS, home, overview

ORIGIN = 'https://kotoba-lang.org'
SECTIONS = ('top', 'tool', 'benchmark', 'embench', 'proofs', 'agents', 'start', 'missing', 'next')
LIMIT = 60 * 1024
GUARD = '\n\npre,code,kbd,samp{direction:ltr;unicode-bidi:isolate}pre{text-align:left}'
FRONT = ROOT / 'site/front'
OTHERS = [t for t in TAGS if t not in ('en', 'ja')]


def need(ok, *why):
    if not ok: raise ValueError(('front page',) + why)


class Page(HTMLParser):
    """Records tags, text and the few regions the checks look at."""
    KEPT = {'body', 'front-ask', 'front-refusal', 'front-run', 'front-bars', '#front-program', '#front-tool', '#front-install'}
    VOID = {'meta', 'link', 'img', 'input', 'br', 'hr', 'source'}

    def __init__(self, html):
        super().__init__(convert_charrefs=True)
        self.events, self.ids, self.links, self.text, self.stack = [], [], [], {}, []
        self.feed(html); self.close(); self.text = {k: ''.join(v) for k, v in self.text.items()}

    def handle_starttag(self, tag, attrs):
        self.events.append((tag, attrs)); a = dict(attrs)
        if tag not in self.VOID: 
            self.stack.append((tag, self.KEPT & {tag, *a.get('class', '').split(), '#' + a.get('id', '')}))
        if 'id' in a: self.ids.append(a['id'])
        if tag in ('a', 'link') and a.get('href') is not None: self.links.append((tag, a))

    def handle_endtag(self, tag):
        self.events.append(('/' + tag,))
        if any(t == tag for t, _ in self.stack):
            while self.stack.pop()[0] != tag: pass

    def handle_data(self, data):
        self.events.append(data)
        for _, kept in self.stack:
            for key in kept: self.text.setdefault(key, []).append(data)


def edn_strings(path):
    text = Path(path).read_text()
    text = re.sub(r'\{:id "([a-z]+)" :text ', r':missing-\1 ', text)  # the rows of "What is missing"
    pairs = re.findall(r':([a-z0-9-]+) "((?:[^"\\]|\\.)*)"', text)
    need(len(pairs) == len(dict(pairs)), 'duplicate key', str(path))
    return {k: json.loads('"' + v + '"') for k, v in pairs}


def missing_shown(page_edn):
    """The keys of the "What is missing" lines that the page shows."""
    return ['missing-' + i for i in re.findall(r'\{:id "([a-z]+)" :link "', page_edn)]


def prefix(tag): return '/' if tag == 'en' else '/' + tag + '/'
def bilingual(tag, path): return ('/ja/' if tag == 'ja' else '/') + path
def home_tag(path): return next((t for t in TAGS if prefix(t) == path), None)


# Expected link changes, written independently of the Kotoba program.
def expected_link(href, tag, page, hreflang=None):
    """page: 'links' (other pages) or 'overview' (the moved page)."""
    far = href.startswith(ORIGIN); path, mark, fragment = (href[len(ORIGIN):] if far else href).partition('#')
    target = home_tag(path) if path else None; out = href
    if page == 'links':
        if target and mark:
            if hreflang and fragment == 'start': out = prefix(target) + 'overview/#start'
            elif fragment == 'play': out = bilingual(target, 'play/')
            elif fragment not in ('top', 'start'): out = prefix(target) + 'overview/#' + fragment
            if far and out != href: out = ORIGIN + out
        return out
    if href == '#top': return prefix(tag)
    if target and not mark: return href + 'overview/'
    if target and fragment == 'start': return prefix(target) + 'overview/#start'
    if href.startswith('./'): return href[1:]
    if re.match(r'[a-z]+:|/|#', href): return href
    return '/' + href


def corrections(tag):
    """[(name, times, old, new)] of the statements corrected on the long page."""
    text = (FRONT / 'corrections' / (tag + '.edn')).read_text()
    rows = re.findall(r'\{:name ("[^"]+") :times (\d+)\n  :old ("(?:[^"\\]|\\.)*")\n  :new ("(?:[^"\\]|\\.)*")\}', text)
    need(len(rows) == text.count(':name '), 'corrections format', tag)
    return [(json.loads(n), int(c), json.loads(o), json.loads(w)) for n, c, o, w in rows]


def uncorrected(html, tag):
    """The corrected page with the old statements put back: nothing else may differ."""
    for name, times, old, new in corrections(tag):
        need(old not in html and html.count(new) == times, 'correction', tag, name)
        html = html.replace(new, old)
    return html


def compare(before, after, tag, page, note=None):
    a, b = Page(before).events, Page(after).events
    if page == 'overview':
        # The October note: only its text differs, its link and its place do not.
        def october(events):
            panel = next(i for i, e in enumerate(events) if isinstance(e, tuple) and len(e) == 2 and 'kot-speed' in dict(e[1]).get('class', '').split())
            at = max(i for i, e in enumerate(events[:panel]) if isinstance(e, tuple) and len(e) == 2 and e[0] == 'p')
            link = next(i for i, e in enumerate(events) if i > at and isinstance(e, tuple) and len(e) == 2 and e[0] == 'a')
            need(events[panel - 1] == ('/p',) and link < panel and '/reproduce-20261015/' in dict(events[link][1])['href'], 'Embench note place', tag)
            return at, link, ''.join(e for e in events[at:link] if isinstance(e, str)).strip()
        (at, link, _), (new_at, new_link, text) = october(a), october(b)
        need(text == note.replace('`', '') and b[new_at] == ('p', [('class', 'kot-caption kot-muted')]), 'Embench note text', tag, text)
        a = a[:at] + a[link:]; b = b[:new_at] + b[new_link:]
    need(len(a) == len(b), 'page structure changed', tag, page); changed = 0
    for x, y in zip(a, b):
        if x == y: continue
        need(isinstance(x, tuple) and isinstance(y, tuple) and len(x) == len(y) == 2 and x[0] == y[0], 'page content changed', tag, page, str(x)[:80], str(y)[:80])
        attrs = dict(x[1]); want = []
        for k, v in x[1]:
            if k == 'href': v = expected_link(v, tag, page, attrs.get('hreflang'))
            if page == 'overview' and k == 'src' and v.startswith('kotoba-'): v = '/' + v
            if page == 'overview' and k == 'content' and attrs.get('property') == 'og:url': v += 'overview/'
            want.append((k, v))
        need(want == y[1], 'unexpected attribute change', tag, page, str(x)[:160], str(y)[:160]); changed += 1
    return changed


# Tokens that must be the same in every language.
TOKENS = re.compile(r'`[^`]+`|https?://\S+|v\d[0-9A-Za-z.-]*[0-9A-Za-z]|\d[\d.,]*\d|\d|println|sort\b|split|-O2|(?:Apple M\d+(?: Max)?|AMD Ryzen AI Max\+|Qwen4-35B|Claude Haiku|Homebrew|Embench|Clang|rustc|GitHub|macOS|Linux|Windows|x86-64|Lean|Amu|Kotoba|Lisp|Wasm|JVM|CI|MB)(?![A-Za-z])|(?<![A-Za-z])ms(?![A-Za-z])|×')
MONTHS = {'ja': ('10', '12'), 'ko': ('10', '12'), 'zh-Hans': ('10', '12')}


def check_texts():
    texts = {t: edn_strings(FRONT / 'texts' / (t + '.edn')) for t in TAGS}; english = texts['en']; report = {}
    source = sha(FRONT / 'texts/en.edn')
    for tag in TAGS[1:]:
        need(texts[tag].keys() == english.keys(), 'text keys', tag, sorted(texts[tag].keys() ^ english.keys()))
        if tag == 'ja': continue  # The owner side wrote it; its numbers are checked against the sources below.
        for key in english:
            want, have = (Counter(TOKENS.findall(texts[t][key].replace('\u200e', ''))) for t in ('en', tag))
            extra = have - want
            for month in MONTHS.get(tag, ()): extra.pop(month, None)
            need(not want - have and not extra, 'numbers, code or names differ from English', tag, key, dict(want - have), dict(extra))
        record = json.loads((FRONT / 'texts' / (tag + '.provenance.json')).read_text())
        need(record['language'] == tag and record['source_sha256'] == source and record['text_sha256'] == sha(FRONT / 'texts' / (tag + '.edn')) and 'machine translation' in record['method'] and record['native_speaker_review'] == 'unverified', 'translation record', tag)
        report[tag] = len(english)
    return texts, report


def close(shown, value):
    """A shown number is the published one, rounded to the digits on the page."""
    clean_s, clean_v = shown.replace(',', ''), value.replace(',', '')
    if clean_s == clean_v: return True
    if not re.fullmatch(r'[\d.]+', clean_s) or not re.fullmatch(r'[\d.]+', clean_v): return False
    return f"{float(clean_v):.{len(clean_s.partition('.')[2])}f}" == clean_s


def fetch(url, method='GET'):
    request = urllib.request.Request(url, method=method, headers={'User-Agent': 'curl/8.7.1'})
    with urllib.request.urlopen(request, timeout=40) as r: return r.status, r.read()


def json_at(obj, path):
    for key in path: obj = obj[key]
    return obj


def extract(claim, data):
    if 'pattern' in claim:
        m = re.search(claim['pattern'], data.decode()); need(m, 'pattern not found in the published result', claim['pattern'][:80]); return list(m.groups())
    doc = json.loads(data)
    if 'json' in claim:
        out = []
        for q in claim['json']:
            obj = next(r for r in doc[q['rows']] if all(r.get(k) == v for k, v in q['where'].items())) if 'rows' in q else doc
            out.append(f"{json_at(obj, q['path']) / q.get('scale', 1):.{q['digits']}f}")
        return out
    if 'ratio' in claim:
        q = claim['ratio']
        return [f"{json_at(doc, q['num']) / json_at(doc, q['den']):.{q['digits']}f}"]
    q = claim['median']; rows = doc[q['rows']]
    return [f"{statistics.median(r[q['field']] for r in rows if all(r[k] == v for k, v in w.items())) / q['scale']:.{q['digits']}f}" for w in q['where']]


def released():
    """The release that the site offers: one file for the front page and /install/."""
    text = (ROOT / 'site/amu-release.edn').read_text()
    files = {u.rsplit('/', 1)[1]: (int(n), digest) for u, n, digest in re.findall(r':url "([^"]+)".*?:bytes (\d+)\s+:sha256 "([0-9a-f]{64})"', text, re.S)}
    need(len(files) == 2, 'release files', sorted(files))
    return re.search(r':tag "([^"]+)"', text)[1], files


def check_sources(texts, page_edn, online):
    doc = json.loads((FRONT / 'sources.json').read_text())
    bars = [f'{int(n) // 100}.{int(n) % 100:02d}' for n in re.findall(r':hundredths (\d+)', page_edn)]
    shown = {'bars': ' '.join(bars), 'bar-names': ' '.join(re.findall(r':name "([^"]+)"', page_edn))}
    covered = {k: Counter() for k in texts['en']}; reports = {}
    for name, source in doc['sources'].items():
        data = None
        if 'file' in source: data = (ROOT / source['file']).read_bytes()
        elif 'path' in source and online:
            data = fetch(f"https://raw.githubusercontent.com/{source['repository']}/{source['commit']}/{source['path']}")[1]
            need(hashlib.sha256(data).hexdigest() == source['sha256'], 'published result changed', name)
        elif 'release' in source and online:
            tag, files = released()
            assets = json.loads(fetch(f"https://api.github.com/repos/{source['repository']}/releases/tags/{tag}")[1])['assets']
            sizes = {a['name']: a['size'] for a in assets if a['name'].endswith('.tar.gz')}
            sums = dict(line.split()[::-1] for line in fetch(next(a['browser_download_url'] for a in assets if a['name'] == 'SHA256SUMS'))[1].decode().splitlines() if line.strip())
            need({n: (size, sums[n]) for n, size in sizes.items()} == files, 'site/amu-release.edn differs from the release', tag)
            need(all(round(n / 1e6) == 2 for n in sizes.values()), 'download size', sizes); reports[name] = {'release': tag, 'bytes': sizes}
        for label, claim in source['values'].items():
            if data is not None: need(extract(claim, data) == claim['values'], 'value differs from the published result', name, label)
            for key, numbers in claim['shown'].items():
                for n in numbers:
                    need('megabytes' in claim or any(close(n, v) for v in claim['values']), 'value differs from its source', name, label, key, n)
                    if key in shown: need(n in shown[key].split(), 'number missing from the bars', n)
                    else:
                        for tag in TAGS: need(n in texts[tag][key].replace('\u200e', ''), 'number missing from the page', tag, key, n)
                        covered[key].update(re.findall(r'\d[\d.,]*\d|\d', n))
        reports.setdefault(name, {})['readAgain'] = data is not None or bool(reports.get(name))
    for tag in TAGS: need(texts[tag]['demo-below'].count('{release}') == 1, 'the output does not name its release', tag)
    allowed = doc['notMeasurements']['allowed']
    for key, text in texts['en'].items():
        numbers = set(re.findall(r'\d[\d.,]*\d|\d', re.sub(r'https?://\S+', '', text)))
        need(not numbers - set(covered[key]) - set(allowed.get(key, [])), 'number without a source', key, sorted(numbers - set(covered[key])))
    return {'online': online, 'results': reports}


def check_sample(page_edn, amu):
    command, output, tool_cmd = (re.search(r':' + k + r' "((?:[^"\\]|\\.)*)"', page_edn)[1] for k in ('command', 'output', 'tool-command'))
    if not amu: return {'ran': False}
    with tempfile.TemporaryDirectory() as tmp:
        name = command.split()[-1]; need(command == 'amu run ' + name, 'sample command'); write_bytes(Path(tmp) / name, (FRONT / 'shout.kotoba').read_bytes())
        tool_name = tool_cmd.split()[2]; write_bytes(Path(tmp) / tool_name, (FRONT / 'longest.kotoba').read_bytes())
        call = lambda *args, stdin=None: subprocess.run([str(amu), *args], cwd=tmp, input=stdin, capture_output=True, timeout=60)
        version, checked, ran = call('--version'), call('check', name), call('run', name)
        tool_ran = call('run', tool_name, stdin=b'one\nthree\ntwo\n')
        # In preview.4, wasm32-wasi refuses :net/dial at compile time (E2176); compile hello.kotoba for both targets and confirm shout refuses wasm32-wasi.
        write_bytes(Path(tmp) / 'hello.kotoba', b'(ns hello (:export [main]))\n(defn main [] :i64 (println "Hello") 0)\n')
        shout_wasm = call('compile', name, '--target', 'wasm32-wasi', '-o', 'shout.wasm')
        targets = {t: call('compile', 'hello.kotoba', '--target', t, '-o', f'other-{t}').returncode for t in ('wasm32-wasi', 'x86_64-linux')}
        shout_linux = call('compile', name, '--target', 'x86_64-linux', '-o', 'shout-linux')
    need(released()[0] in version.stdout.decode().split(), 'another release of amu', version.stdout)
    need(all(rc == 0 for rc in targets.values()) and shout_linux.returncode == 0, 'cross-target compile failed', targets, shout_linux.returncode)
    need(shout_wasm.returncode != 0 and b'E2176' in shout_wasm.stderr, 'expected E2176 for :net/dial on wasm32-wasi', shout_wasm.returncode, shout_wasm.stderr[-200:])
    need(checked.returncode == 0, 'sample does not check', checked.stderr[-200:])
    need(tool_ran.returncode == 0 and tool_ran.stdout.decode().strip() == 'three', 'tool output differs', tool_ran.stdout, tool_ran.stderr)
    printed = (ran.stdout + ran.stderr).decode().strip()
    need(printed == output and ran.returncode != 0, 'sample output differs from the page', printed)
    return {'ran': True, 'version': version.stdout.decode().strip(), 'amuSha256': sha(amu), 'exit': ran.returncode, 'output': printed, 'targets': targets}


def check_other(build, name, changed, verbatim):
    html = (build / 'candidate' / name).read_text()
    for tag in re.findall(r'<(?:a|link)\b[^>]*>', html):
        a = {k: unescape(v) for k, v in re.findall(r'([a-z-]+)="([^"]*)"', tag)}; href = a.get('href', '')
        need(expected_link(href, 'en', 'links', a.get('hreflang')) == href or verbatim and name.startswith('ns/'), 'link to a moved section', name, href)
    return changed and compare((build / 'front-base-pages' / name).read_text(), html, 'en', 'links') > 0


def check_build(build, amu=None, online=False):
    build = Path(build).resolve(strict=True); candidate = build / 'candidate'; before = build / 'front-base-pages'
    receipt = json.loads((build / 'receipt.json').read_text()); files = receipt['files']; base = receipt['baseFilesBeforeFront']
    texts, translations = check_texts(); page_edn = (FRONT / 'page.edn').read_text(); css = (candidate / 'front.css').read_text()
    read = lambda name: (candidate / name).read_text()
    for name, pin in base.items(): need(sha(before / name) == pin, 'base page drift', name)
    need(sha(candidate / 'front.css')[:12] == receipt['frontCssVersion'], 'stylesheet version')
    old = {t: (before / home(t)).read_text() for t in TAGS}
    shared = re.search(r'<style>(.*?)</style>', old['en'], re.S)[1]
    need(css == shared + '\n' + (FRONT / 'front.css').read_text() and GUARD.strip() in css, 'stylesheet is not the site style plus front.css')
    sizes, codes, outside, cache = {}, None, set(), {}; release, archives = released(); rows = missing_shown(page_edn)
    need(rows and set(rows) <= set(texts['en']), 'lines of "What is missing"', rows)
    parsed = lambda name: cache.setdefault(name, Page(read(name)))
    for tag in TAGS:
        name, html, x = home(tag), read(home(tag)), texts[tag]; page = parsed(name); long = parsed(overview(tag)); url = ORIGIN + prefix(tag)
        style = re.search(r'<style>(.*?)</style>', old[tag], re.S)[1]
        need(style == shared + ('' if tag == 'en' else GUARD), 'locale style differs', tag)
        sizes[tag] = len(html.encode()); need(sizes[tag] < LIMIT, 'page too heavy', tag, sizes[tag])
        need([i for i in page.ids if i in SECTIONS] == list(SECTIONS) and len(set(page.ids)) == len(page.ids), 'sections', tag, page.ids)
        head = lambda text, start, end: re.search(start + r'(.*?)' + end, text, re.S)[1]
        for start, end in (('<title>', '</title>'), ('<h1[^>]*>', '</h1>'), ('<meta content="', '" property="og:title">')):
            pattern = lambda s: re.search((r'<meta content="([^"]*)" property="og:title">' if 'og:title' in end else start + '(.*?)' + end), s, re.S)[1]
            need(pattern(html) == pattern(old[tag]) == pattern(read(overview(tag))), 'title or heading changed', tag, end)
        need(Counter(re.findall(r'<meta [^>]*>', old[tag])) - Counter(re.findall(r'<meta [^>]*>', html)) == Counter(m for m in re.findall(r'<meta [^>]*>', old[tag]) if 'escription"' in m), 'metadata', tag)
        # Every text of this locale is on the page; the owner's wording is not touched on the way.
        body = re.sub(r'\s+', ' ', page.text['body']); attrs = json.dumps(page.events, ensure_ascii=False)
        for key, value in x.items():
            if key in ('embench-note', 'copied'): continue
            shown = not key.startswith('missing-') or key == 'missing-h' or key in rows
            need((re.sub(r'\s+', ' ', value.replace('`', '').replace('{release}', release)) in body) == shown, 'text missing' if shown else 'solved point still shown', tag, key)
        need(json.dumps(x['copied'], ensure_ascii=False) in attrs, 'copied label', tag)
        # Program, command, output, install lines and bars are byte-identical in every locale.
        code = [page.text[k] for k in ('#front-program', '#front-tool', '#front-install', 'front-run', 'front-bars')]
        need(codes in (None, code), 'code differs from English', tag); codes = code
        need(code[0].rstrip('\n') == (FRONT / 'shout.kotoba').read_text().rstrip('\n'), 'program is not the sample file', tag)
        need(code[1].rstrip('\n') == (FRONT / 'longest.kotoba').read_text().rstrip('\n'), 'tool program is not longest.kotoba', tag)
        tool_cmd = re.search(r':tool-command "([^"]+)"', page_edn)[1]
        need(tool_cmd in code[3], 'tool command missing', tag)
        need(page.text['front-ask'] in page.text['front-refusal'], 'asked permission', tag)
        need(all(dict(e[1]).get('dir') == 'ltr' for i, e in enumerate(page.events) if isinstance(e, tuple) and len(e) == 2 and dict(e[1]).get('class') == 'front-unit' and page.events[i + 5][0] == 'pre'), 'code direction', tag)
        need(not re.search(r'<(?:iframe|embed|object)|<script[^>]+src=|<link[^>]+href="(?!/|https://kotoba-lang\.org)[^>]+rel="stylesheet"|url\(', html) and all(dict(e[1]).get('src', '/').startswith('/') for e in page.events if isinstance(e, tuple) and len(e) == 2), 'outside resource', tag)
        # Canonical, hreflang and social address of both pages.
        for doc, tail in ((page, ''), (long, 'overview/')):
            links = [a for t, a in doc.links if t == 'link']
            need([a['href'] for a in links if a.get('rel') == 'canonical'] == [url + tail], 'canonical', tag, tail)
            alternates = {a['hreflang']: a['href'] for a in links if a.get('rel') == 'alternate' and 'hreflang' in a}
            need(all(alternates.get(t) == ORIGIN + prefix(t) + tail for t in TAGS) and alternates.get('x-default', ORIGIN + '/' + tail) == ORIGIN + '/' + tail, 'hreflang', tag, tail)
        need(f'content="{url}" property="og:url"' in html and f'content="{url}overview/" property="og:url"' in read(overview(tag)), 'og:url', tag)
        # Old fragments: on this page, or forwarded; nothing falls through.
        forwarded = set(json.loads('[' + re.search(r'var old=\[(.*?)\]', html)[1] + ']')) - {''}
        lost = set(Page(old[tag]).ids) - set(page.ids) - forwarded - {'play'}
        need(all(i.startswith('kot-') or "'" in i for i in lost) and not forwarded - set(long.ids) and not forwarded & set(page.ids), 'old fragments', tag, sorted(lost)[:8])
        for i in ('architecture', 'roadmap', 'libraries', 'community', 'cloud', 'why', 'proof', 'evidence'): need(i in forwarded, 'old fragment not forwarded', tag, i)
        fixed = corrections(tag); shape = lambda r: (r[0], r[1], set(re.findall(r'\d+', re.sub(r'<[^>]+>|\d+ ?[月월]', '', r[3]))))  # some languages write the month as a number
        need([shape(r) for r in fixed] == [shape(r) for r in corrections('en')], 'corrections differ from English', tag)
        need([h for r in fixed for h in re.findall(r'href="([^"]+)"', r[3])] == [bilingual(tag, 'play/'), prefix(tag)], 'correction links', tag)
        compare(old[tag], uncorrected(read(overview(tag)), tag), tag, 'overview', x['embench-note'])
    for name in ('install/index.html', 'ja/install/index.html'): need(all(v in read(name) for v in (release, *(d for _, d in archives.values()))), 'installation page names another release', name)
    # Links of both kinds of pages lead somewhere, fragments included.
    names = set(files)
    for name in receipt['frontPages']:
        for _, a in parsed(name).links:
            href = a['href']; path = href[len(ORIGIN):] if href.startswith(ORIGIN) else href
            if re.match(r'(?!https?:)[a-z]+:', path): continue
            if re.match(r'https?:', path):
                if name in map(home, TAGS): outside.add(href)
                continue
            path, _, fragment = path.partition('#'); path = path.partition('?')[0]
            target = name if not path else path.lstrip('/') + ('index.html' if path.endswith('/') else '')
            need(target in names, 'broken link', name, href)
            if fragment and target.endswith('.html') and '=' not in fragment: need(fragment in parsed(target).ids or target in map(home, TAGS) and fragment in ('top', 'start'), 'broken fragment', name, href)
    # Every other page differs from its former self only in the links above.
    verbatim = {n for k in VERBATIM_KEYS for n in receipt.get(k, [])}; names = sorted(n for n in files if n.endswith('.html') and n not in set(map(home, TAGS)))
    with concurrent.futures.ProcessPoolExecutor(4) as pool:
        relinked = sum(pool.map(check_other, [build] * len(names), names, [n in base for n in names], [n in verbatim for n in names], chunksize=8))
    report = {'status': 'PASS_FRONT' if amu and online else 'PASS_FRONT_OFFLINE', 'buildReceiptSha256': sha(build / 'receipt.json'), 'htmlBytes': sizes, 'cssBytes': len(css.encode()),
              'pages': len(receipt['frontPages']), 'relinkedPages': relinked, 'machineTranslations': translations,
              'sources': check_sources(texts, page_edn, online), 'sample': check_sample(page_edn, amu)}
    if online:
        def answer(url):
            for attempt in range(3):
                try: return url, fetch(url)[0]
                except urllib.error.HTTPError as e: status = e.code
                except OSError as e: status = str(e)
            return url, status
        with concurrent.futures.ThreadPoolExecutor(8) as pool: report['outsideLinks'] = dict(pool.map(answer, sorted(outside)))
        need(all(s == 200 for s in report['outsideLinks'].values()), 'outside link', report['outsideLinks'])
    return report


def controls(build):
    """The native program refuses bad input instead of writing a page."""
    folder = build / 'front-controls'; folder.mkdir(exist_ok=True)
    good = {**{n: (FRONT / n).read_bytes() for n in DATA}, RELEASE: (ROOT / 'site' / RELEASE).read_bytes(), 'texts.edn': (FRONT / 'texts/ja.edn').read_bytes(), 'corrections.edn': (FRONT / 'corrections/ja.edn').read_bytes(), 'page.html': (build / 'front-base-pages/ja/index.html').read_bytes()}
    results = []
    def attempt(label, args, expected, **changed):
        for n, data in good.items(): write_bytes(folder / n, data)
        for n, data in changed.items():
            target = n.replace('_', '.'); need(data != good[target], 'control changes nothing', label); write_bytes(folder / target, data)
        data = native_run(program_image(build / 'front_page'), folder, args, expected=expected)
        need((expected == 42) == bool(data), 'control output', label); results.append({'control': label, 'exit': expected})
        return data
    need(attempt('same input, same page', ['front', 'ja', json.loads((build / 'receipt.json').read_text())['frontCssVersion']], 42) == (build / 'candidate/ja/index.html').read_bytes(), 'page is not reproducible')
    attempt('unknown locale', ['front', '../ja', 'x'], 7); attempt('unknown mode', ['publish'], 7)
    attempt('missing text', ['front', 'ja', 'x'], 7, texts_edn=good['texts.edn'].replace(b':demo-link ', b':absent '))
    attempt('missing line without a text', ['front', 'ja', 'x'], 7, texts_edn=good['texts.edn'].replace(b':id "speed"', b':id "gone"'))
    attempt('release without a name', ['front', 'ja', 'x'], 7, **{'amu-release_edn': good[RELEASE].replace(b':tag ', b':absent ')})
    attempt('missing note', ['overview', 'ja'], 7, texts_edn=good['texts.edn'].replace(b':embench-note ', b':absent '))
    attempt('statement to correct is gone', ['overview', 'ja'], 7, corrections_edn=good['corrections.edn'].replace(b':times 6', b':times 5'))
    attempt('missing October note', ['overview', 'ja'], 7, page_html=good['page.html'].replace(b'/reproduce-20261015/', b'/gone/'))
    attempt('missing Embench panel', ['overview', 'ja'], 7, page_html=good['page.html'].replace(b'<div class="kot-speed"', b'<div class="gone"'))
    attempt('missing header', ['front', 'ja', 'x'], 7, page_html=good['page.html'].replace(b'</header>', b''))
    attempt('missing style', ['styles'], 7, page_html=good['page.html'].replace(b'<style>', b'<style >'))
    return results


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--build', type=Path, required=True); p.add_argument('--amu', type=Path); p.add_argument('--online', action='store_true')
    a = p.parse_args(); build = a.build.resolve(strict=True)
    report = check_build(build, a.amu.resolve(strict=True) if a.amu else None, a.online); report['controls'] = controls(build)
    (build / 'front-validation.json').write_text(json.dumps(report, indent=2, ensure_ascii=False) + '\n')
    print(report['status'], report['pages'], 'pages;', max(report['htmlBytes'].values()), 'bytes at most;', report['relinkedPages'], 'pages relinked')


if __name__ == '__main__': main()
