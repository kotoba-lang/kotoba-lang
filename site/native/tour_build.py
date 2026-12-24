"""Stage SHA-256-verified /tour/ and /ja/tour/ assets into a native site candidate.

No rendering happens in Python at site-build time; pre-rendered static HTML
(all 19 lessons readable without JavaScript) is copied verbatim and its
SHA-256 digests are recorded in inputs.json and receipt.json.
"""
import json
from pathlib import Path
from build_support import ROOT, native_run, program_image, sha, write_bytes

TOUR_ASSETS = (
    ("tour/index.html", "site/tour/index.html"),
    ("ja/tour/index.html", "site/tour/ja/index.html"),
    ("tour/tour.css", "site/tour/tour.css"),
    ("tour/tour.js", "site/tour/tour.js"),
    ("tour/tour.json", "site/tour/tour.json"),
)
TOUR_FILES = [dest for dest, _ in TOUR_ASSETS]
TOUR_PAGES = ["tour/index.html", "ja/tour/index.html"]

TOUR_HEADERS_BLOCK = """
/tour/
  Cache-Control: public, no-cache

/tour/index.html
  Cache-Control: public, no-cache

/ja/tour/
  Cache-Control: public, no-cache

/ja/tour/index.html
  Cache-Control: public, no-cache

/tour/tour.css
  Cache-Control: public, max-age=300, must-revalidate
  Content-Type: text/css; charset=utf-8

/tour/tour.js
  Cache-Control: public, max-age=300, must-revalidate
  Content-Type: application/javascript; charset=utf-8

/tour/tour.json
  Cache-Control: public, max-age=86400, must-revalidate
  Content-Type: application/json; charset=utf-8
"""


def insert_headers_before_catchall(headers_text: str) -> str:
    if "/tour/tour.css" in headers_text:
        return headers_text
    marker = "\n/*\n"
    idx = headers_text.rfind(marker)
    if idx < 0:
        raise ValueError("missing catch-all /* rule in _headers")
    return headers_text[:idx] + "\n" + TOUR_HEADERS_BLOCK.strip("\n") + "\n" + headers_text[idx:]


def extend(build):
    build = Path(build).resolve(strict=True)
    receipt = json.loads((build / "receipt.json").read_text())
    candidate = build / "candidate"
    actual = {
        str(p.relative_to(candidate)): sha(p)
        for p in candidate.rglob("*")
        if p.is_file()
    }
    if receipt["files"] != actual or receipt.get("cljkInvoked") is not False:
        raise ValueError("expected an intact native site candidate before tour extension")
    inputs = json.loads((build / "inputs.json").read_text())
    if sha(build / "inputs.json") != receipt["inputsSha256"] or any(
        sha(path) != pin for path, pin in inputs.items()
    ):
        raise ValueError("input drift before tour extension")

    for dest, src_rel in TOUR_ASSETS:
        src = (ROOT / src_rel).resolve(strict=True)
        if not src.is_relative_to(ROOT):
            raise ValueError(f"tour source outside repo: {src}")
        target = candidate / dest
        if target.exists():
            raise ValueError(f"duplicate tour destination: {dest}")
        write_bytes(target, src.read_bytes())
        inputs[str(src)] = sha(src)

    headers_path = candidate / "_headers"
    updated_headers = insert_headers_before_catchall(headers_path.read_text(encoding="utf-8"))
    write_bytes(headers_path, updated_headers.encode("utf-8"))

    # Re-run the existing native sitemap producer over the final HTML set.
    sitemap_folder = build / "tour-sitemap"
    sitemap_folder.mkdir()
    html = sorted(candidate.rglob("*.html"))
    for p in html:
        write_bytes(sitemap_folder / "pages" / p.relative_to(candidate), p.read_bytes())
    (sitemap_folder / "manifest.edn").write_text(
        "[" + " ".join(json.dumps("/pages/" + str(p.relative_to(candidate))) for p in html) + "]"
    )
    write_bytes(
        candidate / "sitemap.xml",
        native_run(program_image(build / "sitemap"), sitemap_folder),
    )

    for rel in ("site/native/tour_build.py", "site/native/check_tour.py", "site/tour/build_tour.py"):
        p = (ROOT / rel).resolve(strict=True)
        inputs[str(p)] = sha(p)
    (build / "inputs.json").write_text(json.dumps(inputs, indent=2) + "\n")

    final = {
        str(p.relative_to(candidate)): sha(p)
        for p in sorted(candidate.rglob("*"))
        if p.is_file()
    }
    receipt.update(
        files=final,
        htmlPages=len(html),
        tourFiles=list(TOUR_FILES),
        tourPages=list(TOUR_PAGES),
        tourJsonSha256=sha(ROOT / "site/tour/tour.json"),
        inputsSha256=sha(build / "inputs.json"),
    )
    (build / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(
        "BUILT_TOUR",
        len(TOUR_FILES),
        "files;",
        len(final),
        "total files",
        flush=True,
    )
    return list(TOUR_FILES)
