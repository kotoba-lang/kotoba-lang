#!/usr/bin/env python3
"""Deterministically build site/play/amu-play.wasm from kotoba-lang/amu.

Uses the pinned Amu commit 528d74b8006b862e77e764eaacd62e92c8b7dddc
(seed/FULL-MANIFEST, 63 files). Only one function (out-write-v) is patched
so compiled Wasm bytes stream as lowercase hex on stdout and register the
output file via FS2 op 66, working around seed/82-wasm32-rt.kotoba refusing
:fs/app-data-bytes (rk != 1) on wire 35.
"""
import argparse
import gzip
import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

AMU_COMMIT = "528d74b8006b862e77e764eaacd62e92c8b7dddc"
EXPECTED_UNITY_SHA256 = "6d67d67481fc4e5fd49a718ea7bc458168d43a128eb21ea30cfa6bef89695033"
EXPECTED_PATCHED_SHA256 = "85d09129c286ab62217402d2ce51588ca73a95307ab3ab9b00dbf326c114d7d5"
EXPECTED_WASM_SHA256 = "023b81331b04a74d1ef755870d16691cd0340982fe9f47e14d72fb70d82e64f9"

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


def sha256_bytes(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--amu", type=Path, required=True, help="Path to kotoba-lang/amu checkout at pinned commit")
    p.add_argument("--output", type=Path, required=True, help="Output directory for amu-play.wasm and provenance")
    p.add_argument("--compiler", type=Path, help="Compiler path (default: <amu>/bin/x86_64-linux/amu)")
    args = p.parse_args()

    amu = args.amu.resolve(strict=True)
    out_dir = args.output.resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    compiler = (args.compiler or (amu / "bin/x86_64-linux/amu")).resolve(strict=True)

    head = subprocess.check_output(["git", "-C", str(amu), "rev-parse", "HEAD"], text=True).strip()
    if head != AMU_COMMIT:
        raise SystemExit(f"expected amu commit {AMU_COMMIT}, got {head}")

    manifest = amu / "seed/FULL-MANIFEST"
    paths = [l.strip() for l in manifest.read_text().splitlines() if l.strip() and not l.strip().startswith("#")]
    unity = "".join((amu / rel).read_text() + "\n" for rel in paths)
    unity_sha = sha256_bytes(unity.encode("utf-8"))
    if unity_sha != EXPECTED_UNITY_SHA256:
        raise SystemExit(f"unity sha256 mismatch: {unity_sha} != {EXPECTED_UNITY_SHA256}")

    if unity.count(OLD_OUT_WRITE_V) != 1:
        raise SystemExit("expected exactly one out-write-v definition in unity source")
    patched = unity.replace(OLD_OUT_WRITE_V, NEW_OUT_WRITE_V, 1)
    patched_sha = sha256_bytes(patched.encode("utf-8"))
    if patched_sha != EXPECTED_PATCHED_SHA256:
        raise SystemExit(f"patched sha256 mismatch: {patched_sha} != {EXPECTED_PATCHED_SHA256}")

    unity_path = out_dir / "full-unity-play.kotoba"
    wasm_path = out_dir / "amu-play.wasm"
    if wasm_path.exists():
        wasm_path.unlink()
    unity_path.write_text(patched, encoding="utf-8")

    env = {**os.environ, "KEXE_CAP_RESOURCES_35": str(out_dir)}
    res = subprocess.run(
        [str(compiler), "compile", str(unity_path), "--target", "wasm32-wasi", "--output", str(wasm_path)],
        env=env,
        capture_output=True,
        text=True,
        timeout=300,
    )
    if res.returncode != 0:
        sys.stderr.write(res.stdout + res.stderr)
        raise SystemExit(f"amu compile failed with exit {res.returncode}")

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
        "patchedSourceSha256": patched_sha,
        "patchSummary": "Replace out-write-v (1 function) to emit compiled Wasm bytes as lowercase hex lines on :io/write stdout framed by KOTOBA_PLAY_HEX_BEGIN/END and register output existence via FS2 op 66, because seed/82-wasm32-rt.kotoba refuses :fs/app-data-bytes (rk != 1) on wire 35.",
        "output": {
            "file": "amu-play.wasm",
            "sha256": wasm_sha,
            "bytes": len(wasm_bytes),
            "gzipBytes": gz_size,
        },
        "linearMemoryBytesOnStart": 443744256,
        "reproduce": "python3 site/play/build-amu-play.py --amu /path/to/amu --output /path/to/out",
    }
    (out_dir / "amu-play.wasm.provenance.json").write_text(
        json.dumps(provenance, indent=2) + "\n", encoding="utf-8"
    )
    print(json.dumps(provenance, indent=2))


if __name__ == "__main__":
    main()
