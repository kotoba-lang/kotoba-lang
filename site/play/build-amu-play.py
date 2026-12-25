#!/usr/bin/env python3
"""Deterministically build site/play/amu-play.wasm from kotoba-lang/amu.

Uses the pinned Amu commit 14b125adc0bb8a2db9e06f1c7228a06307fb3c8b
(seed/FULL-MANIFEST, 63 files). Builds a compact browser compiler (~127.4 MiB
compiler + ~51.9 MiB guest = ~179.3 MiB combined, vs 551.4 + 294.4 MiB
unshrunk) by modifying only copies in the output folder, never the amu repo:
1. out-write-v: stream compiled Wasm bytes as lowercase hex on stdout and
   register the output file via FS2 op 66, because seed/82-wasm32-rt.kotoba
   refuses :fs/app-data-bytes (rk != 1) on wire 35.
2. io-not-text: return 0 (always valid UTF-8), because KOTOBA-1094 calls
   :fs/app-data :string :bytes on wire 35, which seed/82-wasm32-rt.kotoba
   refuses on wasm32-wasi; the browser editor only passes UTF-8 strings.
3. Compiler tables (seed/00-ns.kotoba constants, recomputed using the
   seed/gen-static-ns.kotoba region order): ~1/4 of forms/tokens/names,
   1 MiB output buffer, 512K heap words (MM-WORDS 19,267,584 -> 4,900,096).
4. Runtime arenas (seed/82-wasm32-rt.kotoba): shrink both the compiler's
   own wasi=true arena (KXRT-ITEMS 10M, 127.4 MiB total) via a 2-stage
   bootstrap and the emitted wasi=false browser guest arena (KXRT-ITEMS 2M,
   51.9 MiB total, still enough for the 1,000,000 sieve example).
"""
import argparse
import gzip
import hashlib
import json
import os
import re
import subprocess
import sys
from pathlib import Path

AMU_COMMIT = "14b125adc0bb8a2db9e06f1c7228a06307fb3c8b"
EXPECTED_UNITY_SHA256 = "f82ddb987189b68ed8d2d789d5d36b2cccec7e93e30e00ae024d7440b6151608"
EXPECTED_STAGE1_SHA256 = "6ffbb0a8d7292512f2cb2cf737b3dda956871bf39f5b00ebd792cbae39a6e8c4"
EXPECTED_PATCHED_SHA256 = "bef6b70bc95369538fe53954e926976261d83bef905b9a5ab430a5f6f79bbacb"
EXPECTED_WASM_SHA256 = "43789d69eb3c80fc860e04792abac2c6c20997619bb129f14ffc996b27174837"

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

# Region order from seed/gen-static-ns.kotoba
REGIONS = [
    "TOK", "NODE", "SYM", "HASH", "FN", "SCOPE", "SIR",
    "LABEL", "CODE", "FIX", "LIT", "LITB", "EXP", "OUT",
]
CAP_OVERRIDES = {
    "MM-TOK-CAP": 196608,
    "MM-NODE-CAP": 163840,
    "MM-SYM-CAP": 16384,
    "MM-HASH-CAP": 32768,
    "MM-FN-CAP": 2048,
    "MM-SCOPE-CAP": 16384,
    "MM-SIR-CAP": 122880,
    "MM-LABEL-CAP": 32768,
    "MM-CODE-CAP": 196608,
    "MM-FIX-CAP": 32768,
    "MM-LIT-CAP": 4096,
    "MM-LITB-CAP": 131072,
    "MM-EXP-CAP": 256,
    "MM-OUT-CAP": 1048576,
}
HEAP_WORDS = 524288

OLD_WASI_RT = """(def KXRT-PAIRS 4194304)
(def KXRT-POOL 67108864)
(def KXRT-VECTORS 524288)
(def KXRT-REGIONS 524288)
(def KXRT-ITEMS 33554432)
(def KXRT-VECTOR-MAX 33554432)
(def KXRT-VALUE-MAX 8388608)"""

NEW_WASI_RT = """(def KXRT-PAIRS 1048576)
(def KXRT-POOL 16777216)
(def KXRT-VECTORS 131072)
(def KXRT-REGIONS 131072)
(def KXRT-ITEMS 10485760)
(def KXRT-VECTOR-MAX 10485760)
(def KXRT-VALUE-MAX 2097152)"""

