#!/usr/bin/env python3
"""KOTOBA-984 / AWAI-535 — Real Amu Native ARM64 Mach-O Benchmark Baseline Runner.

Record-only local measurement harness (zero external dependencies, Python 3 stdlib only,
zero .sh/.mjs). Compiles `native/src/kotoba/lang/snapshot_v2_bridge_cli.kotoba` with the
pinned Amu selfhost compiler (`native/native.json`) into a standalone ARM64 Mach-O binary
on Extreme SSD and measures real native ARM64 timings against the PR #947 Python hosted
baseline on the same host:

  1. SHA-256 (0x12) vs BLAKE3 (0x1e) block CIDv1 verification (1 KiB / 16 KiB / 64 KiB)
  2. Prolly 400-key canonical tree build (golden root
     `bafyreict4d64gmmt6j33twjd5edmjckp65kxzrbd26tiyqwjhjqhuo3pom`) & structural delta diff
  3. CARv2 0x0401 multi-hash binary-search lookup & contiguous snapshot/v2 hydration
  4. Framed `yataverse.kotobase.bridge/v1` IPC round-trip latency (cli-hex-arg & framed-file-ipc)

Every number emitted in `results.json` comes strictly from live executions of the compiled
Amu ARM64 Mach-O binary and same-host Python reference. Labelled `record-only` per AWAI-535.
"""

import argparse
import datetime
import hashlib
import json
import os
import platform
import statistics
import struct
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[3]
PR947_DIR = ROOT / "docs/evidence/kotoba-984-ipld-layout-comparison-20261214"
sys.path.insert(0, str(PR947_DIR))

import ipld_codec  # noqa: E402
import layouts  # noqa: E402

DEFAULT_WORK = Path("/Volumes/Extreme SSD/261201-development/tmp/kotoba-native-track2")
DEFAULT_BIN = DEFAULT_WORK / "snapshot-v2-bridge-cli"
GOLDEN_PROLLY_400_CID = "bafyreict4d64gmmt6j33twjd5edmjckp65kxzrbd26tiyqwjhjqhuo3pom"
PR401_ARCHIVE_SHA256 = "1663465bf0e4454d35f857ece49df364324bc45ec5cc6c4a314878867ddda64b"
PR401_ARCHIVE_BLAKE3 = "935442b2839beb79c937fb79192487cf2f9bde02fc61840d6d26cc411d97bf2e"
PR401_INDEX_SHA256 = "880581688409b15fc05f3d961503f1105825e4fe5e5ae86932e50fecbb713555"


def percentile(samples: list[float], p: float) -> float:
    s = sorted(samples)
    if not s:
        return 0.0
    k = (len(s) - 1) * (p / 100.0)
    lo = int(k)
    hi = min(lo + 1, len(s) - 1)
    frac = k - lo
    return s[lo] + (s[hi] - s[lo]) * frac


def summarize_ms(samples_ms: list[float], payload_bytes: int = 0) -> dict:
    p50 = percentile(samples_ms, 50.0)
    p95 = percentile(samples_ms, 95.0)
    out = {
        "samples_ms": [round(x, 4) for x in samples_ms],
        "min_ms": round(min(samples_ms), 4),
        "p50_ms": round(p50, 4),
        "p95_ms": round(p95, 4),
        "max_ms": round(max(samples_ms), 4),
        "mean_ms": round(statistics.mean(samples_ms), 4),
    }
    if payload_bytes > 0 and p50 > 0:
        out["payload_bytes"] = payload_bytes
        out["throughput_mb_s_p50"] = round((payload_bytes / (1024 * 1024)) / (p50 / 1000.0), 3)
    return out


def frame_encode(obj: dict) -> bytes:
    raw = ipld_codec.encode_dag_cbor(obj)
    return struct.pack("<I", len(raw)) + raw


def frame_decode(buf: bytes) -> dict:
    if len(buf) < 4:
        raise RuntimeError(f"truncated frame ({len(buf)} B)")
    expected = struct.unpack("<I", buf[:4])[0]
    if len(buf) != 4 + expected:
        raise RuntimeError(f"frame length mismatch: header={expected}, actual={len(buf) - 4}")
    return ipld_codec.decode_dag_cbor(buf[4:])


