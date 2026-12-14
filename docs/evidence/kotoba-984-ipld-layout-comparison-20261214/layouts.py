#!/usr/bin/env python3
"""Same-logical-schema IPLD physical layouts for KOTOBA-984 comparison.

Represents the EXACT same kotoba/oac/v1 logical dataset (Entity ID separated from
Content CID) across:
  1. Row DAG (DAG-CBOR entity row pages)
  2. Column DAG (Arrow/Parquet-aligned typed raw column chunks + zone maps + FBL range views)
  3. Paged CSR (compact binary adjacency pages + Handle-hydrated execution view)
  4. Ordered Index Substrates: Merkle B+ Tree vs Prolly Tree (Full-4-Index vs Selective-Index,
     half-open [lo, hi) range semantics, :opaque-unordered fail-closed guardrail)
  5. Physical Packing: :block-per-object vs Write-locality CARv2 Pack (MultihashIndexSorted 0x0401)

All layouts support configurable page/chunk budgets (32 / 128 / 512) and
root-splitting strategies (single-root vs type-partitioned sharded-root).
"""
from __future__ import annotations

import array
import bisect
import hashlib
import math
import os
import struct
import sys
from collections import defaultdict
from dataclasses import dataclass, replace
from pathlib import Path
from typing import Any, Callable, Iterable, Sequence

if str(Path(__file__).resolve().parent) not in sys.path:
    sys.path.insert(0, str(Path(__file__).resolve().parent))

from corpus_extractor import Datom, EdgeRecord, EntityRecord, entities_and_edges_to_datoms
from ipld_codec import (
    CarV2Reader,
    CidLink,
    ExactF64,
    IpldError,
    cid_to_bytes,
    decode_dag_cbor,
    encode_dag_cbor,
    encode_dag_cbor_block,
    encode_raw_block,
    pack_carv2,
    parse_cid_bytes,
    verify_block,
)

REL_KIND_TO_CODE = {
    ":kotoba/requires": 1,
    ":kotoba/declares-ref": 2,
    ":kotoba/references-authority": 3,
}
CODE_TO_REL_KIND = {v: k for k, v in REL_KIND_TO_CODE.items()}

SELECTIVE_AVET_ATTRS = frozenset({":kotoba/byte-size", ":kotoba/domain", ":kotoba/name"})
REF_ATTRS = frozenset({":kotoba/requires", ":kotoba/declares-ref", ":kotoba/references-authority"})


# ── Content-Addressed Block Store with Exact Instrumentation ────────────────


class BlockStore:
    """In-memory CAS block store tracking exact block/byte write, read, and verify metrics."""

    def __init__(self) -> None:
        self.blocks: dict[str, bytes] = {}
        self.blocks_written: int = 0
        self.bytes_written: int = 0
        self.blocks_read: int = 0
        self.bytes_read: int = 0
        self.cid_verifications: int = 0

    def put_cbor(self, value: Any) -> str:
        cid, raw = encode_dag_cbor_block(value)
        if cid not in self.blocks:
            self.blocks[cid] = raw
            self.blocks_written += 1
            self.bytes_written += len(raw)
        return cid

    def put_raw(self, raw: bytes) -> str:
        cid, data = encode_raw_block(raw)
        if cid not in self.blocks:
            self.blocks[cid] = data
            self.blocks_written += 1
            self.bytes_written += len(data)
        return cid

    def get_bytes(self, cid: str, *, verify: bool = True) -> bytes:
        data = self.blocks.get(cid)
        if data is None:
            raise IpldError(":block/missing", f"missing block {cid}")
        self.blocks_read += 1
        self.bytes_read += len(data)
        if verify:
            verify_block(cid, data)
            self.cid_verifications += 1
        return data

    def get_cbor(self, cid: str, *, verify: bool = True) -> Any:
        return decode_dag_cbor(self.get_bytes(cid, verify=verify))

    def reset_read_counters(self) -> None:
        self.blocks_read = 0
        self.bytes_read = 0
        self.cid_verifications = 0

    def snapshot_cids(self) -> set[str]:
        return set(self.blocks.keys())

    def delta_since(self, before_cids: set[str]) -> tuple[int, int, list[str]]:
        new_cids = sorted(cid for cid in self.blocks if cid not in before_cids)
        new_bytes = sum(len(self.blocks[c]) for c in new_cids)
        return len(new_cids), new_bytes, new_cids

    def total_stats(self) -> tuple[int, int]:
        return len(self.blocks), sum(len(v) for v in self.blocks.values())


# ── Order-Preserving Reversible Key Encoding (:lexicographic-utf8) ──────────


def escape_lex_str(s: str) -> str:
    return s.replace("\x01", "\x01\x02").replace("\x00", "\x01\x01") + "\x00"


def unescape_lex_str(s: str, pos: int = 0) -> tuple[str, int]:
    out: list[str] = []
    n = len(s)
    while pos < n:
        ch = s[pos]
        pos += 1
        if ch == "\x00":
            return "".join(out), pos
        if ch == "\x01":
            nxt = s[pos]
            pos += 1
            out.append("\x00" if nxt == "\x01" else "\x01")
        else:
            out.append(ch)
    raise IpldError(":key/unterminated-string", "unterminated escaped string key")


def encode_i64_key(v: int) -> str:
    if v < -(1 << 63) or v > (1 << 63) - 1:
        raise IpldError(":key/i64-overflow", f"i64 out of range: {v}")
    u = (v ^ (1 << 63)) & 0xFFFFFFFFFFFFFFFF
    return f"I{u:016x}"


def decode_i64_key(s: str) -> int:
    u = int(s[1:17], 16)
    val = u ^ (1 << 63)
    if val >= (1 << 63):
        val -= 1 << 64
    return val


def encode_f64_key(v: ExactF64) -> str:
    (u,) = struct.unpack(">Q", v.raw8)
    sortable = (~u & 0xFFFFFFFFFFFFFFFF) if (u & 0x8000000000000000) else (u ^ 0x8000000000000000)
    return f"F{sortable:016x}"


def decode_f64_key(s: str) -> ExactF64:
    sortable = int(s[1:17], 16)
    u = (sortable ^ 0x8000000000000000) if (sortable & 0x8000000000000000) else (~sortable & 0xFFFFFFFFFFFFFFFF)
    return ExactF64(struct.pack(">Q", u))


def encode_typed_val_key(v_type: str, v: Any) -> str:
    if v_type == "I64":
        return encode_i64_key(v)
    if v_type == "F64":
        return encode_f64_key(v)
    if v_type == "Bool":
        return "B1" if v else "B0"
    if v_type == "String":
        return "S" + escape_lex_str(v)
    if v_type == "Link":
        return "L" + escape_lex_str(v.cid if isinstance(v, CidLink) else str(v))
    if v_type == "Ref":
        return f"R{v:016x}"
    raise IpldError(":key/unknown-type", f"unknown v_type {v_type}")


def encode_eid_key(eid: int) -> str:
    return encode_i64_key(eid)


def datom_to_cbor_val(d: Datom) -> list[Any]:
    return [d.e, d.a, d.v_type, d.v, d.tx]


def cbor_val_to_datom(arr: list[Any]) -> Datom:
    e, a, v_type, v, tx = arr
    if v_type == "Link" and isinstance(v, CidLink):
        v = CidLink(v.cid, ":cid/source-form")
    return Datom(e=e, a=a, v=v, v_type=v_type, tx=tx, added=True)


def make_index_key(index_name: str, d: Datom) -> str:
    ek = encode_eid_key(d.e)
    ak = escape_lex_str(d.a)
    vk = encode_typed_val_key(d.v_type, d.v)
    if index_name == "EAVT":
        return f"{ek}|{ak}|{vk}"
    if index_name == "AEVT":
        return f"{ak}|{ek}|{vk}"
    if index_name == "AVET":
        return f"{ak}|{vk}|{ek}"
    if index_name == "VAET":
        return f"{vk}|{ak}|{ek}"
    raise IpldError(":index/unknown", f"unknown index {index_name}")


def _canonical_entity_dict(ent: EntityRecord, out_edges: list[tuple[str, int]]) -> dict[str, Any]:
    return {
        "eid": ent.eid,
        "class": ent.entity_class,
        "name": ent.name,
        "domain": ent.domain,
        "rel_path": ent.rel_path,
        "byte_size": ent.byte_size,
        "line_count": ent.line_count,
        "symbol_count": ent.symbol_count,
        "export_count": ent.export_count,
        "comment_ratio": ent.comment_ratio,
        "is_pure_form": ent.is_pure_form,
        "has_exports": ent.has_exports,
        "source_cid": ent.source_cid,
        "tx_epoch": ent.tx_epoch,
        "out_edges": [[r, d] for (r, d) in sorted(out_edges)],
    }


def _dict_to_entity_and_edges(d: dict[str, Any]) -> tuple[EntityRecord, list[tuple[str, int]]]:
    ent = EntityRecord(
        eid=d["eid"],
        entity_class=d["class"],
        name=d["name"],
        domain=d["domain"],
        rel_path=d["rel_path"],
        byte_size=d["byte_size"],
        line_count=d["line_count"],
        symbol_count=d["symbol_count"],
        export_count=d["export_count"],
        comment_ratio=d["comment_ratio"],
        is_pure_form=d["is_pure_form"],
        has_exports=d["has_exports"],
        source_cid=CidLink(d["source_cid"].cid, ":cid/source-form"),
        tx_epoch=d["tx_epoch"],
    )
    edges = [(pair[0], pair[1]) for pair in d["out_edges"]]
    return ent, edges


