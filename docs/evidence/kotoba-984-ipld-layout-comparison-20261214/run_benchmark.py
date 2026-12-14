#!/usr/bin/env python3
"""Reproducible KOTOBA-984 IPLD Layout, Index, Page-Size & CARv2 Packing Benchmark Suite.

Record-only empirical comparison (per AWAI-535 owner decision). Zero external dependencies.
Runs on:
  1. Real repository corpus (`real-repo-kotoba-lang`, extracted directly from git HEAD)
  2. Explicitly labeled `synthetic-scaled-16384` corpus (kept strictly separate)

Measures:
  - Workload & degree distribution profiles
  - Page size sensitivity sweep (32 / 128 / 512 nodes/entries) across:
      Row DAG, Column DAG, Paged CSR (+ Handle-hydrated view), Merkle B+ Tree, Prolly Tree
  - Root-splitting comparison: single-root vs sharded-root (type-partitioned)
  - Selective indexing (EAVT + declared AVET + ref VAET) vs Full-4-Index write amplification
  - Delta-sync blocks/bytes on 1-record and 64-record batch updates
  - Physical packing on disk: :block-per-object vs Write-locality CARv2 Pack (0x0401)

Emits `results.json`, `results.edn`, and runs `verify_equivalence.py` -> `equivalence-proof.json`.
"""
from __future__ import annotations

import json
import math
import os
import platform
import random
import shutil
import statistics
import subprocess
import sys
import tempfile
import time
from pathlib import Path
from typing import Any, Callable, Sequence

if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from corpus_extractor import Corpus, extract_real_repo_corpus, generate_synthetic_scaled_corpus
from ipld_codec import CarV2Reader, decode_dag_cbor
from layouts import (
    BlockPerObjectDiskStore,
    BlockStore,
    ColumnDagLayout,
    KotobaseOrderedIndexLayout,
    PagedCsrLayout,
    RowDagLayout,
    apply_entity_updates,
    write_carv2_locality_pack,
)
from verify_equivalence import verify_all


def _pct(vals: Sequence[float], p: float) -> float:
    if not vals:
        return 0.0
    s = sorted(vals)
    idx = (len(s) - 1) * (p / 100.0)
    lo = int(math.floor(idx))
    hi = int(math.ceil(idx))
    if lo == hi:
        return round(s[lo], 4)
    frac = idx - lo
    return round(s[lo] * (1.0 - frac) + s[hi] * frac, 4)


def _time_op_ms(fn: Callable[[], Any], *, warmup: int, iters: int) -> dict[str, Any]:
    for _ in range(warmup):
        fn()
    samples_ms: list[float] = []
    for _ in range(iters):
        t0 = time.perf_counter_ns()
        fn()
        t1 = time.perf_counter_ns()
        samples_ms.append((t1 - t0) / 1_000_000.0)
    return {
        "p50_ms": _pct(samples_ms, 50),
        "p95_ms": _pct(samples_ms, 95),
        "min_ms": round(min(samples_ms), 4),
        "max_ms": round(max(samples_ms), 4),
        "iters": iters,
        "warmup": warmup,
    }


