#!/usr/bin/env python3
"""Deterministically build site/play/amu-play.wasm from kotoba-lang/amu.

Uses the pinned Amu commit ac1958415b13b3ffa6aad3af56f83d9ffe120ab9
(seed/FULL-MANIFEST, 63 files). Three minimal patches are applied for the
wasm32-wasi browser compiler build:
1. out-write-v: stream compiled Wasm bytes as lowercase hex on stdout and
   register the output file via FS2 op 66, because seed/82-wasm32-rt.kotoba
   refuses :fs/app-data-bytes (rk != 1) on wire 35.
2. io-not-text: return 0 (always valid UTF-8), because KOTOBA-1094 calls
   :fs/app-data :string :bytes on wire 35, which seed/82-wasm32-rt.kotoba
   refuses on wasm32-wasi; the browser editor only passes UTF-8 strings.
3. KXRT-ITEMS: raise the wasm32-wasi compiler's own vector-items arena from
   33554432 (32M) to 50331648 (48M) via a 2-stage bootstrap, because preview.4
   raised MM-WORDS to 19,267,584 and compiling text/printing/vectors lessons
   otherwise exhausts 32M vector items.
"""
import argparse
import gzip
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

AMU_COMMIT = "ac1958415b13b3ffa6aad3af56f83d9ffe120ab9"
EXPECTED_UNITY_SHA256 = "2830dcb4e121e1a621b0d0a428c18036da8dce59716880418f214397f842a84b"
EXPECTED_STAGE1_SHA256 = "2ebbaa9548792ac49579f254a8146e8e6c9c3e64aaab4a4719bddef01aeff5f1"
EXPECTED_PATCHED_SHA256 = "fe131a93ba76fe4b00deafbdc07a2d9c82686b85e877e1ed8c0a67beca6775a0"
EXPECTED_WASM_SHA256 = "f0df76a0e5b982a88a226d262874b73fa0de4f6daa65275fefc68bb96025953f"

OLD_OUT_WRITE_V = """(defn- out-write-v [V :vector-i64 path :string a :i64 n :i64] :i64
  (let [RF (if (> n out-wchunk) (out-rq-new path 1 out-wchunk) (vector-alloc 1))]
    (loop [i a tw 0]
      (let [e (if (< (+ i out-wchunk) (+ a n)) (+ i out-wchunk) (+ a n))
            m (- e i)
            d (+ (string-length path) 7)
            R (if (and (= tw 1) (= m out-wchunk)) RF (out-rq-new path tw m))
            z (out-rq-send (io-bput-words R V i e (- d i)) path tw d m)]
        (if (>= e (+ a n)) n (recur e 1))))))"""

NEW_OUT_WRITE_V = """(defn- out-write-v [V :vector-i64 path :string a :i64 n :i64] :i64
  (let [h (io-out (string-concat "KOTOBA_PLAY_HEX_BEGIN:" (string-concat path (string-concat ":" (string-concat (mem-u2dec n) "\\n")))))
        w (io-write-hex V a n)
        e (io-out "KOTOBA_PLAY_HEX_END\\n")
        m (io-fs2-text 66 path "ok")]
    n))"""

OLD_IO_NOT_TEXT = """(defn- io-not-text [path :string] :i64
  (arena-scope
    (let [b (typed-cap-call :fs/app-data :string :bytes (io-fs2-header 65 path)) n (bytes-count b)]
      (loop [i 5 ln 1 col 1]
        (if (>= i n) 0
          (let [c (bytes-at b i)
                w (cond (< c 128) 1 (< c 194) 0 (< c 224) 2 (< c 240) 3 (< c 245) 4 :else 0)
                d (if (and (> w 1) (<= (+ i w) n)) (bytes-at b (+ i 1)) 0)]
            (if (and (> w 0) (<= (+ i w) n)
                     (or (= w 1)
                         (and (= (bit-and d 192) 128)
                              (not (or (and (= c 224) (< d 160)) (and (= c 237) (>= d 160)) (and (= c 240) (< d 144)) (and (= c 244) (>= d 144))))
                              (or (< w 3) (= (bit-and (bytes-at b (+ i 2)) 192) 128))
                              (or (< w 4) (= (bit-and (bytes-at b (+ i 3)) 192) 128)))))
              (if (= c 10) (recur (+ i 1) (+ ln 1) 1) (recur (+ i w) ln (+ col 1)))
              (+ (* ln 16777216) col))))))))"""

NEW_IO_NOT_TEXT = """(defn- io-not-text [path :string] :i64
  0)"""

