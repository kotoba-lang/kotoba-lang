#!/usr/bin/env python3
"""Verify AWAI-4144 semantic design tokens and zero legacy design-system leaks."""
import argparse
import json
import re
from pathlib import Path
from build_support import ROOT

FORBIDDEN = re.compile(
    "|".join([
        "jp-go-" + "dds",
        "jp_go_" + "dds",
        "jp-go-digital-design-" + "system",
        r"dds\." + "css",
        "dads" + "-",
        "dds-" + "ext-",
        "cloud_kotoba_" + "dds",
        "cloud-kotoba-" + "dds",
    ])
)
CATALOG_REPO_NAME = "jp-go-digital-design-" + "system"
REQUIRED_TOKENS = (
    "--paper:#f6f3ec",
    "--surface:#fffdf7",
    "--ink:#172c29",
    "--muted:#415e57",
    "--action:#00655b",
    "--action-hover:#005047",
    "--on-action:#fffdf7",
    "--focus:#8e381e",
    "--line:#71867e",
    "--paper:#101918",
    "--surface:#1b2926",
    "--ink:#f0f5ee",
    "--muted:#b4c8bf",
    "--action:#8ee0c5",
    "--action-hover:#a9eedd",
    "--on-action:#0d241d",
    "--focus:#ffac84",
    "--line:#899e94",
    "--radius:.875rem",
    "44px",
    ":focus-visible",
    "prefers-reduced-motion:reduce",
    "forced-colors:active",
)


def compact(text: str) -> str:
    return re.sub(r"\s+", "", text).lower()


def check_source() -> dict:
    # Verify standalone CSS surfaces and pure Kotoba design-system module
    source_files = [
        ROOT / "site/native/design_system_css.kotoba",
        ROOT / "site/src/kotoba/site/ui.cljk",
        ROOT / "site/front/front.css",
        ROOT / "site/docs-course.css",
        ROOT / "site/play/play.css",
        ROOT / "site/tour/tour.css",
    ]
    checked = []
    for path in source_files:
        raw = path.read_text(encoding="utf-8")
        hit = FORBIDDEN.search(raw)
        if hit:
            raise ValueError(f"legacy design-system token {hit.group(0)!r} in {path}")
        if path.name in ("design_system_css.kotoba", "ui.cljk", "docs-course.css", "play.css"):
            norm = compact(raw)
            missing = [tok for tok in REQUIRED_TOKENS if tok not in norm]
            if missing:
                raise ValueError(f"{path} missing AWAI-4144 tokens: {missing}")
        else:
            norm = compact(raw)
            for tok in ("44px", ":focus-visible", "prefers-reduced-motion:reduce", "forced-colors:active"):
                if tok not in norm:
                    raise ValueError(f"{path} missing AWAI-4144 requirement: {tok}")
        checked.append(str(path.relative_to(ROOT)))

    # Scan site/ excluding frozen site/dist/ and factual repo catalog entries
    allow_catalog = {
        "site/library-catalog.edn",
        "site/library-locations.edn",
    }
    leaks = []
    for path in sorted((ROOT / "site").rglob("*")):
        if not path.is_file():
            continue
        rel = str(path.relative_to(ROOT))
        if rel.startswith("site/dist/") or rel in allow_catalog or rel == "site/native/check_design_system_css.py":
            continue
        if path.suffix in (".wasm", ".png", ".jpg", ".jpeg", ".ico", ".svg", ".webp", ".woff2", ".pdf"):
            continue
        try:
            text = path.read_text(encoding="utf-8")
        except UnicodeDecodeError:
            continue
        for i, line in enumerate(text.splitlines(), 1):
            if FORBIDDEN.search(line):
                leaks.append(f"{rel}:{i}")
    if leaks:
        raise ValueError(f"legacy design-system references remain under site/: {leaks[:20]}")
    return {"checkedSources": checked, "siteLeaks": 0}


def check_build(build: Path) -> dict:
    candidate = build / "candidate"
    if not candidate.is_dir():
        raise ValueError(f"missing candidate dir: {candidate}")
    leaks = []
    checked_pages = 0
    for path in sorted(candidate.rglob("*")):
        if not path.is_file():
            continue
        if path.suffix not in (".html", ".css", ".js", ".xml", ".txt", ".json"):
            continue
        rel = str(path.relative_to(candidate))
        text = path.read_text(encoding="utf-8")
        if path.suffix == ".html":
            checked_pages += 1
        # Allow the single factual GitHub repo catalog entry on /libraries/
        if rel.endswith("libraries/index.html"):
            lines = [
                ln for ln in text.splitlines()
                if CATALOG_REPO_NAME not in ln
            ]
            scan_text = "\n".join(lines)
        else:
            scan_text = text
        for i, line in enumerate(scan_text.splitlines(), 1):
            if FORBIDDEN.search(line):
                leaks.append(f"{rel}:{i}")
    if leaks:
        raise ValueError(f"legacy design-system references in built candidate: {leaks[:20]}")

    home = (candidate / "index.html").read_text(encoding="utf-8")
    if 'href="/front.css?v=' not in home:
        raise ValueError("built home missing /front.css link")
    front_css = (candidate / "front.css").read_text(encoding="utf-8")
    norm = compact(front_css)
    missing = [tok for tok in REQUIRED_TOKENS if tok not in norm]
    if missing:
        raise ValueError(f"built front.css missing AWAI-4144 tokens: {missing}")
    return {"checkedFiles": checked_pages, "candidateLeaks": 0}


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--build", type=Path, help="Optional built site directory")
    args = ap.parse_args()
    result = {"status": "PASS_DESIGN_SYSTEM_CSS", "source": check_source()}
    if args.build:
        result["build"] = check_build(args.build.resolve(strict=True))
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