def _host_environment(repo_root: Path) -> dict[str, Any]:
    def _cmd(args: list[str]) -> str:
        try:
            return subprocess.check_output(args, cwd=repo_root, text=True, stderr=subprocess.DEVNULL).strip()
        except Exception:
            return "unknown"

    return {
        "measured_at_utc": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
        "git_head": _cmd(["git", "rev-parse", "HEAD"]),
        "git_branch": _cmd(["git", "rev-parse", "--abbrev-ref", "HEAD"]),
        "os": platform.system(),
        "os_release": platform.release(),
        "macos_version": _cmd(["sw_vers", "-productVersion"]),
        "macos_build": _cmd(["sw_vers", "-buildVersion"]),
        "hw_model": _cmd(["sysctl", "-n", "hw.model"]),
        "cpu_brand": _cmd(["sysctl", "-n", "machdep.cpu.brand_string"]),
        "logical_cpus": os.cpu_count(),
        "physical_memory_bytes": int(_cmd(["sysctl", "-n", "hw.memsize"]) or 0),
        "python_version": platform.python_version(),
        "storage_volume": str(repo_root.parts[2]) if len(repo_root.parts) > 2 and repo_root.parts[1] == "Volumes" else "local",
        "measurement_mode": "hosted-local-python3-single-thread-record-only",
        "caveats": [
            "Record-only hosted Python 3.15 stdlib benchmark; not Amu native/selfhost qualification or production SLO.",
            "On-disk CARv2 vs :block-per-object benchmarks run on Extreme SSD APFS without privileged `purge`; cold-handle runs re-open file descriptors per sample against distinct paths while OS buffer cache may still assist.",
        ],
    }


