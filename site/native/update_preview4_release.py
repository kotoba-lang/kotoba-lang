#!/usr/bin/env python3
"""Update the Linux Embench ratio and/or release metadata for Amu preview.4.

One-command helper for KOTOBA-1087 so the re-measured Linux speed (replacing
1.70 / 1.7028) and final release commit/date update every pinned file together
and keep provenance hashes and check_front.py consistent.
"""
import argparse
import hashlib
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FRONT = ROOT / "site/front"
TEXTS_DIR = FRONT / "texts"
CORRECTIONS_DIR = FRONT / "corrections"
SOURCES = FRONT / "sources.json"
RELEASE = ROOT / "site/amu-release.edn"

PROSE_FILES = [
    ROOT / "README.md",
    ROOT / "site/articles/preview-4.en.md",
    ROOT / "site/articles/preview-4.ja.md",
    ROOT / "docs/learn/amu/README.md",
    ROOT / "docs/learn/amu/README.ja.md",
]


def sha256_file(path: Path) -> str:
    return hashlib.sha256(path.read_bytes()).hexdigest()


def replace_exact(path: Path, old: str, new: str, count: int | None = None, dry_run: bool = False) -> int:
    text = path.read_text(encoding="utf-8")
    found = text.count(old)
    if found == 0:
        raise SystemExit(f"ERROR: expected {old!r} in {path}, found 0")
    if count is not None and found != count:
        raise SystemExit(f"ERROR: expected {count} occurrences of {old!r} in {path}, found {found}")
    if not dry_run:
        path.write_text(text.replace(old, new), encoding="utf-8")
    return found


