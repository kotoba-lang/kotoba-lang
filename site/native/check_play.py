#!/usr/bin/env python3
"""Verify /play/ and /ja/play/ assets, SHA-256 bindings, privacy and accessibility invariants."""
import argparse
import hashlib
import json
import re
from pathlib import Path
from build_support import ROOT, sha
from play_build import PLAY_ASSETS, PLAY_FILES, PLAY_PAGES


def check_source_tree():
    play_dir = ROOT / "site/play"
    prov = json.loads((play_dir / "amu-play.wasm.provenance.json").read_text())
    expected_sha = prov["output"]["sha256"]
    actual_sha = sha(play_dir / "amu-play.wasm")
    if actual_sha != expected_sha:
        raise ValueError(f"amu-play.wasm sha mismatch: {actual_sha} != {expected_sha}")
    if (play_dir / "amu-play.wasm").stat().st_size != prov["output"]["bytes"]:
        raise ValueError("amu-play.wasm byte size mismatch")

    js = (play_dir / "play.js").read_text(encoding="utf-8")
    rt = (play_dir / "kotoba-runtime.js").read_text(encoding="utf-8")
    worker = (play_dir / "play-worker.js").read_text(encoding="utf-8")
    guest = (play_dir / "guest-worker.js").read_text(encoding="utf-8")
    css = (play_dir / "play.css").read_text(encoding="utf-8")

    # Hash pinned in shared runtime JS and worker JS and HTML pages
    for label, text in (("kotoba-runtime.js", rt), ("play-worker.js", worker)):
        if expected_sha not in text:
            raise ValueError(f"{label} missing pinned sha256 {expected_sha}")

    # Privacy invariants: zero storage, zero analytics, zero third-party requests
    forbidden_patterns = (
        r"\blocalStorage\b",
        r"\bsessionStorage\b",
        r"\bindexedDB\b",
        r"\bdocument\.cookie\b",
        r"\bsendBeacon\b",
        r"googletagmanager|google-analytics|plausible|posthog|sentry",
        r"https?://(?!kotoba-lang\.org|github\.com)",
    )
    for label, text in (("play.js", js), ("kotoba-runtime.js", rt), ("play-worker.js", worker), ("guest-worker.js", guest)):
        code_only = re.sub(r"//.*", "", text)
        for pat in forbidden_patterns:
            if re.search(pat, code_only):
                raise ValueError(f"{label} matched forbidden pattern: {pat}")

    # Verify 16px+ editor font size rule (prevents mobile iOS auto-zoom)
    if not re.search(r"\.editor\s*\{[^}]*font-size:\s*16px", css, re.S):
        raise ValueError("play.css .editor must set font-size: 16px")
    if "prefers-color-scheme: dark" not in css:
        raise ValueError("play.css missing dark color scheme support")

    # Verify EN and JA HTML invariants
    for rel in ("site/play/index.html", "site/play/ja/index.html"):
        html = (ROOT / rel).read_text(encoding="utf-8")
        if expected_sha not in html:
            raise ValueError(f"{rel} missing pinned sha256")
        if re.search(r"<script[^>]+src=\"https?://", html):
            raise ValueError(f"{rel} has external script")
        if "play-editor" not in html or "play-run" not in html or "play-reset" not in html or "play-share" not in html:
            raise ValueError(f"{rel} missing core editor controls")
        if "/docs/amu/" not in html or "https://github.com/kotoba-lang/amu" not in html or "https://github.com/kotoba-lang/kotoba-lang" not in html:
            raise ValueError(f"{rel} missing required next-step links")
        if "viewport" not in html or "aria-live" not in html or "skip-link" not in html:
            raise ValueError(f"{rel} missing accessibility/mobile metadata")
        for tag in ("og:title", "og:description", "og:url", "og:image", "og:image:alt", "twitter:card"):
            if tag not in html:
                raise ValueError(f"{rel} missing social meta tag {tag}")

    # Verify every example is <= 10 lines
    for block in re.findall(r'code:\s*`([^`]+)`', js):
        lines = block.rstrip("\n").split("\n")
        if len(lines) > 10:
            raise ValueError(f"example exceeds 10 lines ({len(lines)}): {lines[0]}")

    return {
        "wasmSha256": actual_sha,
        "wasmBytes": (play_dir / "amu-play.wasm").stat().st_size,
        "privacyChecks": "passed",
        "accessibilityChecks": "passed",
        "examplesMaxLinesChecked": True,
    }


def check_build(build: Path):
    receipt = json.loads((build / "receipt.json").read_text())
    candidate = build / "candidate"
    if receipt.get("playFiles") != list(PLAY_FILES) or receipt.get("playPages") != list(PLAY_PAGES):
        raise ValueError("play route set mismatch in receipt")
    for dest, src_rel in PLAY_ASSETS:
        c_path = candidate / dest
        if not c_path.is_file():
            raise ValueError(f"missing candidate play asset: {dest}")
        if sha(c_path) != sha(ROOT / src_rel) or sha(c_path) != receipt["files"].get(dest):
            raise ValueError(f"play asset hash drift: {dest}")
    headers = (candidate / "_headers").read_text(encoding="utf-8")
    for needed in ("/play/amu-play.wasm", "Content-Type: application/wasm", "/ja/play/"):
        if needed not in headers:
            raise ValueError(f"_headers missing play rule: {needed}")
    # Ensure /play/ rules appear BEFORE the catch-all /*
    if headers.index("/play/amu-play.wasm") > headers.rindex("\n/*\n"):
        raise ValueError("/play/ headers appear after catch-all /*")
    sitemap = (candidate / "sitemap.xml").read_text(encoding="utf-8")
    for url in ("https://kotoba-lang.org/play/", "https://kotoba-lang.org/ja/play/"):
        if url not in sitemap:
            raise ValueError(f"sitemap.xml missing {url}")
    return True


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--build", type=Path, help="Optional native site build directory to verify")
    args = p.parse_args()
    summary = check_source_tree()
    result = {"status": "PASS_PLAY", "source": summary, "buildChecked": False}
    if args.build:
        build = args.build.resolve(strict=True)
        check_build(build)
        result["buildChecked"] = True
        result["buildReceiptSha256"] = sha(build / "receipt.json")
        (build / "play-validation.json").write_text(json.dumps(result, indent=2) + "\n")
    print(json.dumps(result, indent=2))


if __name__ == "__main__":
    main()