def benchmark_layout_matrix(
    corpus: Corpus,
    *,
    page_sizes: Sequence[int] = (32, 128, 512),
    root_modes: Sequence[str] = ("single-root", "sharded-root"),
    warmup: int = 2,
    iters: int = 11,
) -> list[dict[str, Any]]:
    """Run full layout + page-size + root-mode sensitivity sweep on a corpus."""
    rng = random.Random(98401)
    entities = corpus.entities
    edges = corpus.edges

    # Fixed deterministic query probes shared across every layout
    lookup_eids = sorted(rng.sample([e.eid for e in entities], min(32, len(entities))))
    with_out = sorted({ed.src_eid for ed in edges if ed.rel_kind == ":kotoba/requires"})
    trav_eids = sorted(rng.sample(with_out, min(16, len(with_out))))
    sorted_sizes = sorted(e.byte_size for e in entities)
    # ~10% selectivity range scan
    lo_idx = int(len(sorted_sizes) * 0.45)
    hi_idx = int(len(sorted_sizes) * 0.55)
    range_lo, range_hi = sorted_sizes[lo_idx], sorted_sizes[hi_idx]
    if range_lo >= range_hi:
        range_hi = range_lo + 512

    # 1-record and 64-record update sets (spread across multiple pages)
    one_eid = [entities[len(entities) // 2].eid]
    batch_eids = sorted(rng.sample([e.eid for e in entities], min(64, len(entities))))
    ents_1 = apply_entity_updates(entities, one_eid, delta_bytes=64, new_tx=2)
    ents_64 = apply_entity_updates(entities, batch_eids, delta_bytes=128, new_tx=3)

    rows: list[dict[str, Any]] = []

    layout_specs = [
        ("row-dag", "none"),
        ("column-dag", "none"),
        ("paged-csr", "none"),
        ("merkle-bplus", "selective"),
        ("prolly-tree", "selective"),
    ]

    for page_size in page_sizes:
        for root_mode in root_modes:
            print(f"    -> {corpus.name} page_size={page_size} root_mode={root_mode}", flush=True)
            for layout_name, idx_policy in layout_specs:
                store = BlockStore()
                t_build0 = time.perf_counter_ns()
                if layout_name == "row-dag":
                    lay: Any = RowDagLayout.build(store, entities, edges, page_size=page_size, root_mode=root_mode)
                elif layout_name == "column-dag":
                    lay = ColumnDagLayout.build(store, entities, edges, page_size=page_size, root_mode=root_mode)
                elif layout_name == "paged-csr":
                    lay = PagedCsrLayout.build(store, entities, edges, page_size=page_size, root_mode=root_mode)
                elif layout_name == "merkle-bplus":
                    lay = KotobaseOrderedIndexLayout.build(
                        store, entities, edges, tree_kind="merkle-bplus", index_policy=idx_policy, page_size=page_size, root_mode=root_mode
                    )
                elif layout_name == "prolly-tree":
                    lay = KotobaseOrderedIndexLayout.build(
                        store, entities, edges, tree_kind="prolly", index_policy=idx_policy, page_size=page_size, root_mode=root_mode
                    )
                else:
                    raise ValueError(layout_name)
                build_ms = round((time.perf_counter_ns() - t_build0) / 1_000_000.0, 3)

                base_blocks, base_bytes = store.total_stats()
                base_cids = store.snapshot_cids()

                # 1. Point lookup (batch of 32 lookups, report per-lookup avg blocks/bytes + batch timing)
                store.reset_read_counters()
                for eid in lookup_eids:
                    assert lay.point_lookup(eid, verify=True) is not None
                pl_blocks_per_op = round(store.blocks_read / len(lookup_eids), 2)
                pl_bytes_per_op = round(store.bytes_read / len(lookup_eids), 1)
                pl_time = _time_op_ms(
                    lambda: [lay.point_lookup(e, verify=True) for e in lookup_eids],
                    warmup=warmup,
                    iters=iters,
                )

                # 2. 2-hop dependency traversal (16 roots)
                store.reset_read_counters()
                for eid in trav_eids:
                    lay.traverse_2hop(eid, ":kotoba/requires", verify=True)
                tr_blocks_per_op = round(store.blocks_read / len(trav_eids), 2)
                tr_bytes_per_op = round(store.bytes_read / len(trav_eids), 1)
                tr_time = _time_op_ms(
                    lambda: [lay.traverse_2hop(e, ":kotoba/requires", verify=True) for e in trav_eids],
                    warmup=warmup,
                    iters=iters,
                )

                # Optional Handle-hydrated execution view timing for Paged CSR (Amu hot path)
                tr_handle_time = None
                if layout_name == "paged-csr":
                    lay.hydrate_handles(verify=True)
                    tr_handle_time = _time_op_ms(
                        lambda: [lay.traverse_2hop(e, ":kotoba/requires", verify=False, use_handles=True) for e in trav_eids],
                        warmup=warmup,
                        iters=iters,
                    )

                # 3. Column projection (6 fields over entire corpus)
                store.reset_read_counters()
                proj = lay.project_columns(verify=True)
                assert len(proj) == len(entities)
                proj_blocks = store.blocks_read
                proj_bytes = store.bytes_read
                proj_time = _time_op_ms(lambda: lay.project_columns(verify=True), warmup=1, iters=max(5, iters // 2))

                # 4. Ordered range scan [range_lo, range_hi) (~10% selectivity)
                store.reset_read_counters()
                rscan = lay.range_scan_byte_size(range_lo, range_hi, verify=True)
                rs_blocks = store.blocks_read
                rs_bytes = store.bytes_read
                rs_time = _time_op_ms(lambda: lay.range_scan_byte_size(range_lo, range_hi, verify=True), warmup=1, iters=max(5, iters // 2))

                # 5. 1-record update: new CID count, new CID bytes, delta-sync blocks/bytes
                t_u1 = time.perf_counter_ns()
                if isinstance(lay, KotobaseOrderedIndexLayout):
                    lay_1 = lay.update_entities(entities, ents_1, edges, set(one_eid))
                    delta1_blocks, delta1_bytes = lay.delta_sync_to(lay_1)
                else:
                    lay_1 = lay.update_entities(ents_1, edges, set(one_eid))
                    delta1_blocks, delta1_bytes, _ = store.delta_since(base_cids)
                u1_ms = round((time.perf_counter_ns() - t_u1) / 1_000_000.0, 3)
                new1_blocks, new1_bytes, _ = store.delta_since(base_cids)

                # 6. 64-record batch update (applied cleanly from base_cids using fresh store clone of base)
                store_b = BlockStore()
                store_b.blocks = dict(store.blocks)  # Note: only keep base_cids!
                store_b.blocks = {c: store.blocks[c] for c in base_cids}
                if isinstance(lay, KotobaseOrderedIndexLayout):
                    lay_base_b = KotobaseOrderedIndexLayout(
                        store_b, lay.root_cid, lay.tree_kind, lay.index_policy, page_size, root_mode, lay.profile
                    )
                    t_u64 = time.perf_counter_ns()
                    lay_64 = lay_base_b.update_entities(entities, ents_64, edges, set(batch_eids))
                    u64_ms = round((time.perf_counter_ns() - t_u64) / 1_000_000.0, 3)
                    delta64_blocks, delta64_bytes = lay_base_b.delta_sync_to(lay_64)
                else:
                    lay_base_b = type(lay)(store_b, lay.root_cid, page_size, root_mode)
                    t_u64 = time.perf_counter_ns()
                    lay_64 = lay_base_b.update_entities(ents_64, edges, set(batch_eids))
                    u64_ms = round((time.perf_counter_ns() - t_u64) / 1_000_000.0, 3)
                    delta64_blocks, delta64_bytes, _ = store_b.delta_since(base_cids)
                new64_blocks, new64_bytes, _ = store_b.delta_since(base_cids)

                rows.append(
                    {
                        "corpus": corpus.name,
                        "provenance": corpus.provenance,
                        "layout": layout_name,
                        "index_policy": idx_policy,
                        "page_size": page_size,
                        "root_mode": root_mode,
                        "root_cid": lay.root_cid,
                        "build_ms": build_ms,
                        "base_blocks": base_blocks,
                        "base_bytes": base_bytes,
                        "point_lookup_32": {
                            **pl_time,
                            "blocks_per_lookup": pl_blocks_per_op,
                            "bytes_per_lookup": pl_bytes_per_op,
                        },
                        "traverse_2hop_16": {
                            **tr_time,
                            "blocks_per_traversal": tr_blocks_per_op,
                            "bytes_per_traversal": tr_bytes_per_op,
                            "handle_hydrated": tr_handle_time,
                        },
                        "projection_full": {
                            **proj_time,
                            "blocks_read": proj_blocks,
                            "bytes_read": proj_bytes,
                        },
                        "range_scan_10pct": {
                            **rs_time,
                            "matched_rows": len(rscan),
                            "blocks_read": rs_blocks,
                            "bytes_read": rs_bytes,
                        },
                        "update_1_record": {
                            "elapsed_ms": u1_ms,
                            "new_cid_blocks": new1_blocks,
                            "new_cid_bytes": new1_bytes,
                            "delta_sync_blocks": delta1_blocks,
                            "delta_sync_bytes": delta1_bytes,
                        },
                        "update_64_records": {
                            "elapsed_ms": u64_ms,
                            "new_cid_blocks": new64_blocks,
                            "new_cid_bytes": new64_bytes,
                            "delta_sync_blocks": delta64_blocks,
                            "delta_sync_bytes": delta64_bytes,
                        },
                    }
                )
    return rows


def benchmark_selective_vs_full4(corpus: Corpus, *, page_size: int = 128) -> list[dict[str, Any]]:
    """Direct Full-4-Index vs Selective-Index write-amplification & delta-sync comparison."""
    rng = random.Random(98402)
    entities = corpus.entities
    edges = corpus.edges
    one_eid = [entities[len(entities) // 2].eid]
    batch_eids = sorted(rng.sample([e.eid for e in entities], min(64, len(entities))))
    ents_1 = apply_entity_updates(entities, one_eid, delta_bytes=64, new_tx=2)
    ents_64 = apply_entity_updates(entities, batch_eids, delta_bytes=128, new_tx=3)

    out: list[dict[str, Any]] = []
    for tree_kind in ("merkle-bplus", "prolly"):
        for policy in ("full-4", "selective"):
            st = BlockStore()
            t0 = time.perf_counter_ns()
            base = KotobaseOrderedIndexLayout.build(
                st, entities, edges, tree_kind=tree_kind, index_policy=policy, page_size=page_size, root_mode="single-root"
            )
            build_ms = round((time.perf_counter_ns() - t0) / 1_000_000.0, 3)
            base_blocks, base_bytes = st.total_stats()
            base_cids = st.snapshot_cids()

            # 1-record update
            u1 = base.update_entities(entities, ents_1, edges, set(one_eid))
            new1_b, new1_by, _ = st.delta_since(base_cids)
            d1_b, d1_by = base.delta_sync_to(u1)

            # 64-record batch update on clean copy of base store
            st64 = BlockStore()
            st64.blocks = {c: st.blocks[c] for c in base_cids}
            base64 = KotobaseOrderedIndexLayout(st64, base.root_cid, tree_kind, policy, page_size, "single-root", base.profile)
            u64 = base64.update_entities(entities, ents_64, edges, set(batch_eids))
            new64_b, new64_by, _ = st64.delta_since(base_cids)
            d64_b, d64_by = base64.delta_sync_to(u64)

            out.append(
                {
                    "corpus": corpus.name,
                    "provenance": corpus.provenance,
                    "tree_kind": tree_kind,
                    "index_policy": policy,
                    "page_size": page_size,
                    "build_ms": build_ms,
                    "base_blocks": base_blocks,
                    "base_bytes": base_bytes,
                    "update_1_new_blocks": new1_b,
                    "update_1_new_bytes": new1_by,
                    "update_1_delta_blocks": d1_b,
                    "update_1_delta_bytes": d1_by,
                    "update_64_new_blocks": new64_b,
                    "update_64_new_bytes": new64_by,
                    "update_64_delta_blocks": d64_b,
                    "update_64_delta_bytes": d64_by,
                }
            )
    return out


def benchmark_physical_packing(corpus: Corpus, work_root: Path, *, page_size: int = 128) -> dict[str, Any]:
    """Benchmark :block-per-object vs Write-locality CARv2 Pack (0x0401) on Extreme SSD."""
    st = BlockStore()
    prolly = KotobaseOrderedIndexLayout.build(
        st, corpus.entities, corpus.edges, tree_kind="prolly", index_policy="selective", page_size=page_size, root_mode="single-root"
    )
    # Collect blocks in deterministic BFS write-locality order starting from root_cid
    ordered_cids: list[str] = []
    seen: set[str] = set()
    queue = [prolly.root_cid]
    while queue:
        cid = queue.pop(0)
        if cid in seen or cid not in st.blocks:
            continue
        seen.add(cid)
        ordered_cids.append(cid)
        node = decode_dag_cbor(st.blocks[cid])
        if isinstance(node, dict):
            if "indexes" in node:
                for k in sorted(node["indexes"]):
                    queue.append(node["indexes"][k].cid)
            elif node.get("kind") == "internal":
                for _, link in node["children"]:
                    queue.append(link.cid)
    # Append any remaining blocks deterministically
    for cid in sorted(st.blocks):
        if cid not in seen:
            ordered_cids.append(cid)

    ordered_blocks = [(c, st.blocks[c]) for c in ordered_cids]
    total_payload_bytes = sum(len(b) for _, b in ordered_blocks)

    # Also simulate a 64-block sequential novelty/chain slice packed contiguously at the front
    chain_len = min(64, len(ordered_blocks))
    chain_cids = [c for c, _ in ordered_blocks[:chain_len]]
    rng = random.Random(98403)
    random_cids = rng.sample(ordered_cids, min(100, len(ordered_cids)))

    tmp_dir = Path(tempfile.mkdtemp(prefix="kotoba-984-pack-", dir=str(work_root)))
    try:
        bpo_dir = tmp_dir / "block-per-object"
        car_path = tmp_dir / "locality-pack.car"

        t_w0 = time.perf_counter_ns()
        bpo = BlockPerObjectDiskStore(bpo_dir)
        bpo.write_all(ordered_blocks)
        bpo_write_ms = round((time.perf_counter_ns() - t_w0) / 1_000_000.0, 3)

        t_cw0 = time.perf_counter_ns()
        car_file_bytes, spans = write_carv2_locality_pack(car_path, [prolly.root_cid], ordered_blocks)
        car_write_ms = round((time.perf_counter_ns() - t_cw0) / 1_000_000.0, 3)

        first_off = spans[chain_cids[0]][0]
        last_off, last_len = spans[chain_cids[-1]]
        chain_span_bytes = (last_off + last_len) - first_off

        # 1. Sequential 64-block novelty/chain hydration (warm & cold-handle)
        def _bpo_chain() -> None:
            for c in chain_cids:
                bpo.get_block(c, verify=True)

        def _car_chain_single_range_cold_handle() -> None:
            with CarV2Reader(str(car_path)) as reader:
                got = reader.read_contiguous_range(first_off, chain_span_bytes, verify=True)
                assert len(got) == chain_len

        with CarV2Reader(str(car_path)) as warm_reader:
            def _car_chain_single_range_warm() -> None:
                got = warm_reader.read_contiguous_range(first_off, chain_span_bytes, verify=True)
                assert len(got) == chain_len

            def _car_random_100_warm() -> None:
                for c in random_cids:
                    warm_reader.get_block(c, verify=True)

            bpo_chain_t = _time_op_ms(_bpo_chain, warmup=2, iters=11)
            car_chain_warm_t = _time_op_ms(_car_chain_single_range_warm, warmup=2, iters=11)
            car_chain_cold_t = _time_op_ms(_car_chain_single_range_cold_handle, warmup=1, iters=7)

            # 2. Random 100-block indexed lookups (warm)
            def _bpo_random_100() -> None:
                for c in random_cids:
                    bpo.get_block(c, verify=True)

            bpo_rand_t = _time_op_ms(_bpo_random_100, warmup=2, iters=11)
            car_rand_t = _time_op_ms(_car_random_100_warm, warmup=2, iters=11)

            # 3. Full snapshot hydration (all blocks verified)
            full_first = spans[ordered_cids[0]][0]
            full_last_off, full_last_len = spans[ordered_cids[-1]]
            full_span_bytes = (full_last_off + full_last_len) - full_first

            def _bpo_full() -> None:
                for c in ordered_cids:
                    bpo.get_block(c, verify=True)

            def _car_full() -> None:
                got = warm_reader.read_contiguous_range(full_first, full_span_bytes, verify=True)
                assert len(got) == len(ordered_cids)

            bpo_full_t = _time_op_ms(_bpo_full, warmup=1, iters=7)
            car_full_t = _time_op_ms(_car_full, warmup=1, iters=7)

        return {
            "corpus": corpus.name,
            "provenance": corpus.provenance,
            "block_count": len(ordered_blocks),
            "raw_payload_bytes": total_payload_bytes,
            "carv2_archive_bytes": car_file_bytes,
            "carv2_overhead_bytes": car_file_bytes - total_payload_bytes,
            "carv2_overhead_pct": round(((car_file_bytes - total_payload_bytes) / total_payload_bytes) * 100.0, 2),
            "write_ms": {"block_per_object": bpo_write_ms, "carv2_locality_pack": car_write_ms},
            "chain_hydration_64_blocks": {
                "blocks": chain_len,
                "span_bytes": chain_span_bytes,
                "block_per_object": {**bpo_chain_t, "read_syscalls": chain_len},
                "carv2_single_range_warm": {**car_chain_warm_t, "read_syscalls": 1},
                "carv2_single_range_cold_handle": {**car_chain_cold_t, "read_syscalls": 3},
                "speedup_warm_p50": round(bpo_chain_t["p50_ms"] / car_chain_warm_t["p50_ms"], 2) if car_chain_warm_t["p50_ms"] > 0 else 0.0,
            },
            "random_100_indexed_lookups": {
                "blocks": len(random_cids),
                "block_per_object": {**bpo_rand_t, "read_syscalls": len(random_cids)},
                "carv2_0x0401_pread_warm": {**car_rand_t, "read_syscalls": len(random_cids)},
                "speedup_warm_p50": round(bpo_rand_t["p50_ms"] / car_rand_t["p50_ms"], 2) if car_rand_t["p50_ms"] > 0 else 0.0,
            },
            "full_snapshot_hydration": {
                "blocks": len(ordered_cids),
                "span_bytes": full_span_bytes,
                "block_per_object": {**bpo_full_t, "read_syscalls": len(ordered_cids)},
                "carv2_single_range_warm": {**car_full_t, "read_syscalls": 1},
                "speedup_warm_p50": round(bpo_full_t["p50_ms"] / car_full_t["p50_ms"], 2) if car_full_t["p50_ms"] > 0 else 0.0,
            },
        }
    finally:
        shutil.rmtree(tmp_dir, ignore_errors=True)


def _to_edn(obj: Any, indent: int = 0) -> str:
    sp = " " * indent
    if obj is None:
        return "nil"
    if isinstance(obj, bool):
        return "true" if obj else "false"
    if isinstance(obj, (int, float)):
        return str(obj)
    if isinstance(obj, str):
        if obj.startswith(":") and " " not in obj and "/" in obj:
            return obj
        return json.dumps(obj, ensure_ascii=False)
    if isinstance(obj, (list, tuple)):
        if not obj:
            return "[]"
        if all(not isinstance(x, (dict, list, tuple)) for x in obj) and len(obj) <= 8:
            return "[" + " ".join(_to_edn(x, 0) for x in obj) + "]"
        inner = ("\n" + sp + " ").join(_to_edn(x, indent + 1) for x in obj)
        return "[" + inner + "]"
    if isinstance(obj, dict):
        if not obj:
            return "{}"
        parts = []
        for k, v in obj.items():
            ek = ":" + str(k).replace("_", "-")
            parts.append(f"{ek} {_to_edn(v, indent + 2)}")
        return "{" + ("\n" + sp + " ").join(parts) + "}"
    return json.dumps(str(obj))


def main() -> int:
    repo_root = Path(__file__).resolve().parents[3]
    out_dir = Path(__file__).resolve().parent
    # Temporary CARv2/block-per-object scratch dir on Extreme SSD (cleaned up immediately after run)
    work_root = repo_root.parent

    print("[1/5] Running automated equivalence, determinism & negative-control proofs...", flush=True)
    eq_report = verify_all(repo_root)
    (out_dir / "equivalence-proof.json").write_text(json.dumps(eq_report, indent=2) + "\n", encoding="utf-8")
    assert eq_report["all_passed"]

    print("[2/5] Extracting real-repo corpus & generating synthetic-scaled-16384 corpus...", flush=True)
    real_corpus = extract_real_repo_corpus(repo_root)
    synth_corpus = generate_synthetic_scaled_corpus(real_corpus, target_nodes=16384, seed=98420261214)

    print("[3/5] Running full layout / page-size (32/128/512) / root-split sweeps on real-repo corpus...", flush=True)
    real_matrix = benchmark_layout_matrix(real_corpus, page_sizes=(32, 128, 512), root_modes=("single-root", "sharded-root"), warmup=2, iters=11)
    real_sel = benchmark_selective_vs_full4(real_corpus, page_size=128)
    real_pack = benchmark_physical_packing(real_corpus, work_root, page_size=128)

    print("[4/5] Running 16k+ scale sweeps (explicitly labeled synthetic-scaled)...", flush=True)
    # On 16,384 nodes (~230k datoms), sweep 32/128/512 on single-root + 128 on sharded-root
    synth_matrix_single = benchmark_layout_matrix(synth_corpus, page_sizes=(32, 128, 512), root_modes=("single-root",), warmup=1, iters=5)
    synth_matrix_sharded = benchmark_layout_matrix(synth_corpus, page_sizes=(128,), root_modes=("sharded-root",), warmup=1, iters=5)
    synth_sel = benchmark_selective_vs_full4(synth_corpus, page_size=128)
    synth_pack = benchmark_physical_packing(synth_corpus, work_root, page_size=128)

    print("[5/5] Writing machine-readable results.json and results.edn...", flush=True)
    results = {
        "schema": "kotoba.bench.ipld-layout-comparison/v1",
        "issue": "KOTOBA-984",
        "related_issues": ["KOTOBA-985", "AWAI-535", "JUN-1421", "JUN-1661"],
        "environment": _host_environment(repo_root),
        "equivalence_proof_summary": {
            "all_passed": eq_report["all_passed"],
            "check_count": len(eq_report["checks"]),
            "report_file": "equivalence-proof.json",
        },
        "corpora": {
            "real_repo": {
                "name": real_corpus.name,
                "provenance": real_corpus.provenance,
                "profile": real_corpus.profile,
            },
            "synthetic_scaled_16k": {
                "name": synth_corpus.name,
                "provenance": synth_corpus.provenance,
                "seed": 98420261214,
                "profile": synth_corpus.profile,
            },
        },
        "real_repo_benchmarks": {
            "layout_page_root_sweep": real_matrix,
            "selective_vs_full4_index": real_sel,
            "physical_packing_disk": real_pack,
        },
        "synthetic_scaled_16k_benchmarks": {
            "layout_page_root_sweep": synth_matrix_single + synth_matrix_sharded,
            "selective_vs_full4_index": synth_sel,
            "physical_packing_disk": synth_pack,
        },
    }

    (out_dir / "results.json").write_text(json.dumps(results, indent=2) + "\n", encoding="utf-8")

    # Emit compact EDN summary for Kotoba / Babashka tooling
    edn_summary = {
        "schema": results["schema"],
        "issue": results["issue"],
        "git_head": results["environment"]["git_head"],
        "measured_at_utc": results["environment"]["measured_at_utc"],
        "hw_model": results["environment"]["hw_model"],
        "cpu_brand": results["environment"]["cpu_brand"],
        "python_version": results["environment"]["python_version"],
        "equivalence_all_passed": eq_report["all_passed"],
        "real_corpus_profile": {
            "name": real_corpus.name,
            "provenance": real_corpus.provenance,
            "nodes": real_corpus.profile["node_count"],
            "edges": real_corpus.profile["edge_count"],
            "datoms": real_corpus.profile["datom_count"],
            "in_degree": real_corpus.profile["in_degree"],
            "out_degree": real_corpus.profile["out_degree"],
            "singleton_counterpart_edge_ratio": real_corpus.profile["singleton_counterpart_edge_ratio"],
        },
        "synthetic_scaled_profile": {
            "name": synth_corpus.name,
            "provenance": synth_corpus.provenance,
            "nodes": synth_corpus.profile["node_count"],
            "edges": synth_corpus.profile["edge_count"],
            "datoms": synth_corpus.profile["datom_count"],
            "in_degree": synth_corpus.profile["in_degree"],
            "out_degree": synth_corpus.profile["out_degree"],
            "singleton_counterpart_edge_ratio": synth_corpus.profile["singleton_counterpart_edge_ratio"],
        },
        "real_selective_vs_full4": real_sel,
        "real_physical_packing": real_pack,
        "synthetic_selective_vs_full4": synth_sel,
        "synthetic_physical_packing": synth_pack,
    }
    (out_dir / "results.edn").write_text(
        ";; Machine-readable KOTOBA-984 real-data IPLD layout benchmark summary (record-only).\n"
        + _to_edn(edn_summary)
        + "\n",
        encoding="utf-8",
    )
    print("DONE! Wrote equivalence-proof.json, results.json, results.edn.", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