def update_linux_speed(
    old_exact: str,
    new_exact: str,
    old_short: str,
    new_short: str,
    old_sha: str | None,
    new_sha: str | None,
    old_commit: str | None,
    new_commit: str | None,
    dry_run: bool,
) -> None:
    if old_exact == new_exact and old_short == new_short and not new_sha and not new_commit:
        print("No Linux speed changes requested.")
        return

    # 1. All 17 front-page texts (only :embench-now holds the Linux ratio)
    for p in sorted(TEXTS_DIR.glob("*.edn")):
        lines = p.read_text(encoding="utf-8").splitlines(True)
        changed = False
        for i, line in enumerate(lines):
            if line.startswith(" :embench-now "):
                if old_short not in line:
                    raise SystemExit(f"ERROR: {old_short!r} missing from :embench-now in {p}")
                lines[i] = line.replace(old_short, new_short)
                changed = True
        if not changed:
            raise SystemExit(f"ERROR: :embench-now missing in {p}")
        if not dry_run:
            p.write_text("".join(lines), encoding="utf-8")
        print(f"updated {p.relative_to(ROOT)} ({old_short} -> {new_short})")

    # 2. Refresh provenance JSON hashes for the 15 machine-translated locales
    en_sha = sha256_file(TEXTS_DIR / "en.edn")
    for p in sorted(TEXTS_DIR.glob("*.provenance.json")):
        edn = p.with_name(p.name.replace(".provenance.json", ".edn"))
        prov = json.loads(p.read_text(encoding="utf-8"))
        prov["source_sha256"] = en_sha
        prov["text_sha256"] = sha256_file(edn)
        if not dry_run:
            p.write_text(json.dumps(prov, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    # 3. All 17 corrections/*.edn files (replace in memory so dry-run stays exact)
    for p in sorted(CORRECTIONS_DIR.glob("*.edn")):
        text = p.read_text(encoding="utf-8")
        n1 = text.count(old_exact)
        if n1 != 2:
            raise SystemExit(f"ERROR: expected 2 occurrences of {old_exact!r} in {p}, found {n1}")
        text = text.replace(old_exact, new_exact)
        text, n2 = re.subn(rf"{re.escape(old_short)}(?!\d)", new_short, text)
        if n2 != 1:
            raise SystemExit(f"ERROR: expected 1 standalone occurrence of {old_short!r} in {p}, found {n2}")
        if not dry_run:
            p.write_text(text, encoding="utf-8")
        print(f"updated {p.relative_to(ROOT)} ({n1} exact, {n2} short)")

    # 4. README, preview-4 articles, and Amu course READMEs
    replace_exact(ROOT / "README.md", old_short, new_short, count=2, dry_run=dry_run)
    for art in ("preview-4.en.md", "preview-4.ja.md"):
        replace_exact(ROOT / "site/articles" / art, old_short, new_short, count=1, dry_run=dry_run)
    for course in ("README.md", "README.ja.md"):
        replace_exact(ROOT / "docs/learn/amu" / course, old_exact, new_exact, count=1, dry_run=dry_run)
    for p in PROSE_FILES:
        print(f"updated {p.relative_to(ROOT)}")

    # 5. site/front/sources.json (linux-partB)
    src = json.loads(SOURCES.read_text(encoding="utf-8"))
    lp = src["sources"]["linux-partB"]
    lp["values"]["embench"]["values"][1] = new_exact
    lp["values"]["embench"]["shown"]["embench-now"][1] = new_short
    if new_sha:
        if old_sha and lp["sha256"] != old_sha:
            raise SystemExit(f"ERROR: linux-partB sha256 mismatch: {lp['sha256']} != {old_sha}")
        lp["sha256"] = new_sha
    if new_commit:
        if old_commit and lp["commit"] != old_commit:
            raise SystemExit(f"ERROR: linux-partB commit mismatch: {lp['commit']} != {old_commit}")
        lp["commit"] = new_commit
    if not dry_run:
        SOURCES.write_text(json.dumps(src, indent=1, ensure_ascii=False) + "\n", encoding="utf-8")
    print(f"updated {SOURCES.relative_to(ROOT)}")


def update_release_meta(commit: str | None, date: str | None, dry_run: bool) -> None:
    if not commit and not date:
        return
    text = RELEASE.read_text(encoding="utf-8")
    if commit:
        if not re.fullmatch(r"[0-9a-f]{40}", commit):
            raise SystemExit(f"ERROR: invalid commit SHA: {commit}")
        text, n = re.subn(r'(:commit ")[0-9a-f]{40}(")', rf"\g<1>{commit}\g<2>", text, count=1)
        if n != 1:
            raise SystemExit("ERROR: :commit field not found in site/amu-release.edn")
    if date:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", date):
            raise SystemExit(f"ERROR: invalid date (expected YYYY-MM-DD): {date}")
        text, n = re.subn(r'(:published-at ")\d{4}-\d{2}-\d{2}(")', rf"\g<1>{date}\g<2>", text, count=1)
        if n != 1:
            raise SystemExit("ERROR: :published-at field not found in site/amu-release.edn")
    if not dry_run:
        RELEASE.write_text(text, encoding="utf-8")
    print(f"updated {RELEASE.relative_to(ROOT)} (commit={commit}, date={date})")


def main() -> None:
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--linux-ratio", help="New exact 4-decimal Linux geomeanAmuOverC (e.g. 1.7123)")
    p.add_argument("--linux-short", help="New 2-decimal display ratio (default: rounded from --linux-ratio)")
    p.add_argument("--old-ratio", default="1.7028")
    p.add_argument("--old-short", default="1.70")
    p.add_argument("--linux-sha256", help="New SHA-256 of gad-partB raw JSON in sources.json")
    p.add_argument("--old-linux-sha256")
    p.add_argument("--linux-commit", help="New amu commit for linux-partB in sources.json")
    p.add_argument("--old-linux-commit")
    p.add_argument("--release-commit", help="Final 40-hex commit SHA for site/amu-release.edn")
    p.add_argument("--release-date", help="Final YYYY-MM-DD date for site/amu-release.edn")
    p.add_argument("--dry-run", action="store_true")
    args = p.parse_args()

    if args.linux_ratio:
        short = args.linux_short or f"{float(args.linux_ratio):.2f}"
        update_linux_speed(
            args.old_ratio,
            args.linux_ratio,
            args.old_short,
            short,
            args.old_linux_sha256,
            args.linux_sha256,
            args.old_linux_commit,
            args.linux_commit,
            args.dry_run,
        )
    update_release_meta(args.release_commit, args.release_date, args.dry_run)


if __name__ == "__main__":
    main()