OLD_GUEST_RT = """(def KXRT-PAIRS 4194304)
(def KXRT-POOL 67108864)
(def KXRT-VECTORS 524288)
(def KXRT-REGIONS 524288)
(def KXRT-ITEMS 16777216)
(def KXRT-VECTOR-MAX 4194304)
(def KXRT-VALUE-MAX 8388608)"""

NEW_GUEST_RT = """(def KXRT-PAIRS 1048576)
(def KXRT-POOL 8388608)
(def KXRT-VECTORS 65536)
(def KXRT-REGIONS 65536)
(def KXRT-ITEMS 2097152)
(def KXRT-VECTOR-MAX 2097152)
(def KXRT-VALUE-MAX 2097152)"""


def shrink_mm(src: str) -> str:
    widths = {r: int(re.search(rf"\(def MM-{r}-W (\d+)\)", src).group(1)) for r in REGIONS}
    vals = {}
    base = 256
    for r in REGIONS:
        vals[f"MM-{r}-BASE"] = base
        cap = CAP_OVERRIDES[f"MM-{r}-CAP"]
        vals[f"MM-{r}-CAP"] = cap
        base += widths[r] * cap
    vals["MM-HEAP-BASE"] = base
    vals["MM-HEAP-END"] = base + HEAP_WORDS
    vals["MM-WORDS"] = base + HEAP_WORDS
    return re.sub(
        r"\(def (MM-[A-Z0-9-]+) (\d+)\)",
        lambda m: f"(def {m.group(1)} {vals[m.group(1)]})" if m.group(1) in vals else m.group(0),
        src,
    )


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

    for label, old in (
        ("out-write-v", OLD_OUT_WRITE_V),
        ("io-not-text", OLD_IO_NOT_TEXT),
        ("wasi KXRT-*", OLD_WASI_RT),
        ("guest KXRT-*", OLD_GUEST_RT),
    ):
        if unity.count(old) != 1:
            raise SystemExit(f"expected exactly one {label} block in unity source")

    stage1_src = unity.replace(OLD_WASI_RT, NEW_WASI_RT, 1)
    stage1_sha = sha256_bytes(stage1_src.encode("utf-8"))
    if stage1_sha != EXPECTED_STAGE1_SHA256:
        raise SystemExit(f"stage1 sha256 mismatch: {stage1_sha} != {EXPECTED_STAGE1_SHA256}")

    patched = (
        shrink_mm(unity)
        .replace(OLD_OUT_WRITE_V, NEW_OUT_WRITE_V, 1)
        .replace(OLD_IO_NOT_TEXT, NEW_IO_NOT_TEXT, 1)
        .replace(OLD_GUEST_RT, NEW_GUEST_RT, 1)
    )
    patched_sha = sha256_bytes(patched.encode("utf-8"))
    if patched_sha != EXPECTED_PATCHED_SHA256:
        raise SystemExit(f"patched sha256 mismatch: {patched_sha} != {EXPECTED_PATCHED_SHA256}")

    stage1_path = out_dir / "stage1-small.kotoba"
    stage1_bin = out_dir / "amu-small"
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
        "patchSummary": "Compact browser compiler build (127.4 MiB compiler + 51.9 MiB guest = 179.3 MiB combined, vs 551.4 + 294.4 MiB unshrunk): (1) out-write-v streams compiled Wasm bytes as lowercase hex lines on stdout framed by KOTOBA_PLAY_HEX_BEGIN/END and registers output existence via FS2 op 66; (2) io-not-text returns 0 because KOTOBA-1094 calls :fs/app-data :string :bytes on wire 35 which seed/82-wasm32-rt.kotoba refuses; (3) seed/00-ns.kotoba tables shrunk ~1/4 with 1 MiB output buffer and 512K heap words (MM-WORDS 19,267,584 -> 4,900,096); (4) wasi=true compiler arena shrunk (KXRT-ITEMS 10M) via 2-stage bootstrap and wasi=false guest arena shrunk (KXRT-ITEMS 2M, still passing the 1,000,000 sieve example).",
        "output": {
            "file": "amu-play.wasm",
            "sha256": wasm_sha,
            "bytes": len(wasm_bytes),
            "gzipBytes": gz_size,
        },
        "linearMemoryBytesOnStart": 133562368,
        "guestLinearMemoryBytesOnStart": 54394880,
        "reproduce": "python3 site/play/build-amu-play.py --amu /path/to/amu --output /path/to/out",
    }
    (out_dir / "amu-play.wasm.provenance.json").write_text(
        json.dumps(provenance, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(provenance, indent=2))


if __name__ == "__main__":
    main()
