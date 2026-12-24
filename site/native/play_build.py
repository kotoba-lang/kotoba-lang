"""Stage SHA-256-verified interactive /play/ and /ja/play/ assets into a native site candidate.

No rendering happens in Python. Every file is copied verbatim with its SHA-256
recorded in inputs.json and receipt.json; the existing native sitemap producer
is re-run over the final HTML set.
"""
import json
from pathlib import Path
from build_support import ROOT, native_run, program_image, sha, write_bytes

PLAY_ASSETS = (
    ("play/index.html", "site/play/index.html"),
    ("ja/play/index.html", "site/play/ja/index.html"),
    ("play/play.css", "site/play/play.css"),
    ("play/kotoba-runtime.js", "site/play/kotoba-runtime.js"),
    ("play/capability-names.json", "site/play/capability-names.json"),
    ("play/play.js", "site/play/play.js"),
    ("play/play-worker.js", "site/play/play-worker.js"),
    ("play/guest-worker.js", "site/play/guest-worker.js"),
    ("play/amu-play.wasm", "site/play/amu-play.wasm"),
    ("play/amu-play.wasm.provenance.json", "site/play/amu-play.wasm.provenance.json"),
    ("play/build-amu-play.py", "site/play/build-amu-play.py"),
)
PLAY_FILES = [dest for dest, _ in PLAY_ASSETS]
PLAY_PAGES = ["play/index.html", "ja/play/index.html"]

PLAY_HEADERS_BLOCK = """
/play/
  Cache-Control: public, no-cache

/play/index.html
  Cache-Control: public, no-cache

/ja/play/
  Cache-Control: public, no-cache

/ja/play/index.html
  Cache-Control: public, no-cache

/play/play.css
  Cache-Control: public, max-age=300, must-revalidate
  Content-Type: text/css; charset=utf-8

/play/kotoba-runtime.js
  Cache-Control: public, max-age=300, must-revalidate
  Content-Type: application/javascript; charset=utf-8

/play/capability-names.json
  Cache-Control: public, max-age=86400, must-revalidate
  Content-Type: application/json; charset=utf-8

/play/play.js
  Cache-Control: public, max-age=300, must-revalidate
  Content-Type: application/javascript; charset=utf-8

/play/play-worker.js
  Cache-Control: public, max-age=300, must-revalidate
  Content-Type: application/javascript; charset=utf-8

/play/guest-worker.js
  Cache-Control: public, max-age=300, must-revalidate
  Content-Type: application/javascript; charset=utf-8

/play/amu-play.wasm
  Cache-Control: public, max-age=86400, must-revalidate
  Content-Type: application/wasm

/play/amu-play.wasm.provenance.json
  Cache-Control: public, max-age=86400, must-revalidate
  Content-Type: application/json; charset=utf-8

/play/build-amu-play.py
  Cache-Control: public, max-age=86400, must-revalidate
  Content-Type: text/plain; charset=utf-8
"""


def insert_headers_before_catchall(headers_text: str) -> str:
    if "/play/amu-play.wasm" in headers_text:
        return headers_text
    marker = "\n/*\n"
    idx = headers_text.rfind(marker)
    if idx < 0:
        raise ValueError("missing catch-all /* rule in _headers")
    return headers_text[:idx] + "\n" + PLAY_HEADERS_BLOCK.strip("\n") + "\n" + headers_text[idx:]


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
        raise ValueError("expected an intact native site candidate before play extension")
    inputs = json.loads((build / "inputs.json").read_text())
    if sha(build / "inputs.json") != receipt["inputsSha256"] or any(
        sha(path) != pin for path, pin in inputs.items()
    ):
        raise ValueError("input drift before play extension")

    provenance = json.loads((ROOT / "site/play/amu-play.wasm.provenance.json").read_text())
    expected_wasm_sha = provenance["output"]["sha256"]
    actual_wasm_sha = sha(ROOT / "site/play/amu-play.wasm")
    if actual_wasm_sha != expected_wasm_sha:
        raise ValueError(f"amu-play.wasm digest drift: {actual_wasm_sha} != {expected_wasm_sha}")

    for dest, src_rel in PLAY_ASSETS:
        src = (ROOT / src_rel).resolve(strict=True)
        if not src.is_relative_to(ROOT):
            raise ValueError(f"play source outside repo: {src}")
        target = candidate / dest
        if target.exists():
            raise ValueError(f"duplicate play destination: {dest}")
        write_bytes(target, src.read_bytes())
        inputs[str(src)] = sha(src)

    headers_path = candidate / "_headers"
    updated_headers = insert_headers_before_catchall(headers_path.read_text(encoding="utf-8"))
    write_bytes(headers_path, updated_headers.encode("utf-8"))

    # Re-run the existing native sitemap producer over the final HTML set.
    sitemap_folder = build / "play-sitemap"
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

    for rel in ("site/native/play_build.py", "site/native/check_play.py"):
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
        playFiles=list(PLAY_FILES),
        playPages=list(PLAY_PAGES),
        playWasmSha256=actual_wasm_sha,
        inputsSha256=sha(build / "inputs.json"),
    )
    (build / "receipt.json").write_text(json.dumps(receipt, indent=2) + "\n")
    print(
        "BUILT_PLAY",
        len(PLAY_FILES),
        "files;",
        len(final),
        "total files",
        flush=True,
    )
    return list(PLAY_FILES)