def compile_native_cli(work_dir: Path, bin_path: Path) -> dict:
    spec = json.loads((ROOT / "native/native.json").read_text())
    amu = spec["amu"]
    amu_dir = work_dir / "work/amu" / amu["dir"]
    cli = amu_dir / amu["cli"]
    if not cli.is_file():
        subprocess.run(
            [sys.executable, "-I", str(ROOT / "scripts/native_check.py"), "--work", str(work_dir / "work")],
            check=True,
        )
    lib_roots = []
    for lib in spec["libraries"]:
        lib_roots.append(work_dir / "work/lib" / lib["repo"].replace("/", "_") / lib["revision"] / lib["root"])

    entry = ROOT / "native/src/kotoba/lang/snapshot_v2_bridge_cli.kotoba"
    lock = work_dir / "snapshot-v2-bridge-cli.ksl"
    subprocess.run(
        [
            sys.executable, "-I", str(ROOT / "scripts/native_lock.py"),
            str(entry),
            "--root", str(ROOT / "native/src"),
            *[arg for r in lib_roots for arg in ("--root", str(r))],
            "--out", str(lock),
        ],
        check=True,
        capture_output=True,
    )
    bin_path.parent.mkdir(parents=True, exist_ok=True)
    if bin_path.exists():
        bin_path.unlink()
    t0 = time.perf_counter()
    res = subprocess.run(
        [
            str(cli), "compile", str(entry),
            "--source-lock", str(lock),
            "--runtime-profile", "amu-command",
            "-o", str(bin_path),
        ],
        check=True,
        capture_output=True,
        text=True,
    )
    compile_ms = (time.perf_counter() - t0) * 1000.0
    bin_bytes = bin_path.read_bytes()
    return {
        "amu_repo": amu["repo"],
        "amu_revision": amu["revision"],
        "amu_cli_sha256": amu["files"][amu["cli"]],
        "runtime_profile": "amu-command",
        "binary_path": str(bin_path),
        "binary_bytes": len(bin_bytes),
        "binary_sha256": hashlib.sha256(bin_bytes).hexdigest(),
        "compile_ms": round(compile_ms, 2),
        "compile_stdout": res.stdout.strip(),
    }