def _group_edges(edges: Sequence[EdgeRecord]) -> dict[int, list[tuple[str, int]]]:
    adj: dict[int, list[tuple[str, int]]] = defaultdict(list)
    for ed in edges:
        adj[ed.src_eid].append((ed.rel_kind, ed.dst_eid))
    for k in adj:
        adj[k].sort()
    return adj


# ── Layout 1: Row DAG (DAG-CBOR row pages) ──────────────────────────────────


class RowDagLayout:
    """DAG-CBOR entity row blocks with single-root or type-partitioned sharded roots."""

    def __init__(self, store: BlockStore, root_cid: str, page_size: int, root_mode: str):
        self.store = store
        self.root_cid = root_cid
        self.page_size = page_size
        self.root_mode = root_mode

    @classmethod
    def build(
        cls,
        store: BlockStore,
        entities: Sequence[EntityRecord],
        edges: Sequence[EdgeRecord],
        *,
        page_size: int = 128,
        root_mode: str = "single-root",
    ) -> "RowDagLayout":
        adj = _group_edges(edges)
        sorted_ents = sorted(entities, key=lambda e: e.eid)

        def build_pages(ent_list: list[EntityRecord]) -> list[dict[str, Any]]:
            page_dir: list[dict[str, Any]] = []
            for i in range(0, len(ent_list), page_size):
                chunk = ent_list[i : i + page_size]
                rows = [_canonical_entity_dict(e, adj.get(e.eid, [])) for e in chunk]
                cid = store.put_cbor({"kind": "row-page", "rows": rows})
                page_dir.append(
                    {
                        "min_eid": chunk[0].eid,
                        "max_eid": chunk[-1].eid,
                        "count": len(chunk),
                        "cid": CidLink(cid, ":cid/data-root"),
                    }
                )
            return page_dir

        if root_mode == "single-root":
            pages = build_pages(sorted_ents)
            root_cid = store.put_cbor(
                {
                    "format": "kotoba.layout.row-dag/v1",
                    "schema": "kotoba/oac/v1",
                    "root_mode": "single-root",
                    "page_size": page_size,
                    "pages": pages,
                }
            )
        elif root_mode == "sharded-root":
            by_class: dict[str, list[EntityRecord]] = defaultdict(list)
            for e in sorted_ents:
                by_class[e.entity_class].append(e)
            shards: dict[str, CidLink] = {}
            shard_bounds: dict[str, list[int]] = {}
            for cname in sorted(by_class):
                c_ents = by_class[cname]
                pages = build_pages(c_ents)
                sub_cid = store.put_cbor(
                    {
                        "kind": "row-shard",
                        "class": cname,
                        "pages": pages,
                    }
                )
                shards[cname] = CidLink(sub_cid, ":cid/data-root")
                shard_bounds[cname] = [c_ents[0].eid, c_ents[-1].eid]
            root_cid = store.put_cbor(
                {
                    "format": "kotoba.layout.row-dag/v1",
                    "schema": "kotoba/oac/v1",
                    "root_mode": "sharded-root",
                    "page_size": page_size,
                    "shards": shards,
                    "shard_bounds": shard_bounds,
                }
            )
        else:
            raise ValueError(f"unknown root_mode {root_mode}")
        return cls(store, root_cid, page_size, root_mode)

    def _iter_page_entries(self, target_eid: int | None = None, *, verify: bool = True) -> list[dict[str, Any]]:
        manifest = self.store.get_cbor(self.root_cid, verify=verify)
        if manifest["root_mode"] == "single-root":
            return manifest["pages"]
        out: list[dict[str, Any]] = []
        bounds = manifest["shard_bounds"]
        for cname in sorted(manifest["shards"]):
            lo, hi = bounds[cname]
            if target_eid is not None and not (lo <= target_eid <= hi):
                continue
            sub = self.store.get_cbor(manifest["shards"][cname].cid, verify=verify)
            out.extend(sub["pages"])
        return out

    def point_lookup(self, eid: int, *, verify: bool = True) -> tuple[EntityRecord, list[tuple[str, int]]] | None:
        for p in self._iter_page_entries(target_eid=eid, verify=verify):
            if p["min_eid"] <= eid <= p["max_eid"]:
                page = self.store.get_cbor(p["cid"].cid, verify=verify)
                rows = page["rows"]
                # Binary search within sorted page
                lo, hi = 0, len(rows) - 1
                while lo <= hi:
                    mid = (lo + hi) >> 1
                    mid_eid = rows[mid]["eid"]
                    if mid_eid == eid:
                        return _dict_to_entity_and_edges(rows[mid])
                    if mid_eid < eid:
                        lo = mid + 1
                    else:
                        hi = mid - 1
        return None

    def project_columns(self, *, verify: bool = True) -> list[tuple[int, str, int, ExactF64, bool, str]]:
        out: list[tuple[int, str, int, ExactF64, bool, str]] = []
        for p in self._iter_page_entries(verify=verify):
            page = self.store.get_cbor(p["cid"].cid, verify=verify)
            for r in page["rows"]:
                out.append((r["eid"], r["name"], r["byte_size"], r["comment_ratio"], r["is_pure_form"], r["source_cid"].cid))
        out.sort(key=lambda x: x[0])
        return out

    def range_scan_byte_size(self, lo: int, hi: int, *, verify: bool = True) -> list[tuple[int, int]]:
        """Half-open range [lo, hi) returning sorted [(byte_size, eid), ...]."""
        out: list[tuple[int, int]] = []
        for p in self._iter_page_entries(verify=verify):
            page = self.store.get_cbor(p["cid"].cid, verify=verify)
            for r in page["rows"]:
                bs = r["byte_size"]
                if lo <= bs < hi:
                    out.append((bs, r["eid"]))
        out.sort()
        return out

    def traverse_2hop(self, start_eid: int, rel_kind: str = ":kotoba/requires", *, verify: bool = True) -> list[int]:
        first = self.point_lookup(start_eid, verify=verify)
        if first is None:
            return []
        hop1 = [dst for (r, dst) in first[1] if r == rel_kind]
        reached: set[int] = set(hop1)
        for mid in hop1:
            rec = self.point_lookup(mid, verify=verify)
            if rec is not None:
                for r, dst in rec[1]:
                    if r == rel_kind and dst != start_eid:
                        reached.add(dst)
        return sorted(reached)

    def update_entities(
        self,
        entities: Sequence[EntityRecord],
        edges: Sequence[EdgeRecord],
        updated_eids: set[int],
    ) -> "RowDagLayout":
        # Rebuild deterministically sharing all untouched page CIDs in self.store!
        return RowDagLayout.build(
            self.store, entities, edges, page_size=self.page_size, root_mode=self.root_mode
        )


# ── Layout 2: Column DAG (Arrow/Parquet-aligned binary column chunks + zone maps) ─


def _pack_utf8_column(values: Sequence[str]) -> bytes:
    offsets = array.array("I", [0])
    encoded_parts: list[bytes] = []
    cur = 0
    for s in values:
        b = s.encode("utf-8")
        encoded_parts.append(b)
        cur += len(b)
        offsets.append(cur)
    if sys.byteorder != "little":
        offsets.byteswap()
    return struct.pack("<I", len(values)) + offsets.tobytes() + b"".join(encoded_parts)


def _unpack_utf8_column(raw: bytes) -> list[str]:
    (n,) = struct.unpack_from("<I", raw, 0)
    off_end = 4 + (n + 1) * 4
    offsets = array.array("I")
    offsets.frombytes(raw[4:off_end])
    if sys.byteorder != "little":
        offsets.byteswap()
    data = memoryview(raw)[off_end:]
    return [bytes(data[offsets[i] : offsets[i + 1]]).decode("utf-8") for i in range(n)]


def _unpack_utf8_at(raw: bytes, idx: int) -> str:
    (n,) = struct.unpack_from("<I", raw, 0)
    off_start, off_end = struct.unpack_from("<II", raw, 4 + idx * 4)
    base = 4 + (n + 1) * 4
    return raw[base + off_start : base + off_end].decode("utf-8")


def _pack_i64_column(values: Sequence[int]) -> bytes:
    arr = array.array("q", values)
    if sys.byteorder != "little":
        arr.byteswap()
    return arr.tobytes()


def _unpack_i64_column(raw: bytes) -> array.array:
    arr = array.array("q")
    arr.frombytes(raw)
    if sys.byteorder != "little":
        arr.byteswap()
    return arr


def _pack_f64_column(values: Sequence[ExactF64]) -> bytes:
    return b"".join(v.raw8 for v in values)


def _unpack_f64_column(raw: bytes) -> list[ExactF64]:
    return [ExactF64(raw[i : i + 8]) for i in range(0, len(raw), 8)]


