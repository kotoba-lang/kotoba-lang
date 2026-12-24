"""Check internal and external links in a generated site candidate or live site (KOTOBA-1068).

Stdlib only.
- --internal DIR: fails (exit 1) if any internal <a href> or <link href> target does not exist in DIR.
- --external-live URL...: checks external https:// links extracted from the given live pages (prints non-2xx/3xx; exits 1 only if --strict is passed).
"""
import argparse
import concurrent.futures
import sys
import urllib.error
import urllib.request
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit


class LinkParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.links: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        d = dict(attrs)
        href = d.get("href")
        if not href:
            return
        if tag == "a":
            self.links.append(href)
        elif tag == "link" and d.get("rel") in ("alternate", "stylesheet", "icon", "apple-touch-icon"):
            self.links.append(href)


def check_internal(cand: Path) -> int:
    files = {str(p.relative_to(cand)) for p in cand.rglob("*") if p.is_file()}
    broken: list[tuple[str, str, str]] = []
    for p in sorted(cand.rglob("*.html")):
        rel = str(p.relative_to(cand))
        if rel.startswith("anatomy/"):
            continue
        parser = LinkParser()
        parser.feed(p.read_text(encoding="utf-8", errors="replace"))
        if rel == "index.html":
            base_url = "https://kotoba-lang.org/"
        elif rel.endswith("index.html"):
            base_url = "https://kotoba-lang.org/" + rel[:-10]
        else:
            base_url = "https://kotoba-lang.org/" + rel
        for href in parser.links:
            if not href or href.startswith(("#", "mailto:", "javascript:", "data:")):
                continue
            sp = urlsplit(urljoin(base_url, href))
            if sp.netloc != "kotoba-lang.org":
                continue
            path = sp.path.lstrip("/")
            ok = ("index.html" in files) if not path else ((path in files) or ((path.rstrip("/") + "/index.html") in files))
            if not ok:
                broken.append((rel, href, sp.path))
    if broken:
        for rel, href, resolved in broken[:50]:
            print(f"BROKEN_INTERNAL {rel} -> {href} ({resolved})", file=sys.stderr)
        print(f"FAIL_INTERNAL_LINKS {len(broken)} broken", file=sys.stderr)
        return 1
    print(f"PASS_INTERNAL_LINKS 0 broken across {sum(1 for f in files if f.endswith('.html'))} html files")
    return 0


def probe_url(url: str) -> tuple[str, int | str]:
    headers = {"User-Agent": "kotoba-link-check/1.0"}
    for method in ("HEAD", "GET"):
        try:
            req = urllib.request.Request(url, method=method, headers=headers)
            with urllib.request.urlopen(req, timeout=12) as resp:
                return url, resp.status
        except urllib.error.HTTPError as e:
            if method == "HEAD" and e.code in (403, 405, 501):
                continue
            return url, e.code
        except Exception as e:
            return url, str(e)[:80]
    return url, "unknown"


def check_external_live(pages: list[str], strict: bool) -> int:
    ext: set[str] = set()
    for page in pages:
        try:
            req = urllib.request.Request(page, headers={"User-Agent": "kotoba-link-check/1.0"})
            body = urllib.request.urlopen(req, timeout=15).read().decode("utf-8", errors="replace")
        except Exception as e:
            print(f"PAGE_FETCH_ERROR {page}: {e}", file=sys.stderr)
            continue
        parser = LinkParser()
        parser.feed(body)
        for href in parser.links:
            full = urljoin(page, href)
            sp = urlsplit(full)
            if sp.scheme == "https" and sp.netloc and sp.netloc != "kotoba-lang.org":
                ext.add(full.split("#", 1)[0])
    urls = sorted(ext)
    bad: list[tuple[str, int | str]] = []
    with concurrent.futures.ThreadPoolExecutor(max_workers=8) as pool:
        for url, status in pool.map(probe_url, urls):
            if not isinstance(status, int) or status >= 400:
                bad.append((url, status))
    print(f"EXTERNAL_LINKS checked={len(urls)} bad={len(bad)}")
    for url, status in bad:
        print(f"  BAD_EXTERNAL {status} {url}")
    return 1 if (strict and bad) else 0


def main() -> int:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--internal", type=Path, help="Generated candidate directory to check for broken internal links")
    p.add_argument("--external-live", nargs="+", help="Live page URLs whose external https links should be probed")
    p.add_argument("--strict", action="store_true", help="Exit 1 on bad external links (default: report only)")
    args = p.parse_args()
    if not args.internal and not args.external_live:
        p.error("pass --internal DIR or --external-live URL...")
    rc = 0
    if args.internal:
        rc |= check_internal(args.internal.resolve(strict=True))
    if args.external_live:
        rc |= check_external_live(args.external_live, args.strict)
    return rc


if __name__ == "__main__":
    sys.exit(main())