class NativeBridgeRunner:
    def __init__(self, bin_path: Path, ipc_dir: Path):
        self.bin_path = bin_path
        self.ipc_dir = ipc_dir
        self.ipc_dir.mkdir(parents=True, exist_ok=True)
        self.dir_fd = os.open(str(self.ipc_dir), os.O_RDONLY)

    def close(self):
        os.close(self.dir_fd)

    def _run_file_raw(self, req_name: str, res_name: str, repeat: int = 1) -> float:
        res_path = self.ipc_dir / res_name
        if res_path.exists():
            res_path.unlink()
        dfd = self.dir_fd

        def setup_fd3():
            if dfd != 3:
                os.dup2(dfd, 3)
                os.close(dfd)

        argv = [str(self.bin_path), "--file", req_name, res_name]
        if repeat > 1:
            argv.append(str(repeat))
        t0 = time.perf_counter()
        subprocess.run(argv, check=True, capture_output=True, pass_fds=(dfd,), preexec_fn=setup_fd3)
        return (time.perf_counter() - t0) * 1000.0

    def call_file(self, obj: dict) -> tuple[dict, float, int, int]:
        req_bytes = frame_encode(obj)
        (self.ipc_dir / "req.bin").write_bytes(req_bytes)
        elapsed_ms = self._run_file_raw("req.bin", "res.bin", 1)
        res_bytes = (self.ipc_dir / "res.bin").read_bytes()
        return frame_decode(res_bytes), elapsed_ms, len(req_bytes), len(res_bytes)

    def bench_file(
        self,
        obj: dict,
        warmup: int = 2,
        iters: int = 11,
        in_proc_batch: int = 1,
        payload_bytes: int = 0,
    ) -> dict:
        req_bytes = frame_encode(obj)
        (self.ipc_dir / "req.bin").write_bytes(req_bytes)

        # Warmup
        for _ in range(warmup):
            self._run_file_raw("req.bin", "res.bin", 1)
        last_res = (self.ipc_dir / "res.bin").read_bytes()
        decoded = frame_decode(last_res)
        if not decoded.get("ok"):
            raise RuntimeError(f"native bridge returned error: {decoded}")

        # 1. End-to-end subprocess + binary file IPC (repeat=1)
        e2e_samples = [self._run_file_raw("req.bin", "res.bin", 1) for _ in range(iters)]
        out = {
            "warmup": warmup,
            "iters": iters,
            "req_frame_bytes": len(req_bytes),
            "res_frame_bytes": len(last_res),
            "e2e_file_ipc": summarize_ms(e2e_samples, payload_bytes),
        }

        # 2. Pure in-process native ARM64 compute via differential batching:
        #    (T(batch + 1) - T(1)) / batch cancels fixed spawn + FS2 file-IPC overhead.
        if in_proc_batch > 1:
            for _ in range(max(1, warmup // 2)):
                self._run_file_raw("req.bin", "res.bin", in_proc_batch + 1)
            batch_samples = []
            for _ in range(iters):
                t_one = self._run_file_raw("req.bin", "res.bin", 1)
                t_many = self._run_file_raw("req.bin", "res.bin", in_proc_batch + 1)
                per_op = max(0.0001, (t_many - t_one) / float(in_proc_batch))
                batch_samples.append(per_op)
            out["in_process_batch_n"] = in_proc_batch
            out["in_process_native"] = summarize_ms(batch_samples, payload_bytes)

        return out

    def bench_hex_arg(self, obj: dict, warmup: int = 2, iters: int = 11) -> dict:
        req_hex = frame_encode(obj).hex()
        for _ in range(warmup):
            subprocess.run([str(self.bin_path), req_hex], check=True, capture_output=True, text=True)
        samples = []
        last_out = ""
        for _ in range(iters):
            t0 = time.perf_counter()
            r = subprocess.run([str(self.bin_path), req_hex], check=True, capture_output=True, text=True)
            samples.append((time.perf_counter() - t0) * 1000.0)
            last_out = r.stdout.strip()
        decoded = frame_decode(bytes.fromhex(last_out))
        if not decoded.get("ok"):
            raise RuntimeError(f"hex-arg call failed: {decoded}")
        return {
            "warmup": warmup,
            "iters": iters,
            "req_hex_chars": len(req_hex),
            "res_hex_chars": len(last_out),
            "e2e_cli_hex_arg": summarize_ms(samples),
        }


def pure_python_blake3(data: bytes) -> bytes:
    """Reference pure-Python BLAKE3-256 (matching official BLAKE3 spec) for same-host comparison."""
    IV = [
        0x6A09E667, 0xBB67AE85, 0x3C6EF372, 0xA54FF53A,
        0x510E527F, 0x9B05688C, 0x1F83D9AB, 0x5BE0CD19,
    ]
    MSG_PERM = [2, 6, 3, 10, 7, 0, 4, 13, 1, 11, 12, 5, 9, 14, 15, 8]
    M32 = 0xFFFFFFFF

    def rotr(x: int, n: int) -> int:
        return ((x >> n) | (x << (32 - n))) & M32

    def compress(cv: list[int], block: bytes, counter: int, blen: int, flags: int) -> list[int]:
        m = list(struct.unpack("<16I", block.ljust(64, b"\x00")))
        s = cv[:8] + IV[:4] + [counter & M32, (counter >> 32) & M32, blen, flags]
        for _ in range(7):
            for a, b, c, d, mx, my in (
                (0, 4, 8, 12, m[0], m[1]), (1, 5, 9, 13, m[2], m[3]),
                (2, 6, 10, 14, m[4], m[5]), (3, 7, 11, 15, m[6], m[7]),
                (0, 5, 10, 15, m[8], m[9]), (1, 6, 11, 12, m[10], m[11]),
                (2, 7, 8, 13, m[12], m[13]), (3, 4, 9, 14, m[14], m[15]),
            ):
                s[a] = (s[a] + s[b] + mx) & M32
                s[d] = rotr(s[d] ^ s[a], 16)
                s[c] = (s[c] + s[d]) & M32
                s[b] = rotr(s[b] ^ s[c], 12)
                s[a] = (s[a] + s[b] + my) & M32
                s[d] = rotr(s[d] ^ s[a], 8)
                s[c] = (s[c] + s[d]) & M32
                s[b] = rotr(s[b] ^ s[c], 7)
            m = [m[i] for i in MSG_PERM]
        return [(s[i] ^ s[i + 8]) & M32 for i in range(8)]

    def chunk_cv(chunk: bytes, counter: int, is_root: bool) -> list[int]:
        if not chunk:
            return compress(IV, b"", counter, 0, 1 | 2 | (8 if is_root else 0))
        cv = IV[:]
        for off in range(0, len(chunk), 64):
            blk = chunk[off:off + 64]
            flags = (1 if off == 0 else 0) | (2 if off + 64 >= len(chunk) else 0)
            if is_root and off + 64 >= len(chunk):
                flags |= 8
            cv = compress(cv, blk, counter, len(blk), flags)
        return cv

    if len(data) <= 1024:
        return struct.pack("<8I", *chunk_cv(data, 0, True))
    stack: list[list[int]] = []
    num_chunks = (len(data) + 1023) // 1024
    for idx in range(num_chunks - 1):
        cv = chunk_cv(data[idx * 1024:(idx + 1) * 1024], idx, False)
        total = idx + 1
        while (total & 1) == 0:
            left = stack.pop()
            cv = compress(IV, struct.pack("<16I", *(left + cv)), 0, 64, 4)
            total >>= 1
        stack.append(cv)
    cur = chunk_cv(data[(num_chunks - 1) * 1024:], num_chunks - 1, False)
    while len(stack) > 1:
        left = stack.pop()
        cur = compress(IV, struct.pack("<16I", *(left + cur)), 0, 64, 4)
    left = stack.pop()
    root = compress(IV, struct.pack("<16I", *(left + cur)), 0, 64, 4 | 8)
    return struct.pack("<8I", *root)


def make_blake3_raw_cid(payload: bytes) -> str:
    raw = bytes([0x01, 0x55, 0x1E, 0x20]) + pure_python_blake3(payload)
    return "b" + ipld_codec.base32_lower_encode(raw)


def bench_python_fn(fn, warmup: int = 2, iters: int = 11, batch: int = 1, payload_bytes: int = 0) -> dict:
    for _ in range(warmup):
        fn()
    samples = []
    for _ in range(iters):
        t0 = time.perf_counter()
        for _ in range(batch):
            fn()
        samples.append(((time.perf_counter() - t0) * 1000.0) / float(batch))
    return summarize_ms(samples, payload_bytes)


def host_metadata() -> dict:
    def sysctl(key: str) -> str:
        r = subprocess.run(["sysctl", "-n", key], capture_output=True, text=True)
        return r.stdout.strip() if r.returncode == 0 else "unknown"

    git_head = subprocess.run(["git", "rev-parse", "HEAD"], cwd=ROOT, capture_output=True, text=True, check=True).stdout.strip()
    return {
        "measured_at_utc": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "git_head": git_head,
        "hw_model": sysctl("hw.model"),
        "cpu_brand": sysctl("machdep.cpu.brand_string"),
        "logical_cpus": int(sysctl("hw.logicalcpu") or "0"),
        "mem_gib": round(int(sysctl("hw.memsize") or "0") / (1024 ** 3), 1),
        "os": platform.platform(),
        "machine": platform.machine(),
        "python_version": platform.python_version(),
    }


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--work", type=Path, default=DEFAULT_WORK)
    ap.add_argument("--bin", type=Path, default=DEFAULT_BIN)
    ap.add_argument("--out", type=Path, default=Path(__file__).resolve().parent / "results.json")
    ap.add_argument("--warmup", type=int, default=2)
    ap.add_argument("--iters", type=int, default=11)
    args = ap.parse_args()

    build_info = compile_native_cli(args.work, args.bin)
    print(f"[build] compiled {build_info['binary_path']} ({build_info['binary_bytes']} B, sha256={build_info['binary_sha256'][:16]}...)")

    runner = NativeBridgeRunner(args.bin, args.work / "bench-ipc")
    try:
        # ── 0. Verify golden parity & descriptor ────────────────────────────
        desc_resp, _, _, _ = runner.call_file({
            "op": "describe",
            "protocol": "yataverse.kotobase.bridge/v1",
            "requestId": 1,
        })
        assert desc_resp["ok"]
        desc = desc_resp["result"]
        assert desc["wasmRequired"] is False
        assert desc["supportsBlake3"] is True
        assert desc["supportsPageZstd"] is True
        assert desc["transports"] == ["cli-hex-arg", "framed-file-ipc"]

        # ── 1. Workload A: SHA-256 (0x12) vs BLAKE3 (0x1e) Block CIDv1 Verify ─
        print("[bench] Workload A: SHA-256 vs BLAKE3 block CIDv1 verification (1 KiB / 16 KiB / 64 KiB)...")
        block_verify_results = {}
        for size_label, size_bytes, batch_sha, batch_b3 in [
            ("1KiB", 1024, 40, 20),
            ("16KiB", 16384, 10, 6),
            ("64KiB", 65536, 4, 3),
        ]:
            payload = bytes((i % 251) for i in range(size_bytes))
            cid_sha = ipld_codec.make_cid_v1(ipld_codec.CODEC_RAW, payload)[0]
            cid_b3 = make_blake3_raw_cid(payload)

            req_sha = {
                "op": "verify_block",
                "protocol": "yataverse.kotobase.bridge/v1",
                "requestId": 100,
                "cid": cid_sha,
                "payload": payload,
            }
            req_b3 = {
                "op": "verify_block",
                "protocol": "yataverse.kotobase.bridge/v1",
                "requestId": 101,
                "cid": cid_b3,
                "payload": payload,
                "allowBlake3": True,
            }
            nat_sha = runner.bench_file(req_sha, warmup=args.warmup, iters=args.iters, in_proc_batch=batch_sha, payload_bytes=size_bytes)
            nat_b3 = runner.bench_file(req_b3, warmup=args.warmup, iters=args.iters, in_proc_batch=batch_b3, payload_bytes=size_bytes)

            # Same-host Python hosted comparisons:
            # - Python hashlib.sha256 (C OpenSSL backend) via PR #947 ipld_codec.verify_block
            # - Pure-Python BLAKE3 (no C extension) for pure-implementation comparison
            py_sha = bench_python_fn(
                lambda c=cid_sha, p=payload: ipld_codec.verify_block(c, p),
                warmup=args.warmup, iters=args.iters, batch=200, payload_bytes=size_bytes,
            )
            py_b3 = bench_python_fn(
                lambda p=payload: pure_python_blake3(p),
                warmup=args.warmup, iters=args.iters, batch=max(1, 32768 // size_bytes), payload_bytes=size_bytes,
            )
            block_verify_results[size_label] = {
                "bytes": size_bytes,
                "sha256_cid": cid_sha,
                "blake3_cid": cid_b3,
                "amu_native_sha256": nat_sha,
                "amu_native_blake3": nat_b3,
                "python_openssl_sha256": py_sha,
                "python_pure_blake3": py_b3,
            }
            print(
                f"  {size_label}: native SHA-256={nat_sha['in_process_native']['p50_ms']:.3f}ms "
                f"({nat_sha['in_process_native']['throughput_mb_s_p50']:.2f} MB/s) | "
                f"native BLAKE3={nat_b3['in_process_native']['p50_ms']:.3f}ms "
                f"({nat_b3['in_process_native']['throughput_mb_s_p50']:.2f} MB/s) | "
                f"pure-Py BLAKE3={py_b3['p50_ms']:.3f}ms"
            )

        # ── 2. Workload B: Prolly 400-key Canonical Tree Build & Delta Diff ──
        print("[bench] Workload B: Prolly 400-key canonical tree build & structural delta diff...")
        entries400 = [[f"k{i:05d}", i] for i in range(400)]
        req_prolly400 = {
            "op": "build_prolly_root",
            "protocol": "yataverse.kotobase.bridge/v1",
            "requestId": 200,
            "entries": entries400,
            "targetChunk": 32,
        }
        p400_resp, _, _, _ = runner.call_file(req_prolly400)
        assert p400_resp["result"]["rootCid"] == GOLDEN_PROLLY_400_CID
        p400_blocks = p400_resp["result"]["blocks"]

        entries400_b = list(entries400)
        entries400_b[200] = ["k00200", 999999]
        p400_b_resp, _, _, _ = runner.call_file({
            "op": "build_prolly_root",
            "protocol": "yataverse.kotobase.bridge/v1",
            "requestId": 201,
            "entries": entries400_b,
            "targetChunk": 32,
        })
        combined = {c: raw for c, raw in p400_blocks}
        for c, raw in p400_b_resp["result"]["blocks"]:
            combined[c] = raw
        req_diff400 = {
            "op": "diff_prolly_roots",
            "protocol": "yataverse.kotobase.bridge/v1",
            "requestId": 202,
            "blocks": [[c, raw] for c, raw in combined.items()],
            "rootA": p400_resp["result"]["rootCid"],
            "rootB": p400_b_resp["result"]["rootCid"],
        }
        diff_resp, _, _, _ = runner.call_file(req_diff400)
        assert diff_resp["ok"] and diff_resp["result"]["deltaBlocks"] == 2

        nat_prolly400 = runner.bench_file(req_prolly400, warmup=args.warmup, iters=args.iters, in_proc_batch=5)
        nat_diff400 = runner.bench_file(req_diff400, warmup=args.warmup, iters=args.iters, in_proc_batch=10)

        # Same-host PR #947 Python baseline for Prolly 400-key build & diff
        py_entries400 = [(f"k{i:05d}", i) for i in range(400)]
        py_entries400_b = list(py_entries400)
        py_entries400_b[200] = ("k00200", 999999)

        def py_build_400():
            st = layouts.BlockStore()
            rc = layouts.build_prolly_tree(st, py_entries400, target_chunk=32)
            assert rc == GOLDEN_PROLLY_400_CID
            return st, rc

        st_shared, py_ra = py_build_400()
        py_rb = layouts.build_prolly_tree(st_shared, py_entries400_b, target_chunk=32)
        py_prolly400 = bench_python_fn(py_build_400, warmup=args.warmup, iters=args.iters, batch=10)
        py_diff400 = bench_python_fn(
            lambda: layouts.ordered_tree_diff(st_shared, py_ra, py_rb),
            warmup=args.warmup, iters=args.iters, batch=50,
        )
        prolly_results = {
            "golden_root_cid": GOLDEN_PROLLY_400_CID,
            "golden_root_verified": True,
            "block_count": len(p400_blocks),
            "delta_blocks_1key_mutation": diff_resp["result"]["deltaBlocks"],
            "delta_bytes_1key_mutation": diff_resp["result"]["deltaBytes"],
            "build_400_amu_native": nat_prolly400,
            "build_400_python_pr947": py_prolly400,
            "diff_400_amu_native": nat_diff400,
            "diff_400_python_pr947": py_diff400,
        }
        print(
            f"  Prolly 400 build: native={nat_prolly400['in_process_native']['p50_ms']:.3f}ms | "
            f"Py PR#947={py_prolly400['p50_ms']:.3f}ms | "
            f"diff: native={nat_diff400['in_process_native']['p50_ms']:.3f}ms | "
            f"Py PR#947={py_diff400['p50_ms']:.3f}ms"
        )

        # ── 3. Workload C: CARv2 0x0401 Multi-Hash Lookup & Snapshot/v2 Hydration ─
        print("[bench] Workload C: CARv2 0x0401 binary-search lookup & snapshot/v2 hydration...")
        # C1. PR #401 mixed SHA-256 + BLAKE3 golden CARv2 archive (870 B)
        b0 = b"awai-fs/sha256-block-0"
        b1 = b"awai-fs/blake3-block-0"
        b2 = b"awai-fs/sha256-block-1"
        b3 = b"awai-fs/blake3-block-1"
        c_b0 = ipld_codec.make_cid_v1(ipld_codec.CODEC_RAW, b0)[0]
        c_b1 = make_blake3_raw_cid(b1)
        c_b2 = ipld_codec.make_cid_v1(ipld_codec.CODEC_RAW, b2)[0]
        c_b3 = make_blake3_raw_cid(b3)
        root_b = ipld_codec.encode_dag_cbor({
            "schema": "awai.carv2-multihash.golden/v1",
            "sha256_links": [ipld_codec.CidLink(c_b0), ipld_codec.CidLink(c_b2)],
            "blake3_links": [ipld_codec.CidLink(c_b1), ipld_codec.CidLink(c_b3)],
        })
        c_root = ipld_codec.make_cid_v1(ipld_codec.CODEC_DAG_CBOR, root_b)[0]
        enc_mh_resp, _, _, _ = runner.call_file({
            "op": "encode_snapshot",
            "protocol": "yataverse.kotobase.bridge/v1",
            "requestId": 300,
            "roots": [c_root],
            "blocks": [[c_root, root_b], [c_b0, b0], [c_b1, b1], [c_b2, b2], [c_b3, b3]],
            "allowBlake3": True,
        })
        assert enc_mh_resp["ok"]
        golden_mh_car = enc_mh_resp["result"]["carv2Bytes"]
        assert len(golden_mh_car) == 870
        assert hashlib.sha256(golden_mh_car).hexdigest() == PR401_ARCHIVE_SHA256
        assert pure_python_blake3(golden_mh_car).hex() == PR401_ARCHIVE_BLAKE3

        # C2. 64-block (~130 KiB) mixed SHA-256 + BLAKE3 CARv2 archive for binary-search lookup & hydration
        blocks64 = []
        target_sha_cid = ""
        target_b3_cid = ""
        for i in range(64):
            blk = bytes(((i * 37 + j) % 251) for j in range(2048))
            if i % 2 == 0:
                c = ipld_codec.make_cid_v1(ipld_codec.CODEC_RAW, blk)[0]
                if i == 32:
                    target_sha_cid = c
            else:
                c = make_blake3_raw_cid(blk)
                if i == 33:
                    target_b3_cid = c
            blocks64.append([c, blk])
        enc_64_resp, _, _, _ = runner.call_file({
            "op": "encode_snapshot",
            "protocol": "yataverse.kotobase.bridge/v1",
            "requestId": 301,
            "roots": [blocks64[0][0]],
            "blocks": blocks64,
            "allowBlake3": True,
        })
        assert enc_64_resp["ok"]
        car64_bytes = enc_64_resp["result"]["carv2Bytes"]

        req_car64_sha = {
            "op": "point_lookup",
            "protocol": "yataverse.kotobase.bridge/v1",
            "requestId": 302,
            "carv2": car64_bytes,
            "rootCid": target_sha_cid,
            "allowBlake3": True,
        }
        req_car64_b3 = {
            "op": "point_lookup",
            "protocol": "yataverse.kotobase.bridge/v1",
            "requestId": 303,
            "carv2": car64_bytes,
            "rootCid": target_b3_cid,
            "allowBlake3": True,
        }
        nat_car64_sha = runner.bench_file(req_car64_sha, warmup=args.warmup, iters=args.iters, in_proc_batch=10, payload_bytes=len(car64_bytes))
        nat_car64_b3 = runner.bench_file(req_car64_b3, warmup=args.warmup, iters=args.iters, in_proc_batch=10, payload_bytes=len(car64_bytes))

        # C3. Full Snapshot/v2 encode + open + point_lookup + range_scan_i64 + traverse_2hop (20 entities)
        schema_cid = ipld_codec.CidLink("bafyreidurzpnqfjdxzxnzeipdebipkmkushheiu7t5mm24sba6xu6b7cwy")
        src_cid = ipld_codec.CidLink("bafyreicl6ujc6ncfktctxxroxognfn7d2fqavvrryoc2lv6m4i6hpbkfti")
        ents20 = [
            {
                "eid": i + 1,
                "entityClass": ":kotoba/CompatModule",
                "name": f"mod.{i:03d}",
                "domain": f"dom{i % 4}",
                "relPath": f"lang/compat/mod_{i:03d}.kotoba",
                "byteSize": (i - 10) * 1000000000000000 if i % 5 == 0 else (i + 1) * 512,
                "lineCount": 50 + i * 3,
                "symbolCount": 10 + i,
                "exportCount": 2 + (i % 5),
                "commentRatio": {"f64": bytes.fromhex("3fc2492492492492" if i % 2 == 0 else "8000000000000000")},
                "isPureForm": (i % 2 == 0),
                "hasExports": True,
                "sourceCid": src_cid,
                "txEpoch": 1,
            }
            for i in range(20)
        ]
        edges20 = [{"srcEid": i + 1, "relKind": ":kotoba/requires", "dstEid": ((i + 1) % 20) + 1} for i in range(20)]
        req_enc_snap = {
            "op": "encode_snapshot",
            "protocol": "yataverse.kotobase.bridge/v1",
            "requestId": 310,
            "options": {"oacSchemaCid": schema_cid, "entities": ents20, "edges": edges20},
        }
        snap_resp, _, _, _ = runner.call_file(req_enc_snap)
        assert snap_resp["ok"]
        snap_car = snap_resp["result"]["carv2Bytes"]
        req_open_snap = {
            "op": "open_snapshot",
            "protocol": "yataverse.kotobase.bridge/v1",
            "requestId": 311,
            "carv2Bytes": snap_car,
        }
        req_snap_pl = {
            "op": "point_lookup",
            "protocol": "yataverse.kotobase.bridge/v1",
            "requestId": 312,
            "eid": 1,
            "carv2Bytes": snap_car,
        }
        req_snap_rs = {
            "op": "range_scan_i64",
            "protocol": "yataverse.kotobase.bridge/v1",
            "requestId": 313,
            "attribute": ":kotoba/byte-size",
            "lo": -10000000000000000,
            "hi": 0,
            "carv2Bytes": snap_car,
        }
        nat_snap_enc = runner.bench_file(req_enc_snap, warmup=args.warmup, iters=args.iters, in_proc_batch=3, payload_bytes=len(snap_car))
        nat_snap_open = runner.bench_file(req_open_snap, warmup=args.warmup, iters=args.iters, in_proc_batch=10, payload_bytes=len(snap_car))
        nat_snap_pl = runner.bench_file(req_snap_pl, warmup=args.warmup, iters=args.iters, in_proc_batch=10, payload_bytes=len(snap_car))
        nat_snap_rs = runner.bench_file(req_snap_rs, warmup=args.warmup, iters=args.iters, in_proc_batch=10, payload_bytes=len(snap_car))

        # Python PR #947 CARv2 64-block SHA-256 pack & lookup comparison
        py_car64_sha_blocks = [(c, b) for c, b in blocks64 if c.startswith("bafkrei")]
        py_car64_bytes, _, _, _ = ipld_codec.pack_carv2([py_car64_sha_blocks[0][0]], py_car64_sha_blocks)
        py_car64_path = args.work / "bench-ipc/py_car64_sha256.car"
        py_car64_path.write_bytes(py_car64_bytes)
        py_car64_reader = ipld_codec.CarV2Reader(str(py_car64_path))
        try:
            py_car64_lookup = bench_python_fn(
                lambda: py_car64_reader.get_block(target_sha_cid, verify=True),
                warmup=args.warmup, iters=args.iters, batch=100, payload_bytes=len(py_car64_bytes),
            )
        finally:
            py_car64_reader.close()
        carv2_results = {
            "pr401_golden_870b_verified": True,
            "pr401_archive_bytes": len(golden_mh_car),
            "pr401_archive_sha256": PR401_ARCHIVE_SHA256,
            "pr401_archive_blake3": PR401_ARCHIVE_BLAKE3,
            "car64_multihash_archive_bytes": len(car64_bytes),
            "car64_lookup_sha256_amu_native": nat_car64_sha,
            "car64_lookup_blake3_amu_native": nat_car64_b3,
            "car32_lookup_sha256_python_pr947": py_car64_lookup,
            "snapshot_v2_20ent_archive_bytes": len(snap_car),
            "snapshot_v2_20ent_manifest_cid": snap_resp["result"]["manifestCid"],
            "snapshot_v2_encode_amu_native": nat_snap_enc,
            "snapshot_v2_open_amu_native": nat_snap_open,
            "snapshot_v2_point_lookup_amu_native": nat_snap_pl,
            "snapshot_v2_range_scan_amu_native": nat_snap_rs,
        }
        print(
            f"  CARv2 64-blk (135 KB) lookup: native SHA-256={nat_car64_sha['in_process_native']['p50_ms']:.3f}ms | "
            f"native BLAKE3={nat_car64_b3['in_process_native']['p50_ms']:.3f}ms | "
            f"open_snapshot(20ent)={nat_snap_open['in_process_native']['p50_ms']:.3f}ms"
        )

        # ── 4. Workload D: Framed Bridge Wire IPC Round-Trip Latency ────────
        print("[bench] Workload D: Framed yataverse.kotobase.bridge/v1 IPC round-trip latency...")
        req_desc = {"op": "describe", "protocol": "yataverse.kotobase.bridge/v1", "requestId": 400}
        ipc_results = {
            "describe_cli_hex_arg": runner.bench_hex_arg(req_desc, warmup=args.warmup, iters=args.iters),
            "describe_framed_file_ipc": runner.bench_file(req_desc, warmup=args.warmup, iters=args.iters, in_proc_batch=50),
            "prolly_400_framed_file_ipc_e2e_ms_p50": nat_prolly400["e2e_file_ipc"]["p50_ms"],
            "verify_64kib_blake3_framed_file_ipc_e2e_ms_p50": block_verify_results["64KiB"]["amu_native_blake3"]["e2e_file_ipc"]["p50_ms"],
        }
        print(
            f"  IPC describe: cli-hex-arg={ipc_results['describe_cli_hex_arg']['e2e_cli_hex_arg']['p50_ms']:.3f}ms | "
            f"framed-file-ipc={ipc_results['describe_framed_file_ipc']['e2e_file_ipc']['p50_ms']:.3f}ms | "
            f"in-process describe={ipc_results['describe_framed_file_ipc']['in_process_native']['p50_ms']:.4f}ms"
        )

        # Cite archived PR #947 summary metrics for cross-reference
        pr947_summary = {}
        pr947_results_path = PR947_DIR / "results.json"
        if pr947_results_path.is_file():
            pr947_raw = json.loads(pr947_results_path.read_text())
            pr947_summary = {
                "source_path": "docs/evidence/kotoba-984-ipld-layout-comparison-20261214/results.json",
                "measured_at_utc": pr947_raw.get("meta", {}).get("measured_at_utc"),
                "python_version": pr947_raw.get("meta", {}).get("python_version"),
            }

        report = {
            "schema": "kotoba.evidence.kotoba-984-amu-native-baseline/v1",
            "qualification_label": "record-only",
            "qualification_note": (
                "Record-only local macOS ARM64 observation of the standalone Amu selfhost-compiled "
                "Mach-O binary (amu-command profile) per AWAI-535. Not an Android/Awai OS VM benchmark "
                "or a production SLO."
            ),
            "tracking": ["KOTOBA-984", "AWAI-535", "AWAI-4435", "ADR-0050"],
            "host": host_metadata(),
            "build": build_info,
            "descriptor": desc,
            "pr947_hosted_reference": pr947_summary,
            "workloads": {
                "A_block_verify_sha256_vs_blake3": block_verify_results,
                "B_prolly_400_build_and_diff": prolly_results,
                "C_carv2_0x0401_lookup_and_hydration": carv2_results,
                "D_bridge_wire_ipc_latency": ipc_results,
            },
        }
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(json.dumps(report, indent=2) + "\n", encoding="utf-8")
        print(f"[done] wrote {args.out}")
        return 0
    finally:
        runner.close()


if __name__ == "__main__":
    sys.exit(main())