def _pack_bool_column(values: Sequence[bool]) -> bytes:
    n = len(values)
    out = bytearray((n + 7) // 8)
    for i, b in enumerate(values):
        if b:
            out[i >> 3] |= 1 << (i & 7)
    return struct.pack("<I", n) + bytes(out)


def _unpack_bool_column(raw: bytes) -> list[bool]:
    (n,) = struct.unpack_from("<I", raw, 0)
    bits = raw[4:]
    return [bool(bits[i >> 3] & (1 << (i & 7))) for i in range(n)]


def _pack_cid_column(values: Sequence[CidLink]) -> bytes:
    # 36-byte fixed CIDv1 binary entries (ver=1, codec=1, mh=1, len=1, digest=32)
    return b"".join(v.to_bytes() for v in values)


def _unpack_cid_column(raw: bytes) -> list[CidLink]:
    out: list[CidLink] = []
    for i in range(0, len(raw), 36):
        cid_str, _, _, _, _ = parse_cid_bytes(raw, i)
        out.append(CidLink(cid_str, ":cid/source-form"))
    return out


def _pack_edges_column(chunk: Sequence[EntityRecord], adj: dict[int, list[tuple[str, int]]]) -> bytes:
    indptr = array.array("I", [0])
    targets = array.array("I")
    rel_codes = bytearray()
    for ent in chunk:
        for rel_kind, dst in adj.get(ent.eid, []):
            targets.append(dst)
            rel_codes.append(REL_KIND_TO_CODE[rel_kind])
        indptr.append(len(targets))
    if sys.byteorder != "little":
        indptr.byteswap()
        targets.byteswap()
    return (
        struct.pack("<II", len(chunk), len(targets))
        + indptr.tobytes()
        + targets.tobytes()
        + bytes(rel_codes)
    )


def _unpack_edges_at(raw: bytes, idx: int) -> list[tuple[str, int]]:
    n_nodes, n_edges = struct.unpack_from("<II", raw, 0)
    indptr_base = 8
    start, end = struct.unpack_from("<II", raw, indptr_base + idx * 4)
    targets_base = indptr_base + (n_nodes + 1) * 4
    rels_base = targets_base + n_edges * 4
    out: list[tuple[str, int]] = []
    for e_i in range(start, end):
        (dst,) = struct.unpack_from("<I", raw, targets_base + e_i * 4)
        rel = CODE_TO_REL_KIND[raw[rels_base + e_i]]
        out.append((rel, dst))
    return out


class ColumnDagLayout:
    """Columnar IPLD chunks (Arrow/Parquet binary buffers + min/max zone maps + FBL projection)."""

    def __init__(self, store: BlockStore, root_cid: str, page_size: int, root_mode: str):
        self.store = store
        self.root_cid = root_cid
        self.page_size = page_size
        self.root_mode = root_mode

    @classmethod
    def build(
        cls,
        store: BlockStore,
        entities: Sequence[EntityRecord],
        edges: Sequence[EdgeRecord],
        *,
        page_size: int = 128,
        root_mode: str = "single-root",
    ) -> "ColumnDagLayout":
        adj = _group_edges(edges)
        sorted_ents = sorted(entities, key=lambda e: e.eid)

        def build_groups(ent_list: list[EntityRecord]) -> list[dict[str, Any]]:
            groups: list[dict[str, Any]] = []
            for i in range(0, len(ent_list), page_size):
                chunk = ent_list[i : i + page_size]
                col_cids = {
                    "eid": CidLink(store.put_raw(_pack_i64_column([e.eid for e in chunk]))),
                    "class": CidLink(store.put_raw(_pack_utf8_column([e.entity_class for e in chunk]))),
                    "name": CidLink(store.put_raw(_pack_utf8_column([e.name for e in chunk]))),
                    "domain": CidLink(store.put_raw(_pack_utf8_column([e.domain for e in chunk]))),
                    "rel_path": CidLink(store.put_raw(_pack_utf8_column([e.rel_path for e in chunk]))),
                    "byte_size": CidLink(store.put_raw(_pack_i64_column([e.byte_size for e in chunk]))),
                    "line_count": CidLink(store.put_raw(_pack_i64_column([e.line_count for e in chunk]))),
                    "symbol_count": CidLink(store.put_raw(_pack_i64_column([e.symbol_count for e in chunk]))),
                    "export_count": CidLink(store.put_raw(_pack_i64_column([e.export_count for e in chunk]))),
                    "comment_ratio": CidLink(store.put_raw(_pack_f64_column([e.comment_ratio for e in chunk]))),
                    "is_pure_form": CidLink(store.put_raw(_pack_bool_column([e.is_pure_form for e in chunk]))),
                    "has_exports": CidLink(store.put_raw(_pack_bool_column([e.has_exports for e in chunk]))),
                    "source_cid": CidLink(store.put_raw(_pack_cid_column([e.source_cid for e in chunk]))),
                    "tx_epoch": CidLink(store.put_raw(_pack_i64_column([e.tx_epoch for e in chunk]))),
                    "out_edges": CidLink(store.put_raw(_pack_edges_column(chunk, adj))),
                }
                bs_vals = [e.byte_size for e in chunk]
                rg_cid = store.put_cbor({"kind": "column-row-group", "count": len(chunk), "cols": col_cids})
                groups.append(
                    {
                        "min_eid": chunk[0].eid,
                        "max_eid": chunk[-1].eid,
                        "min_byte_size": min(bs_vals),
                        "max_byte_size": max(bs_vals),
                        "count": len(chunk),
                        "cid": CidLink(rg_cid, ":cid/data-root"),
                    }
                )
            return groups

        if root_mode == "single-root":
            groups = build_groups(sorted_ents)
            root_cid = store.put_cbor(
                {
                    "format": "kotoba.layout.column-dag/v1",
                    "schema": "kotoba/oac/v1",
                    "root_mode": "single-root",
                    "page_size": page_size,
                    "groups": groups,
                }
            )
        elif root_mode == "sharded-root":
            by_class: dict[str, list[EntityRecord]] = defaultdict(list)
            for e in sorted_ents:
                by_class[e.entity_class].append(e)
            shards: dict[str, CidLink] = {}
            shard_bounds: dict[str, list[int]] = {}
            for cname in sorted(by_class):
                c_ents = by_class[cname]
                groups = build_groups(c_ents)
                sub_cid = store.put_cbor({"kind": "column-shard", "class": cname, "groups": groups})
                shards[cname] = CidLink(sub_cid, ":cid/data-root")
                shard_bounds[cname] = [c_ents[0].eid, c_ents[-1].eid]
            root_cid = store.put_cbor(
                {
                    "format": "kotoba.layout.column-dag/v1",
                    "schema": "kotoba/oac/v1",
                    "root_mode": "sharded-root",
                    "page_size": page_size,
                    "shards": shards,
                    "shard_bounds": shard_bounds,
                }
            )
        else:
            raise ValueError(f"unknown root_mode {root_mode}")
        return cls(store, root_cid, page_size, root_mode)

    def _iter_groups(self, target_eid: int | None = None, *, verify: bool = True) -> list[dict[str, Any]]:
        manifest = self.store.get_cbor(self.root_cid, verify=verify)
        if manifest["root_mode"] == "single-root":
            return manifest["groups"]
        out: list[dict[str, Any]] = []
        bounds = manifest["shard_bounds"]
        for cname in sorted(manifest["shards"]):
            lo, hi = bounds[cname]
            if target_eid is not None and not (lo <= target_eid <= hi):
                continue
            sub = self.store.get_cbor(manifest["shards"][cname].cid, verify=verify)
            out.extend(sub["groups"])
        return out

    def point_lookup(self, eid: int, *, verify: bool = True) -> tuple[EntityRecord, list[tuple[str, int]]] | None:
        for g in self._iter_groups(target_eid=eid, verify=verify):
            if g["min_eid"] <= eid <= g["max_eid"]:
                rg = self.store.get_cbor(g["cid"].cid, verify=verify)
                cols = rg["cols"]
                eids = _unpack_i64_column(self.store.get_bytes(cols["eid"].cid, verify=verify))
                idx = bisect.bisect_left(eids, eid)
                if idx < len(eids) and eids[idx] == eid:
                    ent = EntityRecord(
                        eid=eids[idx],
                        entity_class=_unpack_utf8_at(self.store.get_bytes(cols["class"].cid, verify=verify), idx),
                        name=_unpack_utf8_at(self.store.get_bytes(cols["name"].cid, verify=verify), idx),
                        domain=_unpack_utf8_at(self.store.get_bytes(cols["domain"].cid, verify=verify), idx),
                        rel_path=_unpack_utf8_at(self.store.get_bytes(cols["rel_path"].cid, verify=verify), idx),
                        byte_size=struct.unpack_from("<q", self.store.get_bytes(cols["byte_size"].cid, verify=verify), idx * 8)[0],
                        line_count=struct.unpack_from("<q", self.store.get_bytes(cols["line_count"].cid, verify=verify), idx * 8)[0],
                        symbol_count=struct.unpack_from("<q", self.store.get_bytes(cols["symbol_count"].cid, verify=verify), idx * 8)[0],
                        export_count=struct.unpack_from("<q", self.store.get_bytes(cols["export_count"].cid, verify=verify), idx * 8)[0],
                        comment_ratio=ExactF64(self.store.get_bytes(cols["comment_ratio"].cid, verify=verify)[idx * 8 : (idx + 1) * 8]),
                        is_pure_form=_unpack_bool_column(self.store.get_bytes(cols["is_pure_form"].cid, verify=verify))[idx],
                        has_exports=_unpack_bool_column(self.store.get_bytes(cols["has_exports"].cid, verify=verify))[idx],
                        source_cid=_unpack_cid_column(self.store.get_bytes(cols["source_cid"].cid, verify=verify))[idx],
                        tx_epoch=struct.unpack_from("<q", self.store.get_bytes(cols["tx_epoch"].cid, verify=verify), idx * 8)[0],
                    )
                    edges = _unpack_edges_at(self.store.get_bytes(cols["out_edges"].cid, verify=verify), idx)
                    return ent, edges
        return None

    def project_columns(self, *, verify: bool = True) -> list[tuple[int, str, int, ExactF64, bool, str]]:
        """Reads ONLY the 6 projected column blocks — skips the remaining 9 columns completely."""
        out: list[tuple[int, str, int, ExactF64, bool, str]] = []
        for g in self._iter_groups(verify=verify):
            rg = self.store.get_cbor(g["cid"].cid, verify=verify)
            cols = rg["cols"]
            eids = _unpack_i64_column(self.store.get_bytes(cols["eid"].cid, verify=verify))
            names = _unpack_utf8_column(self.store.get_bytes(cols["name"].cid, verify=verify))
            sizes = _unpack_i64_column(self.store.get_bytes(cols["byte_size"].cid, verify=verify))
            ratios = _unpack_f64_column(self.store.get_bytes(cols["comment_ratio"].cid, verify=verify))
            pures = _unpack_bool_column(self.store.get_bytes(cols["is_pure_form"].cid, verify=verify))
            cids = _unpack_cid_column(self.store.get_bytes(cols["source_cid"].cid, verify=verify))
            for i in range(len(eids)):
                out.append((eids[i], names[i], sizes[i], ratios[i], pures[i], cids[i].cid))
        out.sort(key=lambda x: x[0])
        return out

    def range_scan_byte_size(self, lo: int, hi: int, *, verify: bool = True) -> list[tuple[int, int]]:
        """Zone-map pruned columnar scan reading ONLY eid + byte_size columns of overlapping row-groups."""
        out: list[tuple[int, int]] = []
        for g in self._iter_groups(verify=verify):
            if g["max_byte_size"] < lo or g["min_byte_size"] >= hi:
                continue
            rg = self.store.get_cbor(g["cid"].cid, verify=verify)
            cols = rg["cols"]
            eids = _unpack_i64_column(self.store.get_bytes(cols["eid"].cid, verify=verify))
            sizes = _unpack_i64_column(self.store.get_bytes(cols["byte_size"].cid, verify=verify))
            for i in range(len(eids)):
                bs = sizes[i]
                if lo <= bs < hi:
                    out.append((bs, eids[i]))
        out.sort()
        return out

    def traverse_2hop(self, start_eid: int, rel_kind: str = ":kotoba/requires", *, verify: bool = True) -> list[int]:
        def _out_edges(eid: int) -> list[int]:
            for g in self._iter_groups(target_eid=eid, verify=verify):
                if g["min_eid"] <= eid <= g["max_eid"]:
                    rg = self.store.get_cbor(g["cid"].cid, verify=verify)
                    cols = rg["cols"]
                    eids = _unpack_i64_column(self.store.get_bytes(cols["eid"].cid, verify=verify))
                    idx = bisect.bisect_left(eids, eid)
                    if idx < len(eids) and eids[idx] == eid:
                        return [dst for (r, dst) in _unpack_edges_at(self.store.get_bytes(cols["out_edges"].cid, verify=verify), idx) if r == rel_kind]
            return []

        hop1 = _out_edges(start_eid)
        reached: set[int] = set(hop1)
        for mid in hop1:
            for dst in _out_edges(mid):
                if dst != start_eid:
                    reached.add(dst)
        return sorted(reached)

    def update_entities(
        self,
        entities: Sequence[EntityRecord],
        edges: Sequence[EdgeRecord],
        updated_eids: set[int],
    ) -> "ColumnDagLayout":
        return ColumnDagLayout.build(
            self.store, entities, edges, page_size=self.page_size, root_mode=self.root_mode
        )


# ── Layout 3: Paged CSR (Compact adjacency pages + Amu Handle execution view) ─


def _pack_csr_page(chunk_eids: Sequence[int], adj: dict[int, list[tuple[str, int]]]) -> bytes:
    eids_arr = array.array("q", chunk_eids)
    indptr = array.array("I", [0])
    targets = array.array("I")
    rel_codes = bytearray()
    for eid in chunk_eids:
        for rel_kind, dst in adj.get(eid, []):
            targets.append(dst)
            rel_codes.append(REL_KIND_TO_CODE[rel_kind])
        indptr.append(len(targets))
    if sys.byteorder != "little":
        eids_arr.byteswap()
        indptr.byteswap()
        targets.byteswap()
    return (
        struct.pack("<II", len(chunk_eids), len(targets))
        + eids_arr.tobytes()
        + indptr.tobytes()
        + targets.tobytes()
        + bytes(rel_codes)
    )


@dataclass
class HydratedCsrPage:
    """Amu-style Handle-hydrated page: CID verified once, hot loops index contiguous arrays."""

    eids: array.array
    indptr: array.array
    targets: array.array
    rel_codes: bytes

    def out_neighbors(self, eid: int, rel_code: int) -> list[int] | None:
        idx = bisect.bisect_left(self.eids, eid)
        if idx >= len(self.eids) or self.eids[idx] != eid:
            return None
        s, e = self.indptr[idx], self.indptr[idx + 1]
        return [self.targets[i] for i in range(s, e) if self.rel_codes[i] == rel_code]


def _unpack_csr_page(raw: bytes) -> HydratedCsrPage:
    n_nodes, n_edges = struct.unpack_from("<II", raw, 0)
    p = 8
    eids = array.array("q")
    eids.frombytes(raw[p : p + n_nodes * 8])
    p += n_nodes * 8
    indptr = array.array("I")
    indptr.frombytes(raw[p : p + (n_nodes + 1) * 4])
    p += (n_nodes + 1) * 4
    targets = array.array("I")
    targets.frombytes(raw[p : p + n_edges * 4])
    p += n_edges * 4
    rel_codes = raw[p : p + n_edges]
    if sys.byteorder != "little":
        eids.byteswap()
        indptr.byteswap()
        targets.byteswap()
    return HydratedCsrPage(eids=eids, indptr=indptr, targets=targets, rel_codes=rel_codes)


class PagedCsrLayout:
    """Paged CSR adjacency blocks + paged entity payload + Handle-hydrated Amu execution view."""

    def __init__(self, store: BlockStore, root_cid: str, page_size: int, root_mode: str):
        self.store = store
        self.root_cid = root_cid
        self.page_size = page_size
        self.root_mode = root_mode
        self._hydrated_handle_cache: dict[str, HydratedCsrPage] = {}

    @classmethod
    def build(
        cls,
        store: BlockStore,
        entities: Sequence[EntityRecord],
        edges: Sequence[EdgeRecord],
        *,
        page_size: int = 128,
        root_mode: str = "single-root",
    ) -> "PagedCsrLayout":
        out_adj = _group_edges(edges)
        in_adj: dict[int, list[tuple[str, int]]] = defaultdict(list)
        for ed in edges:
            in_adj[ed.dst_eid].append((ed.rel_kind, ed.src_eid))
        for k in in_adj:
            in_adj[k].sort()

        sorted_ents = sorted(entities, key=lambda e: e.eid)

        def build_csr_pages(ent_list: list[EntityRecord]) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
            fwd_pages: list[dict[str, Any]] = []
            rev_pages: list[dict[str, Any]] = []
            prop_pages: list[dict[str, Any]] = []
            for i in range(0, len(ent_list), page_size):
                chunk = ent_list[i : i + page_size]
                chunk_eids = [e.eid for e in chunk]
                fwd_cid = store.put_raw(_pack_csr_page(chunk_eids, out_adj))
                rev_cid = store.put_raw(_pack_csr_page(chunk_eids, in_adj))
                # Compact entity payload page (properties only, edges live strictly in CSR pages!)
                prop_rows = [
                    {
                        "eid": e.eid,
                        "class": e.entity_class,
                        "name": e.name,
                        "domain": e.domain,
                        "rel_path": e.rel_path,
                        "byte_size": e.byte_size,
                        "line_count": e.line_count,
                        "symbol_count": e.symbol_count,
                        "export_count": e.export_count,
                        "comment_ratio": e.comment_ratio,
                        "is_pure_form": e.is_pure_form,
                        "has_exports": e.has_exports,
                        "source_cid": e.source_cid,
                        "tx_epoch": e.tx_epoch,
                    }
                    for e in chunk
                ]
                prop_cid = store.put_cbor({"kind": "csr-prop-page", "rows": prop_rows})
                bounds = {"min_eid": chunk[0].eid, "max_eid": chunk[-1].eid, "count": len(chunk)}
                fwd_pages.append({**bounds, "cid": CidLink(fwd_cid, ":cid/value")})
                rev_pages.append({**bounds, "cid": CidLink(rev_cid, ":cid/value")})
                prop_pages.append({**bounds, "cid": CidLink(prop_cid, ":cid/data-root")})
            return fwd_pages, rev_pages, prop_pages

        if root_mode == "single-root":
            fwd, rev, prop = build_csr_pages(sorted_ents)
            root_cid = store.put_cbor(
                {
                    "format": "kotoba.layout.paged-csr/v1",
                    "schema": "kotoba/oac/v1",
                    "root_mode": "single-root",
                    "page_size": page_size,
                    "fwd_pages": fwd,
                    "rev_pages": rev,
                    "prop_pages": prop,
                }
            )
        elif root_mode == "sharded-root":
            by_class: dict[str, list[EntityRecord]] = defaultdict(list)
            for e in sorted_ents:
                by_class[e.entity_class].append(e)
            shards: dict[str, CidLink] = {}
            shard_bounds: dict[str, list[int]] = {}
            for cname in sorted(by_class):
                c_ents = by_class[cname]
                fwd, rev, prop = build_csr_pages(c_ents)
                sub_cid = store.put_cbor(
                    {
                        "kind": "csr-shard",
                        "class": cname,
                        "fwd_pages": fwd,
                        "rev_pages": rev,
                        "prop_pages": prop,
                    }
                )
                shards[cname] = CidLink(sub_cid, ":cid/data-root")
                shard_bounds[cname] = [c_ents[0].eid, c_ents[-1].eid]
            root_cid = store.put_cbor(
                {
                    "format": "kotoba.layout.paged-csr/v1",
                    "schema": "kotoba/oac/v1",
                    "root_mode": "sharded-root",
                    "page_size": page_size,
                    "shards": shards,
                    "shard_bounds": shard_bounds,
                }
            )
        else:
            raise ValueError(f"unknown root_mode {root_mode}")
        return cls(store, root_cid, page_size, root_mode)

    def _get_page_lists(self, target_eid: int | None = None, *, verify: bool = True) -> tuple[list[dict[str, Any]], list[dict[str, Any]], list[dict[str, Any]]]:
        manifest = self.store.get_cbor(self.root_cid, verify=verify)
        if manifest["root_mode"] == "single-root":
            return manifest["fwd_pages"], manifest["rev_pages"], manifest["prop_pages"]
        fwd: list[dict[str, Any]] = []
        rev: list[dict[str, Any]] = []
        prop: list[dict[str, Any]] = []
        bounds = manifest["shard_bounds"]
        for cname in sorted(manifest["shards"]):
            lo, hi = bounds[cname]
            if target_eid is not None and not (lo <= target_eid <= hi):
                continue
            sub = self.store.get_cbor(manifest["shards"][cname].cid, verify=verify)
            fwd.extend(sub["fwd_pages"])
            rev.extend(sub["rev_pages"])
            prop.extend(sub["prop_pages"])
        return fwd, rev, prop

    def hydrate_handles(self, *, verify: bool = True) -> int:
        """Hydrate all CSR adjacency pages once into Amu Handle-addressed contiguous arrays."""
        self._hydrated_handle_cache.clear()
        fwd, _, _ = self._get_page_lists(verify=verify)
        for p in fwd:
            cid = p["cid"].cid
            self._hydrated_handle_cache[cid] = _unpack_csr_page(self.store.get_bytes(cid, verify=verify))
        return len(self._hydrated_handle_cache)

    def point_lookup(self, eid: int, *, verify: bool = True) -> tuple[EntityRecord, list[tuple[str, int]]] | None:
        fwd_pages, _, prop_pages = self._get_page_lists(target_eid=eid, verify=verify)
        ent: EntityRecord | None = None
        for p in prop_pages:
            if p["min_eid"] <= eid <= p["max_eid"]:
                rows = self.store.get_cbor(p["cid"].cid, verify=verify)["rows"]
                lo, hi = 0, len(rows) - 1
                while lo <= hi:
                    mid = (lo + hi) >> 1
                    if rows[mid]["eid"] == eid:
                        r = rows[mid]
                        ent = EntityRecord(
                            eid=r["eid"],
                            entity_class=r["class"],
                            name=r["name"],
                            domain=r["domain"],
                            rel_path=r["rel_path"],
                            byte_size=r["byte_size"],
                            line_count=r["line_count"],
                            symbol_count=r["symbol_count"],
                            export_count=r["export_count"],
                            comment_ratio=r["comment_ratio"],
                            is_pure_form=r["is_pure_form"],
                            has_exports=r["has_exports"],
                            source_cid=CidLink(r["source_cid"].cid, ":cid/source-form"),
                            tx_epoch=r["tx_epoch"],
                        )
                        break
                    if rows[mid]["eid"] < eid:
                        lo = mid + 1
                    else:
                        hi = mid - 1
                if ent is not None:
                    break
        if ent is None:
            return None
        edges: list[tuple[str, int]] = []
        for p in fwd_pages:
            if p["min_eid"] <= eid <= p["max_eid"]:
                csr = _unpack_csr_page(self.store.get_bytes(p["cid"].cid, verify=verify))
                idx = bisect.bisect_left(csr.eids, eid)
                if idx < len(csr.eids) and csr.eids[idx] == eid:
                    s, e = csr.indptr[idx], csr.indptr[idx + 1]
                    edges = sorted((CODE_TO_REL_KIND[csr.rel_codes[i]], csr.targets[i]) for i in range(s, e))
                    break
        return ent, edges

    def project_columns(self, *, verify: bool = True) -> list[tuple[int, str, int, ExactF64, bool, str]]:
        _, _, prop_pages = self._get_page_lists(verify=verify)
        out: list[tuple[int, str, int, ExactF64, bool, str]] = []
        for p in prop_pages:
            for r in self.store.get_cbor(p["cid"].cid, verify=verify)["rows"]:
                out.append((r["eid"], r["name"], r["byte_size"], r["comment_ratio"], r["is_pure_form"], r["source_cid"].cid))
        out.sort(key=lambda x: x[0])
        return out

    def range_scan_byte_size(self, lo: int, hi: int, *, verify: bool = True) -> list[tuple[int, int]]:
        _, _, prop_pages = self._get_page_lists(verify=verify)
        out: list[tuple[int, int]] = []
        for p in prop_pages:
            for r in self.store.get_cbor(p["cid"].cid, verify=verify)["rows"]:
                bs = r["byte_size"]
                if lo <= bs < hi:
                    out.append((bs, r["eid"]))
        out.sort()
        return out

    def traverse_2hop(
        self,
        start_eid: int,
        rel_kind: str = ":kotoba/requires",
        *,
        verify: bool = True,
        use_handles: bool = False,
    ) -> list[int]:
        rel_code = REL_KIND_TO_CODE[rel_kind]
        fwd_pages, _, _ = self._get_page_lists(verify=verify)

        def _neighbors(eid: int) -> list[int]:
            for p in fwd_pages:
                if p["min_eid"] <= eid <= p["max_eid"]:
                    cid = p["cid"].cid
                    if use_handles and cid in self._hydrated_handle_cache:
                        csr = self._hydrated_handle_cache[cid]
                    else:
                        csr = _unpack_csr_page(self.store.get_bytes(cid, verify=verify))
                    found = csr.out_neighbors(eid, rel_code)
                    if found is not None:
                        return found
            return []

        hop1 = _neighbors(start_eid)
        reached: set[int] = set(hop1)
        for mid in hop1:
            for dst in _neighbors(mid):
                if dst != start_eid:
                    reached.add(dst)
        return sorted(reached)

    def update_entities(
        self,
        entities: Sequence[EntityRecord],
        edges: Sequence[EdgeRecord],
        updated_eids: set[int],
    ) -> "PagedCsrLayout":
        return PagedCsrLayout.build(
            self.store, entities, edges, page_size=self.page_size, root_mode=self.root_mode
        )


# ── Layout 4: Ordered Index Substrates — Merkle B+ Tree vs Prolly Tree ──────


@dataclass(frozen=True)
class OrderedMapProfile:
    """Explicit 5-dimension contract per lang/compat/kotobase/storage/ordered_map.kotoba."""

    comparator: str = ":lexicographic-utf8"  # or ":opaque-unordered"
    bounds: str = ":half-open"
    snapshot: str = ":root-cid"
    duplicates: str = ":unique-key"
    tombstones: str = ":absent"

    def assert_range_allowed(self) -> None:
        if self.comparator == ":opaque-unordered":
            raise IpldError(
                ":kotobase.storage/opaque-unordered-range-refused",
                "range query refused on :opaque-unordered encrypted/blinded substrate",
            )


def _prolly_boundary(item_key: str, mask: int) -> bool:
    digest = hashlib.sha256(item_key.encode("utf-8")).digest()
    # Use last 2 bytes for masks up to 16 bits (handles 32->0x1f, 128->0x7f, 256->0xff, 512->0x1ff)
    tail = (digest[30] << 8) | digest[31]
    return (tail & mask) == 0


def build_prolly_tree(
    store: BlockStore,
    sorted_entries: Sequence[tuple[str, Any]],
    *,
    target_chunk: int = 128,
) -> str | None:
    """Content-defined Prolly Tree matching lang/compat/prolly_tree/core.kotoba.

    Leaf boundaries key on entry key; internal boundaries key on CHILD CID string
    (preventing infinite recursion on identical max-key).
    """
    if not sorted_entries:
        return None
    # mask = power-of-two - 1 (32 -> 31, 128 -> 127, 512 -> 511)
    mask = max(1, target_chunk - 1)
    max_chunk = target_chunk * 4

    # Build leaf level
    leaf_summaries: list[tuple[str, str]] = []
    chunk: list[list[Any]] = []
    for k, v in sorted_entries:
        chunk.append([k, v])
        if _prolly_boundary(k, mask) or len(chunk) >= max_chunk:
            cid = store.put_cbor({"kind": "leaf", "entries": chunk})
            leaf_summaries.append((chunk[-1][0], cid))
            chunk = []
    if chunk:
        cid = store.put_cbor({"kind": "leaf", "entries": chunk})
        leaf_summaries.append((chunk[-1][0], cid))

    # Build internal levels (boundary strictly on child CID string!)
    level = leaf_summaries
    while len(level) > 1:
        next_level: list[tuple[str, str]] = []
        igroup: list[tuple[str, str]] = []
        for max_k, child_cid in level:
            igroup.append((max_k, child_cid))
            if _prolly_boundary(child_cid, mask) or len(igroup) >= max_chunk:
                node_children = [[mk, CidLink(cc, ":cid/data-root")] for mk, cc in igroup]
                ncid = store.put_cbor({"kind": "internal", "children": node_children})
                next_level.append((igroup[-1][0], ncid))
                igroup = []
        if igroup:
            node_children = [[mk, CidLink(cc, ":cid/data-root")] for mk, cc in igroup]
            ncid = store.put_cbor({"kind": "internal", "children": node_children})
            next_level.append((igroup[-1][0], ncid))
        level = next_level
    return level[0][1]


def build_merkle_bplus_tree(
    store: BlockStore,
    sorted_entries: Sequence[tuple[str, Any]],
    *,
    page_size: int = 128,
) -> str | None:
    """Deterministic fixed-fanout Merkle B+ Tree over canonical DAG-CBOR blocks."""
    if not sorted_entries:
        return None
    # Leaf level: fixed chunks of page_size
    level: list[tuple[str, str]] = []
    for i in range(0, len(sorted_entries), page_size):
        chunk = [[k, v] for k, v in sorted_entries[i : i + page_size]]
        cid = store.put_cbor({"kind": "leaf", "entries": chunk})
        level.append((chunk[-1][0], cid))
    # Internal levels: fixed branching factor = page_size
    while len(level) > 1:
        next_level: list[tuple[str, str]] = []
        for i in range(0, len(level), page_size):
            igroup = level[i : i + page_size]
            node_children = [[mk, CidLink(cc, ":cid/data-root")] for mk, cc in igroup]
            ncid = store.put_cbor({"kind": "internal", "children": node_children})
            next_level.append((igroup[-1][0], ncid))
        level = next_level
    return level[0][1]


def _bplus_delete_rec(store: BlockStore, cid: str, key: str) -> tuple[str | None, str | None]:
    """Delete key from Merkle B+ subtree; returns (new_max_key, new_cid) or (None, None) if empty."""
    node = decode_dag_cbor(store.blocks[cid])
    if node["kind"] == "leaf":
        entries = node["entries"]
        lo, hi = 0, len(entries)
        while lo < hi:
            m = (lo + hi) >> 1
            if entries[m][0] < key:
                lo = m + 1
            else:
                hi = m
        if lo >= len(entries) or entries[lo][0] != key:
            return entries[-1][0], cid
        new_entries = entries[:lo] + entries[lo + 1 :]
        if not new_entries:
            return None, None
        new_cid = store.put_cbor({"kind": "leaf", "entries": new_entries})
        return new_entries[-1][0], new_cid

    children = node["children"]
    # Find first child with max_key >= key
    target_idx = -1
    for i, (mk, _) in enumerate(children):
        if key <= mk:
            target_idx = i
            break
    if target_idx < 0:
        return children[-1][0], cid
    old_mk, old_link = children[target_idx]
    new_mk, new_child_cid = _bplus_delete_rec(store, old_link.cid, key)
    if new_child_cid == old_link.cid:
        return children[-1][0], cid
    new_children = list(children)
    if new_child_cid is None:
        del new_children[target_idx]
    else:
        new_children[target_idx] = [new_mk, CidLink(new_child_cid, ":cid/data-root")]
    if not new_children:
        return None, None
    new_cid = store.put_cbor({"kind": "internal", "children": new_children})
    return new_children[-1][0], new_cid


def _bplus_insert_rec(
    store: BlockStore, cid: str, key: str, value: Any, page_size: int
) -> list[tuple[str, str]]:
    """Insert/upsert (key, value) into Merkle B+ subtree; returns 1 or 2 (max_key, cid) summaries."""
    node = decode_dag_cbor(store.blocks[cid])
    if node["kind"] == "leaf":
        entries = list(node["entries"])
        lo, hi = 0, len(entries)
        while lo < hi:
            m = (lo + hi) >> 1
            if entries[m][0] < key:
                lo = m + 1
            else:
                hi = m
        if lo < len(entries) and entries[lo][0] == key:
            entries[lo] = [key, value]
        else:
            entries.insert(lo, [key, value])
        if len(entries) <= page_size:
            ncid = store.put_cbor({"kind": "leaf", "entries": entries})
            return [(entries[-1][0], ncid)]
        mid = len(entries) // 2
        left, right = entries[:mid], entries[mid:]
        lcid = store.put_cbor({"kind": "leaf", "entries": left})
        rcid = store.put_cbor({"kind": "leaf", "entries": right})
        return [(left[-1][0], lcid), (right[-1][0], rcid)]

    children = list(node["children"])
    target_idx = len(children) - 1
    for i, (mk, _) in enumerate(children):
        if key <= mk:
            target_idx = i
            break
    _, child_link = children[target_idx]
    replaced = _bplus_insert_rec(store, child_link.cid, key, value, page_size)
    new_children = (
        children[:target_idx]
        + [[mk, CidLink(cc, ":cid/data-root")] for mk, cc in replaced]
        + children[target_idx + 1 :]
    )
    if len(new_children) <= page_size:
        ncid = store.put_cbor({"kind": "internal", "children": new_children})
        return [(new_children[-1][0], ncid)]
    mid = len(new_children) // 2
    left, right = new_children[:mid], new_children[mid:]
    lcid = store.put_cbor({"kind": "internal", "children": left})
    rcid = store.put_cbor({"kind": "internal", "children": right})
    return [(left[-1][0], lcid), (right[-1][0], rcid)]


def apply_merkle_bplus_mutations(
    store: BlockStore,
    root_cid: str | None,
    removed_keys: Sequence[str],
    inserted_items: Sequence[tuple[str, Any]],
    *,
    page_size: int = 128,
) -> str | None:
    """Apply incremental O(log_P N) delete + insert mutations to a Merkle B+ Tree."""
    cur = root_cid
    for k in removed_keys:
        if cur is None:
            break
        _, cur = _bplus_delete_rec(store, cur, k)
    for k, v in inserted_items:
        if cur is None:
            cur = store.put_cbor({"kind": "leaf", "entries": [[k, v]]})
        else:
            res = _bplus_insert_rec(store, cur, k, v, page_size)
            if len(res) == 1:
                cur = res[0][1]
            else:
                cur = store.put_cbor(
                    {
                        "kind": "internal",
                        "children": [[mk, CidLink(cc, ":cid/data-root")] for mk, cc in res],
                    }
                )
    return cur


def ordered_tree_scan_range(
    store: BlockStore,
    root_cid: str | None,
    lo: str,
    hi: str,
    *,
    profile: OrderedMapProfile = OrderedMapProfile(),
    verify: bool = True,
) -> list[tuple[str, Any]]:
    """Half-open range scan [lo, hi) over either Merkle B+ Tree or Prolly Tree."""
    profile.assert_range_allowed()
    if root_cid is None or lo >= hi:
        return []
    out: list[tuple[str, Any]] = []

    def _walk(cid: str) -> None:
        node = store.get_cbor(cid, verify=verify)
        if node["kind"] == "leaf":
            entries = node["entries"]
            # Binary search start
            l_i, r_i = 0, len(entries)
            while l_i < r_i:
                m = (l_i + r_i) >> 1
                if entries[m][0] < lo:
                    l_i = m + 1
                else:
                    r_i = m
            for idx in range(l_i, len(entries)):
                k, v = entries[idx]
                if k >= hi:
                    break
                out.append((k, v))
        else:
            children = node["children"]
            # Each child entry is [max_key, CidLink]
            # Visit every child whose max_key >= lo and whose preceding child's max_key < hi
            prev_max = ""
            for i, (max_k, link) in enumerate(children):
                if i > 0 and prev_max >= hi:
                    break
                if max_k >= lo:
                    _walk(link.cid)
                prev_max = max_k

    _walk(root_cid)
    return out


def ordered_tree_diff(store: BlockStore, root_a: str | None, root_b: str | None) -> tuple[int, int]:
    """Exact Merkle/Prolly structural delta-sync: blocks & bytes in root_b not present in root_a."""
    if root_a == root_b or root_b is None:
        return 0, 0
    seen_a: set[str] = set()
    if root_a is not None:
        stack = [root_a]
        while stack:
            cid = stack.pop()
            if cid in seen_a:
                continue
            seen_a.add(cid)
            node = decode_dag_cbor(store.blocks[cid])
            if node.get("kind") == "internal":
                for _, link in node["children"]:
                    stack.append(link.cid)

    # Walk root_b pruning any CID already in seen_a
    delta_cids: set[str] = set()
    stack = [root_b]
    while stack:
        cid = stack.pop()
        if cid in seen_a or cid in delta_cids:
            continue
        delta_cids.add(cid)
        node = decode_dag_cbor(store.blocks[cid])
        if node.get("kind") == "internal":
            for _, link in node["children"]:
                if link.cid not in seen_a:
                    stack.append(link.cid)
    return len(delta_cids), sum(len(store.blocks[c]) for c in delta_cids)


class KotobaseOrderedIndexLayout:
    """Kotobase Datom index substrate supporting Merkle B+ Tree vs Prolly Tree and Full-4 vs Selective indexing."""

    def __init__(
        self,
        store: BlockStore,
        root_cid: str,
        tree_kind: str,
        index_policy: str,
        page_size: int,
        root_mode: str,
        profile: OrderedMapProfile = OrderedMapProfile(),
    ):
        self.store = store
        self.root_cid = root_cid
        self.tree_kind = tree_kind  # "merkle-bplus" or "prolly"
        self.index_policy = index_policy  # "selective" or "full-4"
        self.page_size = page_size
        self.root_mode = root_mode
        self.profile = profile

    @classmethod
    def build(
        cls,
        store: BlockStore,
        entities: Sequence[EntityRecord],
        edges: Sequence[EdgeRecord],
        *,
        tree_kind: str = "prolly",
        index_policy: str = "selective",
        page_size: int = 128,
        root_mode: str = "single-root",
        profile: OrderedMapProfile = OrderedMapProfile(),
    ) -> "KotobaseOrderedIndexLayout":
        datoms = entities_and_edges_to_datoms(entities, edges)
        builder = (
            (lambda ents: build_merkle_bplus_tree(store, ents, page_size=page_size))
            if tree_kind == "merkle-bplus"
            else (lambda ents: build_prolly_tree(store, ents, target_chunk=page_size))
        )

        def build_index_roots(d_list: Sequence[Datom]) -> dict[str, CidLink]:
            eavt_items = sorted((make_index_key("EAVT", d), datom_to_cbor_val(d)) for d in d_list)
            roots: dict[str, CidLink] = {}
            e_root = builder(eavt_items)
            if e_root is not None:
                roots["EAVT"] = CidLink(e_root, ":cid/data-root")

            if index_policy == "full-4":
                aevt_items = sorted((make_index_key("AEVT", d), datom_to_cbor_val(d)) for d in d_list)
                avet_items = sorted((make_index_key("AVET", d), datom_to_cbor_val(d)) for d in d_list)
                vaet_items = sorted((make_index_key("VAET", d), datom_to_cbor_val(d)) for d in d_list if d.v_type in ("Ref", "Link"))
                for name, items in (("AEVT", aevt_items), ("AVET", avet_items), ("VAET", vaet_items)):
                    r = builder(items)
                    if r is not None:
                        roots[name] = CidLink(r, ":cid/data-root")
            elif index_policy == "selective":
                # EAVT baseline + declared AVET on SELECTIVE_AVET_ATTRS + VAET on REF_ATTRS only
                avet_items = sorted(
                    (make_index_key("AVET", d), datom_to_cbor_val(d))
                    for d in d_list
                    if d.a in SELECTIVE_AVET_ATTRS
                )
                vaet_items = sorted(
                    (make_index_key("VAET", d), datom_to_cbor_val(d))
                    for d in d_list
                    if d.a in REF_ATTRS
                )
                for name, items in (("AVET", avet_items), ("VAET", vaet_items)):
                    r = builder(items)
                    if r is not None:
                        roots[name] = CidLink(r, ":cid/data-root")
            else:
                raise ValueError(f"unknown index_policy {index_policy}")
            return roots

        if root_mode == "single-root":
            idx_roots = build_index_roots(datoms)
            root_cid = store.put_cbor(
                {
                    "format": "kotoba.layout.ordered-index/v1",
                    "schema": "kotoba/oac/v1",
                    "tree_kind": tree_kind,
                    "index_policy": index_policy,
                    "root_mode": "single-root",
                    "page_size": page_size,
                    "comparator": profile.comparator,
                    "bounds": profile.bounds,
                    "indexes": idx_roots,
                }
            )
        elif root_mode == "sharded-root":
            eid_to_class = {e.eid: e.entity_class for e in entities}
            by_class: dict[str, list[Datom]] = defaultdict(list)
            class_bounds: dict[str, list[int]] = {}
            for d in datoms:
                c = eid_to_class[d.e]
                by_class[c].append(d)
            shards: dict[str, CidLink] = {}
            for cname in sorted(by_class):
                c_datoms = by_class[cname]
                eids_in_c = [d.e for d in c_datoms]
                class_bounds[cname] = [min(eids_in_c), max(eids_in_c)]
                sub_cid = store.put_cbor(
                    {
                        "kind": "index-shard",
                        "class": cname,
                        "indexes": build_index_roots(c_datoms),
                    }
                )
                shards[cname] = CidLink(sub_cid, ":cid/data-root")
            root_cid = store.put_cbor(
                {
                    "format": "kotoba.layout.ordered-index/v1",
                    "schema": "kotoba/oac/v1",
                    "tree_kind": tree_kind,
                    "index_policy": index_policy,
                    "root_mode": "sharded-root",
                    "page_size": page_size,
                    "comparator": profile.comparator,
                    "bounds": profile.bounds,
                    "shards": shards,
                    "shard_bounds": class_bounds,
                }
            )
        else:
            raise ValueError(f"unknown root_mode {root_mode}")
        return cls(store, root_cid, tree_kind, index_policy, page_size, root_mode, profile)

    def _index_roots_for(self, index_name: str, target_eid: int | None = None, *, verify: bool = True) -> list[str]:
        manifest = self.store.get_cbor(self.root_cid, verify=verify)
        if manifest["root_mode"] == "single-root":
            link = manifest["indexes"].get(index_name)
            return [link.cid] if link is not None else []
        out: list[str] = []
        bounds = manifest["shard_bounds"]
        for cname in sorted(manifest["shards"]):
            lo, hi = bounds[cname]
            if target_eid is not None and not (lo <= target_eid <= hi):
                continue
            sub = self.store.get_cbor(manifest["shards"][cname].cid, verify=verify)
            link = sub["indexes"].get(index_name)
            if link is not None:
                out.append(link.cid)
        return out

    def point_lookup(self, eid: int, *, verify: bool = True) -> tuple[EntityRecord, list[tuple[str, int]]] | None:
        ek = encode_eid_key(eid)
        lo = f"{ek}|"
        hi = f"{ek}}}"  # '}' (0x7d) > '|' (0x7c)
        fields: dict[str, Any] = {}
        edges: list[tuple[str, int]] = []
        tx_epoch = 1
        for root in self._index_roots_for("EAVT", target_eid=eid, verify=verify):
            for _, val in ordered_tree_scan_range(self.store, root, lo, hi, profile=self.profile, verify=verify):
                d = cbor_val_to_datom(val)
                if d.e != eid:
                    continue
                if d.v_type == "Ref":
                    edges.append((d.a, d.v))
                else:
                    fields[d.a] = d.v
                    tx_epoch = d.tx
        if not fields:
            return None
        ent = EntityRecord(
            eid=eid,
            entity_class=fields[":kotoba/entity-class"],
            name=fields[":kotoba/name"],
            domain=fields[":kotoba/domain"],
            rel_path=fields[":kotoba/rel-path"],
            byte_size=fields[":kotoba/byte-size"],
            line_count=fields[":kotoba/line-count"],
            symbol_count=fields[":kotoba/symbol-count"],
            export_count=fields[":kotoba/export-count"],
            comment_ratio=fields[":kotoba/comment-ratio"],
            is_pure_form=fields[":kotoba/is-pure-form"],
            has_exports=fields[":kotoba/has-exports"],
            source_cid=fields[":kotoba/source-cid"],
            tx_epoch=tx_epoch,
        )
        edges.sort()
        return ent, edges

    def project_columns(self, *, verify: bool = True) -> list[tuple[int, str, int, ExactF64, bool, str]]:
        by_eid: dict[int, dict[str, Any]] = defaultdict(dict)
        wanted = {":kotoba/name", ":kotoba/byte-size", ":kotoba/comment-ratio", ":kotoba/is-pure-form", ":kotoba/source-cid"}
        for root in self._index_roots_for("EAVT", verify=verify):
            for _, val in ordered_tree_scan_range(self.store, root, "", "\uffff", profile=self.profile, verify=verify):
                d = cbor_val_to_datom(val)
                if d.a in wanted:
                    by_eid[d.e][d.a] = d.v
        out: list[tuple[int, str, int, ExactF64, bool, str]] = []
        for eid in sorted(by_eid):
            f = by_eid[eid]
            out.append((eid, f[":kotoba/name"], f[":kotoba/byte-size"], f[":kotoba/comment-ratio"], f[":kotoba/is-pure-form"], f[":kotoba/source-cid"].cid))
        return out

    def range_scan_byte_size(self, lo: int, hi: int, *, verify: bool = True) -> list[tuple[int, int]]:
        """Half-open range [lo, hi) served directly from ordered AVET index."""
        ak = escape_lex_str(":kotoba/byte-size")
        k_lo = f"{ak}|{encode_i64_key(lo)}|"
        k_hi = f"{ak}|{encode_i64_key(hi)}|"
        out: list[tuple[int, int]] = []
        for root in self._index_roots_for("AVET", verify=verify):
            for _, val in ordered_tree_scan_range(self.store, root, k_lo, k_hi, profile=self.profile, verify=verify):
                d = cbor_val_to_datom(val)
                out.append((d.v, d.e))
        out.sort()
        return out

    def traverse_2hop(self, start_eid: int, rel_kind: str = ":kotoba/requires", *, verify: bool = True) -> list[int]:
        ak = escape_lex_str(rel_kind)

        def _out_edges(eid: int) -> list[int]:
            ek = encode_eid_key(eid)
            lo = f"{ek}|{ak}|"
            hi = f"{ek}|{ak}}}"
            targets: list[int] = []
            for root in self._index_roots_for("EAVT", target_eid=eid, verify=verify):
                for _, val in ordered_tree_scan_range(self.store, root, lo, hi, profile=self.profile, verify=verify):
                    d = cbor_val_to_datom(val)
                    targets.append(d.v)
            return targets

        hop1 = _out_edges(start_eid)
        reached: set[int] = set(hop1)
        for mid in hop1:
            for dst in _out_edges(mid):
                if dst != start_eid:
                    reached.add(dst)
        return sorted(reached)

    def delta_sync_to(self, newer: "KotobaseOrderedIndexLayout") -> tuple[int, int]:
        """Compute exact structural delta-sync (blocks, bytes) from self -> newer."""
        old_m = decode_dag_cbor(self.store.blocks[self.root_cid])
        new_m = decode_dag_cbor(self.store.blocks[newer.root_cid])
        if self.root_cid == newer.root_cid:
            return 0, 0
        total_blocks = 1  # new root manifest
        total_bytes = len(self.store.blocks[newer.root_cid])
        if old_m["root_mode"] == "single-root":
            for idx_name, link in new_m["indexes"].items():
                old_link = old_m["indexes"].get(idx_name)
                b, by = ordered_tree_diff(self.store, old_link.cid if old_link else None, link.cid)
                total_blocks += b
                total_bytes += by
        else:
            for cname, slink in new_m["shards"].items():
                old_slink = old_m["shards"].get(cname)
                if old_slink and old_slink.cid == slink.cid:
                    continue
                total_blocks += 1
                total_bytes += len(self.store.blocks[slink.cid])
                new_sub = decode_dag_cbor(self.store.blocks[slink.cid])
                old_sub = decode_dag_cbor(self.store.blocks[old_slink.cid]) if old_slink else {"indexes": {}}
                for idx_name, link in new_sub["indexes"].items():
                    old_link = old_sub["indexes"].get(idx_name)
                    b, by = ordered_tree_diff(self.store, old_link.cid if old_link else None, link.cid)
                    total_blocks += b
                    total_bytes += by
        return total_blocks, total_bytes

    def update_entities(
        self,
        old_entities: Sequence[EntityRecord],
        new_entities: Sequence[EntityRecord],
        edges: Sequence[EdgeRecord],
        updated_eids: set[int],
    ) -> "KotobaseOrderedIndexLayout":
        if self.tree_kind == "prolly":
            return KotobaseOrderedIndexLayout.build(
                self.store,
                new_entities,
                edges,
                tree_kind=self.tree_kind,
                index_policy=self.index_policy,
                page_size=self.page_size,
                root_mode=self.root_mode,
                profile=self.profile,
            )

        # Incremental O(log_P N) Merkle B+ Tree mutation (fair hot-update comparison!)
        old_sub = [e for e in old_entities if e.eid in updated_eids]
        new_sub = [e for e in new_entities if e.eid in updated_eids]
        old_datoms = entities_and_edges_to_datoms(old_sub, [])
        new_datoms = entities_and_edges_to_datoms(new_sub, [])

        def _index_filter(idx_name: str, d: Datom) -> bool:
            if idx_name == "EAVT":
                return True
            if idx_name == "AEVT":
                return self.index_policy == "full-4"
            if idx_name == "AVET":
                return True if self.index_policy == "full-4" else (d.a in SELECTIVE_AVET_ATTRS)
            if idx_name == "VAET":
                return (d.v_type in ("Ref", "Link")) if self.index_policy == "full-4" else (d.a in REF_ATTRS)
            return False

        def _mutate_index_map(
            idx_map: dict[str, CidLink],
            old_ds: Sequence[Datom],
            new_ds: Sequence[Datom],
        ) -> dict[str, CidLink]:
            out_map: dict[str, CidLink] = {}
            for idx_name, link in idx_map.items():
                rem_keys = sorted(make_index_key(idx_name, d) for d in old_ds if _index_filter(idx_name, d))
                add_items = sorted(
                    (make_index_key(idx_name, d), datom_to_cbor_val(d))
                    for d in new_ds
                    if _index_filter(idx_name, d)
                )
                if not rem_keys and not add_items:
                    out_map[idx_name] = link
                    continue
                new_root = apply_merkle_bplus_mutations(
                    self.store, link.cid, rem_keys, add_items, page_size=self.page_size
                )
                if new_root is not None:
                    out_map[idx_name] = CidLink(new_root, ":cid/data-root")
            return out_map

        old_m = decode_dag_cbor(self.store.blocks[self.root_cid])
        if old_m["root_mode"] == "single-root":
            new_indexes = _mutate_index_map(old_m["indexes"], old_datoms, new_datoms)
            new_root_cid = self.store.put_cbor({**old_m, "indexes": new_indexes})
        else:
            old_by_c: dict[str, list[Datom]] = defaultdict(list)
            new_by_c: dict[str, list[Datom]] = defaultdict(list)
            eid_c = {e.eid: e.entity_class for e in new_entities}
            for d in old_datoms:
                old_by_c[eid_c[d.e]].append(d)
            for d in new_datoms:
                new_by_c[eid_c[d.e]].append(d)
            new_shards = dict(old_m["shards"])
            for cname in sorted(set(old_by_c) | set(new_by_c)):
                sub = decode_dag_cbor(self.store.blocks[old_m["shards"][cname].cid])
                new_sub_idx = _mutate_index_map(sub["indexes"], old_by_c.get(cname, []), new_by_c.get(cname, []))
                sub_cid = self.store.put_cbor({**sub, "indexes": new_sub_idx})
                new_shards[cname] = CidLink(sub_cid, ":cid/data-root")
            new_root_cid = self.store.put_cbor({**old_m, "shards": new_shards})
        return KotobaseOrderedIndexLayout(
            self.store, new_root_cid, self.tree_kind, self.index_policy, self.page_size, self.root_mode, self.profile
        )


# ── Layout 5: Physical Packing (:block-per-object vs CARv2 Write-Locality Pack) ─


class BlockPerObjectDiskStore:
    """Physical :block-per-object filesystem store (one verified file per CID)."""

    def __init__(self, root_dir: Path):
        self.root_dir = root_dir
        self.root_dir.mkdir(parents=True, exist_ok=True)
        self.bytes_read = 0
        self.read_calls = 0

    def _path_for(self, cid: str) -> Path:
        return self.root_dir / cid[1:3] / f"{cid}.blk"

    def write_all(self, blocks: Sequence[tuple[str, bytes]]) -> int:
        total = 0
        for cid, raw in blocks:
            p = self._path_for(cid)
            p.parent.mkdir(parents=True, exist_ok=True)
            p.write_bytes(raw)
            total += len(raw)
        return total

    def get_block(self, cid: str, *, verify: bool = True) -> bytes:
        p = self._path_for(cid)
        raw = p.read_bytes()
        self.bytes_read += len(raw)
        self.read_calls += 1
        if verify:
            verify_block(cid, raw)
        return raw


def write_carv2_locality_pack(
    out_path: Path,
    roots: Sequence[str],
    ordered_blocks: Sequence[tuple[str, bytes]],
) -> tuple[int, dict[str, tuple[int, int]]]:
    """Write a CARv2 pack with MultihashIndexSorted (0x0401) in write-locality order.

    Returns (archive_size_bytes, {cid: (file_offset, frame_length)}).
    """
    archive_bytes, entries, _, _ = pack_carv2(roots, ordered_blocks, include_index=True)
    out_path.parent.mkdir(parents=True, exist_ok=True)
    out_path.write_bytes(archive_bytes)
    spans = {e.cid: (e.file_offset, e.frame_length) for e in entries}
    return len(archive_bytes), spans


def apply_entity_updates(
    entities: Sequence[EntityRecord],
    target_eids: Sequence[int],
    *,
    delta_bytes: int = 128,
    new_tx: int = 2,
) -> list[EntityRecord]:
    """Deterministically produce an updated logical dataset (incrementing byte_size & tx_epoch)."""
    target_set = set(target_eids)
    out: list[EntityRecord] = []
    for e in entities:
        if e.eid in target_set:
            new_bs = e.byte_size + delta_bytes
            new_payload = f"kotoba/oac/v1|updated|{e.eid}|{new_bs}|tx{new_tx}".encode("utf-8")
            new_cid, _ = encode_raw_block(new_payload)
            out.append(
                replace(
                    e,
                    byte_size=new_bs,
                    line_count=e.line_count + 4,
                    tx_epoch=new_tx,
                    source_cid=CidLink(new_cid, ":cid/source-form"),
                )
            )
        else:
            out.append(e)
    return out