OLD_KXRT_ITEMS = "(def KXRT-ITEMS 33554432)"
NEW_KXRT_ITEMS = "(def KXRT-ITEMS 50331648)"


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--amu", type=Path, required=True, help="Path to kotoba-lang/amu checkout at pinned commit")
    p.add_argument("--output", type=Path, required=True, help="Output directory for amu-play.wasm and provenance")
    p.add_argument("--compiler", type=Path, help="Stage-1 full compiler path (default: <amu>/bin/amu-linux-x86_64)")
    args = p.parse_args()

    amu = args.amu.resolve(strict=True)
    out_dir = args.output.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    compiler = (args.compiler or (amu / "bin/amu-linux-x86_64")).resolve(strict=True)

    head = subprocess.check_output(["git", "-C", str(amu), "rev-parse", "HEAD"], text=True).strip()
    if head != AMU_COMMIT:
        raise SystemExit(f"expected amu commit {AMU_COMMIT}, got {head}")

    manifest = amu / "seed/FULL-MANIFEST"
    paths = [l.strip() for l in manifest.read_text().splitlines() if l.strip() and not l.strip().startswith("#")]
    unity = "".join((amu / rel).read_text() + "\n" for rel in paths)
    unity_sha = sha256_bytes(unity.encode("utf-8"))
    if unity_sha != EXPECTED_UNITY_SHA256:
        raise SystemExit(f"unity sha256 mismatch: {unity_sha} != {EXPECTED_UNITY_SHA256}")

    for label, old in (("out-write-v", OLD_OUT_WRITE_V), ("io-not-text", OLD_IO_NOT_TEXT), ("KXRT-ITEMS", OLD_KXRT_ITEMS)):
        if unity.count(old) != 1:
            raise SystemExit(f"expected exactly one {label} definition in unity source")

    stage1_src = unity.replace(OLD_KXRT_ITEMS, NEW_KXRT_ITEMS, 1)
    stage1_sha = sha256_bytes(stage1_src.encode("utf-8"))
    if stage1_sha != EXPECTED_STAGE1_SHA256:
        raise SystemExit(f"stage1 sha256 mismatch: {stage1_sha} != {EXPECTED_STAGE1_SHA256}")

    patched = (
        unity.replace(OLD_OUT_WRITE_V, NEW_OUT_WRITE_V, 1)
        .replace(OLD_IO_NOT_TEXT, NEW_IO_NOT_TEXT, 1)
        .replace(OLD_KXRT_ITEMS, NEW_KXRT_ITEMS, 1)
    )
    patched_sha = sha256_bytes(patched.encode("utf-8"))
    if patched_sha != EXPECTED_PATCHED_SHA256:
        raise SystemExit(f"patched sha256 mismatch: {patched_sha} != {EXPECTED_PATCHED_SHA256}")

    stage1_path = out_dir / "stage1-48m.kotoba"
    stage1_bin = out_dir / "amu-48m"
    unity_path = out_dir / "full-unity-play.kotoba"
    wasm_path = out_dir / "amu-play.wasm"
    for f in (stage1_bin, wasm_path):
        if f.exists():
            f.unlink()
    stage1_path.write_text(stage1_src, encoding="utf-8")
    unity_path.write_text(patched, encoding="utf-8")

    env = {**os.environ, "KEXE_CAP_RESOURCES_35": str(out_dir)}
    res1 = subprocess.run(
        [str(compiler), "compile", str(stage1_path), "--target", "x86_64-linux", "--output", str(stage1_bin), "--format", "host-entry"],
        env=env,
        capture_output=True,
        text=True,
        timeout=300,
    )
    if res1.returncode != 0:
        sys.stderr.write(res1.stdout + res1.stderr)
        raise SystemExit(f"stage-1 amu compile failed with exit {res1.returncode}")
    stage1_bin.chmod(0o755)

    res2 = subprocess.run(
        [str(stage1_bin), "compile", str(unity_path), "--target", "wasm32-wasi", "--output", str(wasm_path)],
        env=env,
        capture_output=True,
        text=True,
        timeout=300,
    )
    if res2.returncode != 0:
        sys.stderr.write(res2.stdout + res2.stderr)
        raise SystemExit(f"stage-2 amu compile failed with exit {res2.returncode}")

    wasm_bytes = wasm_path.read_bytes()
    wasm_sha = sha256_bytes(wasm_bytes)
    if wasm_sha != EXPECTED_WASM_SHA256:
        raise SystemExit(f"wasm sha256 mismatch: {wasm_sha} != {EXPECTED_WASM_SHA256}")

    gz_size = len(gzip.compress(wasm_bytes, compresslevel=9, mtime=0))
    provenance = {
        "schema": "kotoba.play.wasm-provenance/v1",
        "amuRepository": "https://github.com/kotoba-lang/amu",
        "amuCommit": AMU_COMMIT,
        "manifest": "seed/FULL-MANIFEST",
        "manifestFiles": len(paths),
        "target": "wasm32-wasi",
        "unitySha256": unity_sha,
        "stage1SourceSha256": stage1_sha,
        "patchedSourceSha256": patched_sha,
        "patchSummary": "Three minimal patches for the wasm32-wasi browser compiler: (1) replace out-write-v to emit compiled Wasm bytes as lowercase hex lines on :io/write stdout framed by KOTOBA_PLAY_HEX_BEGIN/END and register output existence via FS2 op 66; (2) stub io-not-text to return 0 because KOTOBA-1094 calls :fs/app-data :string :bytes on wire 35 which seed/82-wasm32-rt.kotoba refuses; (3) raise wasm32-wasi KXRT-ITEMS from 33554432 to 50331648 (48M) via a 2-stage bootstrap so text/printing/vectors lessons fit above MM-WORDS 19,267,584.",
        "output": {
            "file": "amu-play.wasm",
            "sha256": wasm_sha,
            "bytes": len(wasm_bytes),
            "gzipBytes": gz_size,
        },
        "linearMemoryBytesOnStart": 578158592,
        "reproduce": "python3 site/play/build-amu-play.py --amu /path/to/amu --output /path/to/out",
    }
    (out_dir / "amu-play.wasm.provenance.json").write_text(
        json.dumps(provenance, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(provenance, indent=2))


if __name__ == "__main__":
    main()
