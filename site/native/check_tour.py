#!/usr/bin/env python3
"""Verify /tour/ and /ja/tour/ assets, capability-catalog parity, OG tags, and privacy invariants."""
import argparse
import json
import re
import sys
from pathlib import Path
from build_support import ROOT, sha
from tour_build import TOUR_ASSETS, TOUR_FILES, TOUR_PAGES

sys.path.insert(0, str(ROOT / "site/tour"))
from build_tour import EXPECTED_TOUR_SHA256, build_capability_map, render_page


def check_source_tree():
    tour_dir = ROOT / "site/tour"
    tour_json = tour_dir / "tour.json"
    if sha(tour_json) != EXPECTED_TOUR_SHA256:
        raise ValueError(f"tour.json sha256 mismatch: {sha(tour_json)} != {EXPECTED_TOUR_SHA256}")
    lessons = json.loads(tour_json.read_text(encoding="utf-8"))["lessons"]
    if len(lessons) != 19:
        raise ValueError(f"expected 19 lessons, got {len(lessons)}")

    # Verify capability-names.json matches lang/capability-catalog.edn exactly.
    expected_caps = build_capability_map(ROOT / "lang/capability-catalog.edn")
    actual_caps = json.loads((ROOT / "site/play/capability-names.json").read_text(encoding="utf-8"))
    if actual_caps != expected_caps:
        raise ValueError("site/play/capability-names.json drifted from lang/capability-catalog.edn")

    # Verify committed HTML matches deterministic build_tour.py output verbatim.
    for lang, rel in (("en", "site/tour/index.html"), ("ja", "site/tour/ja/index.html")):
        expected_html = render_page(lessons, lang)
        actual_html = (ROOT / rel).read_text(encoding="utf-8")
        if actual_html != expected_html:
            raise ValueError(f"{rel} drifted from build_tour.py output")
        if not actual_html.startswith(f"<!DOCTYPE html>\n<html lang=\"{lang}\">"):
            raise ValueError(f"{rel} bad doctype envelope")
        for slug in [x["slug"] for x in lessons]:
            if f'id="{slug}"' not in actual_html:
                raise ValueError(f"{rel} missing lesson section id={slug}")
        for tag in ("og:title", "og:description", "og:url", "og:image", "og:image:alt", "twitter:card"):
            if tag not in actual_html:
                raise ValueError(f"{rel} missing social meta tag {tag}")

    # Privacy checks on tour.js
    tour_js = re.sub(r"//.*", "", (tour_dir / "tour.js").read_text(encoding="utf-8"))
    for pat in (
        r"\blocalStorage\b",
        r"\bsessionStorage\b",
        r"\bindexedDB\b",
        r"\bdocument\.cookie\b",
        r"\bsendBeacon\b",
        r"googletagmanager|google-analytics|plausible|posthog|sentry",
        r"https?://(?!kotoba-lang\.org|github\.com)",
    ):
        if re.search(pat, tour_js):
            raise ValueError(f"tour.js matched forbidden pattern: {pat}")

    return {
        "tourJsonSha256": sha(tour_json),
        "lessons": len(lessons),
        "capabilityMappings": len(actual_caps),
        "htmlMatchesGenerator": True,
        "privacyChecks": "passed",
    }


def check_build(build: Path):
    receipt = json.loads((build / "receipt.json").read_text())
    candidate = build / "candidate"
    if receipt.get("tourFiles") != list(TOUR_FILES) or receipt.get("tourPages") != list(TOUR_PAGES):
        raise ValueError("tour route set mismatch in receipt")
    for dest, src_rel in TOUR_ASSETS:
        c_path = candidate / dest
        if not c_path.is_file():
            raise ValueError(f"missing candidate tour asset: {dest}")
        if sha(c_path) != sha(ROOT / src_rel) or sha(c_path) != receipt["files"].get(dest):
            raise ValueError(f"tour asset hash drift: {dest}")
    headers = (candidate / "_headers").read_text(encoding="utf-8")
    for needed in ("/tour/tour.css", "/tour/tour.js", "/tour/tour.json", "/ja/tour/"):
        if needed not in headers:
            raise ValueError(f"_headers missing tour rule: {needed}")
    if headers.index("/tour/tour.css") > headers.rindex("\n/*\n"):
        raise ValueError("/tour/ headers appear after catch-all /*")
    sitemap = (candidate / "sitemap.xml").read_text(encoding="utf-8")
    for url in ("https://kotoba-lang.org/tour/", "https://kotoba-lang.org/ja/tour/"):
        if url not in sitemap:
            raise ValueError(f"sitemap.xml missing {url}")
    return True


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--build", type=Path)
    args = p.parse_args()
    summary = check_source_tree()
    result = {"status": "PASS_TOUR", "source": summary, "buildChecked": False}
    if args.build:
        build = args.build.resolve(strict=True)
        check_build(build)
        result["buildChecked"] = True
        result["buildReceiptSha256"] = sha(build / "receipt.json")
        (build / "tour-validation.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
