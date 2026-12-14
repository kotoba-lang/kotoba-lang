#!/usr/bin/env python3
"""Strict IPLD DAG-CBOR, CIDv1, and CARv2 (MultihashIndexSorted 0x0401) codec.

Zero external dependencies (Python 3 stdlib only). Matches:
- lang/pure-form.ipldsch (strict DAG-CBOR, tag 42 links, exact 8-byte IEEE-754 f64)
- lang/compat/ipld/car.kotoba, car/v2.kotoba, car/index.kotoba (CARv2 data-offset=51,
  MultihashIndexSorted 0x0401, CIDv1-only with fail-closed CIDv0 refusal)
"""
from __future__ import annotations

import base64
import hashlib
import math
import os
import struct
from dataclasses import dataclass
from typing import Any, Iterable, Sequence

# Multicodec constants
CODEC_RAW = 0x55
CODEC_DAG_CBOR = 0x71
MH_SHA2_256 = 0x12
SHA2_256_LEN = 32
CARV2_INDEX_MULTIHASH_SORTED = 0x0401

CARV2_PRAGMA = bytes([0x0A, 0xA1, 0x67, 0x76, 0x65, 0x72, 0x73, 0x69, 0x6F, 0x6E, 0x02])
CARV2_HEADER_LEN = 40
CARV2_DATA_OFFSET = len(CARV2_PRAGMA) + CARV2_HEADER_LEN  # 51

_B32_ALPHABET = "abcdefghijklmnopqrstuvwxyz234567"
_B32_TRANS_ENC = str.maketrans("ABCDEFGHIJKLMNOPQRSTUVWXYZ234567", _B32_ALPHABET)
_B32_TRANS_DEC = str.maketrans(_B32_ALPHABET, "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567")


class IpldError(ValueError):
    """Structured IPLD / CAR refusal error."""

    def __init__(self, code: str, message: str):
        super().__init__(f"{code}: {message}")
        self.code = code
        self.message = message


@dataclass(frozen=True, order=True)
class CidLink:
    """Typed IPLD CIDv1 link (encoded as CBOR tag 42 with leading 0x00 byte)."""

    cid: str
    kind: str = ":cid/value"

    def to_bytes(self) -> bytes:
        return cid_to_bytes(self.cid)


@dataclass(frozen=True)
class ExactF64:
    """Exact 8-byte big-endian IEEE-754 binary64 per lang/pure-form.ipldsch."""

    raw8: bytes

    @classmethod
    def from_float(cls, value: float) -> "ExactF64":
        if not math.isfinite(value):
            raise IpldError(":ipld/non-finite-f64", f"non-finite f64 refused: {value!r}")
        # Canonicalize -0.0 to +0.0 if needed? Keep exact IEEE-754 bit pattern.
        return cls(struct.pack(">d", value))

    def to_float(self) -> float:
        return struct.unpack(">d", self.raw8)[0]

    def hex(self) -> str:
        return self.raw8.hex()


# ── Unsigned varint (LEB128) ────────────────────────────────────────────────


def encode_uvarint(n: int) -> bytes:
    if n < 0:
        raise IpldError(":varint/negative", f"negative varint: {n}")
    out = bytearray()
    while True:
        b = n & 0x7F
        n >>= 7
        if n:
            out.append(b | 0x80)
        else:
            out.append(b)
            return bytes(out)


def decode_uvarint(buf: bytes | memoryview, offset: int = 0) -> tuple[int, int]:
    shift = 0
    val = 0
    pos = offset
    end = len(buf)
    groups = 0
    while pos < end and groups < 9:
        b = buf[pos]
        pos += 1
        val |= (b & 0x7F) << shift
        if (b & 0x80) == 0:
            return val, pos
        shift += 7
        groups += 1
    raise IpldError(":varint/truncated", f"truncated or oversized varint at {offset}")


# ── CIDv1 (base32-lower 'b', sha2-256) ──────────────────────────────────────


def base32_lower_encode(raw: bytes) -> str:
    return base64.b32encode(raw).decode("ascii").rstrip("=").translate(_B32_TRANS_ENC)


def base32_lower_decode(text: str) -> bytes:
    up = text.translate(_B32_TRANS_DEC)
    pad = (-len(up)) % 8
    return base64.b32decode(up + ("=" * pad), casefold=False)


def make_cid_v1(codec: int, payload: bytes) -> tuple[str, bytes]:
    digest = hashlib.sha256(payload).digest()
    raw = bytes([0x01, codec, MH_SHA2_256, SHA2_256_LEN]) + digest
    return "b" + base32_lower_encode(raw), raw


def cid_to_bytes(cid: str) -> bytes:
    if not cid:
        raise IpldError(":cid/empty", "empty CID")
    if cid.startswith("Qm") and len(cid) == 46:
        raise IpldError(":car/cidv0-rejected", f"CIDv0 refused: {cid}")
    if not cid.startswith("b"):
        raise IpldError(":cid/unsupported-multibase", f"unsupported multibase: {cid[:8]}")
    raw = base32_lower_decode(cid[1:])
    if len(raw) < 4 or raw[0] != 0x01:
        raise IpldError(":cid/unsupported-version", f"expected CIDv1: {cid}")
    return raw


def parse_cid_bytes(buf: bytes | memoryview, offset: int = 0) -> tuple[str, int, int, bytes, int]:
    """Parse binary CIDv1 at offset. Returns (cid_str, codec, mh_code, digest, next_offset)."""
    if offset >= len(buf):
        raise IpldError(":car/truncated", f"unexpected EOF reading CID at {offset}")
    if buf[offset] == MH_SHA2_256:
        raise IpldError(":car/cidv0-rejected", f"CIDv0 block refused at offset {offset}")
    ver, pos = decode_uvarint(buf, offset)
    if ver != 1:
        raise IpldError(":car/cid-version", f"unsupported CID version {ver} at {offset}")
    codec, pos = decode_uvarint(buf, pos)
    mh_code, pos = decode_uvarint(buf, pos)
    dlen, pos = decode_uvarint(buf, pos)
    end = pos + dlen
    if end > len(buf):
        raise IpldError(":car/truncated", f"CID digest overrun at {offset}")
    digest = bytes(buf[pos:end])
    raw = bytes(buf[offset:end])
    cid_str = "b" + base32_lower_encode(raw)
    return cid_str, codec, mh_code, digest, end


def verify_block(cid: str, payload: bytes) -> None:
    """Fail-closed SHA-256 content verification against CIDv1."""
    raw = cid_to_bytes(cid)
    _, _, mh_code, expected_digest, end = parse_cid_bytes(raw, 0)
    if end != len(raw):
        raise IpldError(":cid/trailing-bytes", f"trailing bytes in CID {cid}")
    if mh_code != MH_SHA2_256:
        raise IpldError(":unsupported-multihash", f"unsupported multihash 0x{mh_code:x}")
    actual = hashlib.sha256(payload).digest()
    if actual != expected_digest:
        raise IpldError(":block/cid-mismatch", f"digest mismatch for {cid}")


# ── Strict DAG-CBOR encoder & decoder ───────────────────────────────────────


def _cbor_head(major: int, val: int) -> bytes:
    m = major << 5
    if val < 24:
        return bytes([m | val])
    if val < 0x100:
        return bytes([m | 24, val])
    if val < 0x10000:
        return struct.pack(">BH", m | 25, val)
    if val < 0x100000000:
        return struct.pack(">BI", m | 26, val)
    return struct.pack(">BQ", m | 27, val)


def encode_dag_cbor(value: Any) -> bytes:
    """Encode Python value to strict canonical IPLD DAG-CBOR bytes."""
    buf = bytearray()
    _encode_into(value, buf)
    return bytes(buf)


def _encode_into(v: Any, out: bytearray) -> None:
    if v is None:
        out.append(0xF6)
    elif isinstance(v, bool):
        out.append(0xF5 if v else 0xF4)
    elif isinstance(v, int):
        if v >= 0:
            if v > 0xFFFFFFFFFFFFFFFF:
                raise IpldError(":cbor/int-range", f"unsigned int overflow: {v}")
            out.extend(_cbor_head(0, v))
        else:
            neg = -1 - v
            if neg > 0xFFFFFFFFFFFFFFFF:
                raise IpldError(":cbor/int-range", f"negative int overflow: {v}")
            out.extend(_cbor_head(1, neg))
    elif isinstance(v, float):
        if not math.isfinite(v):
            raise IpldError(":cbor/non-finite-float", f"DAG-CBOR forbids NaN/Inf: {v!r}")
        out.append(0xFB)
        out.extend(struct.pack(">d", v))
    elif isinstance(v, ExactF64):
        # Pure-form f64 tagged map {"f64": <8-byte big-endian IEEE-754>}
        out.extend(_cbor_head(5, 1))
        out.extend(b"\x63f64")
        out.extend(_cbor_head(2, 8))
        out.extend(v.raw8)
    elif isinstance(v, (bytes, bytearray, memoryview)):
        b = bytes(v)
        out.extend(_cbor_head(2, len(b)))
        out.extend(b)
    elif isinstance(v, str):
        b = v.encode("utf-8")
        out.extend(_cbor_head(3, len(b)))
        out.extend(b)
    elif isinstance(v, CidLink):
        # IPLD DAG-CBOR tag 42: 0xd8 0x2a + bytes(0x00 || raw_cid_bytes)
        payload = b"\x00" + v.to_bytes()
        out.extend(b"\xd8\x2a")
        out.extend(_cbor_head(2, len(payload)))
        out.extend(payload)
    elif isinstance(v, (list, tuple)):
        out.extend(_cbor_head(4, len(v)))
        for item in v:
            _encode_into(item, out)
    elif isinstance(v, dict):
        # DAG-CBOR map keys MUST be strings, sorted by (len(encoded_key), encoded_key)
        encoded_items: list[tuple[bytes, Any]] = []
        for k, val in v.items():
            if not isinstance(k, str):
                raise IpldError(":cbor/non-string-key", f"DAG-CBOR map key must be str: {k!r}")
            kb = k.encode("utf-8")
            ek = _cbor_head(3, len(kb)) + kb
            encoded_items.append((ek, val))
        encoded_items.sort(key=lambda pair: (len(pair[0]), pair[0]))
        out.extend(_cbor_head(5, len(encoded_items)))
        for ek, val in encoded_items:
            out.extend(ek)
            _encode_into(val, out)
    else:
        raise IpldError(":cbor/unsupported-type", f"unsupported DAG-CBOR type: {type(v).__name__}")


def decode_dag_cbor(data: bytes | memoryview) -> Any:
    """Decode strict DAG-CBOR bytes."""
    mv = memoryview(data)
    val, pos = _decode_at(mv, 0)
    if pos != len(mv):
        raise IpldError(":cbor/trailing-bytes", f"trailing bytes at {pos}/{len(mv)}")
    return val


def _read_arg(mv: memoryview, pos: int, ai: int) -> tuple[int, int]:
    if ai < 24:
        return ai, pos
    if ai == 24:
        return mv[pos], pos + 1
    if ai == 25:
        return struct.unpack_from(">H", mv, pos)[0], pos + 2
    if ai == 26:
        return struct.unpack_from(">I", mv, pos)[0], pos + 4
    if ai == 27:
        return struct.unpack_from(">Q", mv, pos)[0], pos + 8
    raise IpldError(":cbor/non-canonical-ai", f"unsupported additional info {ai}")


def _decode_at(mv: memoryview, pos: int) -> tuple[Any, int]:
    if pos >= len(mv):
        raise IpldError(":cbor/truncated", f"unexpected EOF at {pos}")
    ib = mv[pos]
    pos += 1
    major = ib >> 5
    ai = ib & 0x1F
    if major == 0:
        return _read_arg(mv, pos, ai)
    if major == 1:
        n, pos = _read_arg(mv, pos, ai)
        return -1 - n, pos
    if major == 2:
        n, pos = _read_arg(mv, pos, ai)
        return bytes(mv[pos : pos + n]), pos + n
    if major == 3:
        n, pos = _read_arg(mv, pos, ai)
        return bytes(mv[pos : pos + n]).decode("utf-8"), pos + n
    if major == 4:
        n, pos = _read_arg(mv, pos, ai)
        arr = []
        for _ in range(n):
            item, pos = _decode_at(mv, pos)
            arr.append(item)
        return arr, pos
    if major == 5:
        n, pos = _read_arg(mv, pos, ai)
        m: dict[str, Any] = {}
        for _ in range(n):
            k, pos = _decode_at(mv, pos)
            if not isinstance(k, str):
                raise IpldError(":cbor/non-string-key", f"decoded non-string key: {k!r}")
            v, pos = _decode_at(mv, pos)
            m[k] = v
        if len(m) == 1 and "f64" in m and isinstance(m["f64"], bytes) and len(m["f64"]) == 8:
            return ExactF64(m["f64"]), pos
        return m, pos
    if major == 6:
        tag, pos = _read_arg(mv, pos, ai)
        if tag != 42:
            raise IpldError(":cbor/unsupported-tag", f"DAG-CBOR only permits tag 42, got {tag}")
        raw_tagged, pos = _decode_at(mv, pos)
        if not isinstance(raw_tagged, bytes) or len(raw_tagged) < 2 or raw_tagged[0] != 0x00:
            raise IpldError(":cbor/invalid-tag42", "tag 42 payload must start with 0x00 multibase prefix")
        cid_str, _, _, _, end = parse_cid_bytes(raw_tagged, 1)
        if end != len(raw_tagged):
            raise IpldError(":cbor/invalid-tag42", "trailing bytes in tag 42 CID")
        return CidLink(cid_str), pos
    if major == 7:
        if ai == 20:
            return False, pos
        if ai == 21:
            return True, pos
        if ai == 22:
            return None, pos
        if ai == 27:
            f = struct.unpack_from(">d", mv, pos)[0]
            if not math.isfinite(f):
                raise IpldError(":cbor/non-finite-float", "NaN/Inf refused")
            return f, pos + 8
        raise IpldError(":cbor/unsupported-simple", f"unsupported simple/float ai={ai}")
    raise IpldError(":cbor/invalid-major", f"invalid major type {major}")


def encode_dag_cbor_block(value: Any) -> tuple[str, bytes]:
    raw = encode_dag_cbor(value)
    cid, _ = make_cid_v1(CODEC_DAG_CBOR, raw)
    return cid, raw


def encode_raw_block(raw: bytes) -> tuple[str, bytes]:
    cid, _ = make_cid_v1(CODEC_RAW, raw)
    return cid, raw


# ── CARv2 with MultihashIndexSorted (0x0401) ────────────────────────────────


@dataclass(frozen=True)
class CarV2Entry:
    cid: str
    payload_offset: int
    file_offset: int
    frame_length: int
    block_offset: int
    block_length: int


def encode_multihash_index_sorted(entries: Sequence[tuple[str, int]]) -> bytes:
    """Encode CARv2 MultihashIndexSorted (multicodec 0x0401) matching lang/compat/ipld/car/index.kotoba."""
    by_code: dict[int, list[tuple[bytes, int]]] = {}
    for cid, payload_offset in entries:
        raw = cid_to_bytes(cid)
        _, _, mh_code, digest, _ = parse_cid_bytes(raw, 0)
        if mh_code != MH_SHA2_256:
            raise IpldError(":carv2/blake3-index-forbidden", f"non-sha256 multihash 0x{mh_code:x} in 0x0401 index")
        by_code.setdefault(mh_code, []).append((digest, payload_offset))

    out = bytearray()
    out.extend(encode_uvarint(CARV2_INDEX_MULTIHASH_SORTED))
    out.extend(struct.pack("<I", len(by_code)))
    for code in sorted(by_code):
        recs = by_code[code]
        by_width: dict[int, list[tuple[bytes, int]]] = {}
        for digest, offset in recs:
            by_width.setdefault(len(digest) + 8, []).append((digest, offset))
        out.extend(struct.pack("<QI", code, len(by_width)))
        for width in sorted(by_width):
            ws = sorted(by_width[width], key=lambda item: item[0])
            out.extend(struct.pack("<IQ", width, width * len(ws)))
            for digest, offset in ws:
                out.extend(digest)
                out.extend(struct.pack("<Q", offset))
    return bytes(out)


def pack_carv2(
    roots: Sequence[str],
    blocks: Sequence[tuple[str, bytes]],
    *,
    include_index: bool = True,
) -> tuple[bytes, list[CarV2Entry], int, int]:
    """Pack blocks in caller-chosen write-locality order into a CARv2 archive.

    Returns (archive_bytes, entries, data_size, index_offset).
    """
    hdr_cbor = encode_dag_cbor({"roots": [CidLink(r) for r in roots], "version": 1})
    hdr_framed = encode_uvarint(len(hdr_cbor)) + hdr_cbor

    v1_parts = [hdr_framed]
    payload_pos = len(hdr_framed)
    entries: list[CarV2Entry] = []

    for cid, payload in blocks:
        cid_raw = cid_to_bytes(cid)
        frame_body_len = len(cid_raw) + len(payload)
        varint_prefix = encode_uvarint(frame_body_len)
        frame_len = len(varint_prefix) + frame_body_len
        v1_parts.append(varint_prefix)
        v1_parts.append(cid_raw)
        v1_parts.append(payload)
        entries.append(
            CarV2Entry(
                cid=cid,
                payload_offset=payload_pos,
                file_offset=CARV2_DATA_OFFSET + payload_pos,
                frame_length=frame_len,
                block_offset=CARV2_DATA_OFFSET + payload_pos + len(varint_prefix) + len(cid_raw),
                block_length=len(payload),
            )
        )
        payload_pos += frame_len

    v1_bytes = b"".join(v1_parts)
    data_size = len(v1_bytes)
    index_offset = (CARV2_DATA_OFFSET + data_size) if include_index else 0
    header = (
        bytes(16)  # characteristics = 0
        + struct.pack("<QQQ", CARV2_DATA_OFFSET, data_size, index_offset)
    )
    parts = [CARV2_PRAGMA, header, v1_bytes]
    if include_index:
        idx_bytes = encode_multihash_index_sorted([(e.cid, e.payload_offset) for e in entries])
        parts.append(idx_bytes)
    return b"".join(parts), entries, data_size, index_offset


class CarV2Reader:
    """Indexed CARv2 reader supporting pread single-block and contiguous range reads with CID verification."""

    def __init__(self, path: str):
        self.path = path
        self.fd = os.open(path, os.O_RDONLY)
        self.file_size = os.fstat(self.fd).st_size
        head = os.pread(self.fd, CARV2_DATA_OFFSET, 0)
        if len(head) < CARV2_DATA_OFFSET or head[: len(CARV2_PRAGMA)] != CARV2_PRAGMA:
            os.close(self.fd)
            raise IpldError(":car/not-carv2", f"invalid CARv2 header in {path}")
        self.characteristics = head[11:27]
        self.data_offset, self.data_size, self.index_offset = struct.unpack_from("<QQQ", head, 27)
        self.bytes_read = CARV2_DATA_OFFSET
        self.read_calls = 1
        self._sorted_digests: bytes = b""
        self._record_width: int = 40
        self._record_count: int = 0
        if self.index_offset > 0:
            self._load_index()

    def _load_index(self) -> None:
        idx_len = self.file_size - self.index_offset
        idx = os.pread(self.fd, idx_len, self.index_offset)
        self.bytes_read += len(idx)
        self.read_calls += 1
        codec, pos = decode_uvarint(idx, 0)
        if codec != CARV2_INDEX_MULTIHASH_SORTED:
            raise IpldError(":car/unsupported-index", f"expected 0x0401, got 0x{codec:x}")
        (n_codes,) = struct.unpack_from("<I", idx, pos)
        pos += 4
        if n_codes != 1:
            raise IpldError(":car/unsupported-index", f"expected 1 multihash group, got {n_codes}")
        mh_code, n_widths = struct.unpack_from("<QI", idx, pos)
        pos += 12
        if mh_code != MH_SHA2_256 or n_widths != 1:
            raise IpldError(":car/unsupported-index", f"unexpected mh_code=0x{mh_code:x} widths={n_widths}")
        width, run_len = struct.unpack_from("<IQ", idx, pos)
        pos += 12
        if width != 40 or pos + run_len > len(idx):
            raise IpldError(":car/index-overruns-buffer", f"invalid width={width} run_len={run_len}")
        self._record_width = width
        self._record_count = run_len // width
        self._sorted_digests = idx[pos : pos + run_len]

    def locate_payload_offset(self, cid: str) -> int | None:
        raw = cid_to_bytes(cid)
        _, _, mh_code, target_digest, _ = parse_cid_bytes(raw, 0)
        if mh_code != MH_SHA2_256:
            raise IpldError(":unsupported-multihash", f"unsupported multihash 0x{mh_code:x}")
        lo = 0
        hi = self._record_count - 1
        buf = self._sorted_digests
        w = self._record_width
        while lo <= hi:
            mid = (lo + hi) >> 1
            off = mid * w
            d = buf[off : off + 32]
            if d == target_digest:
                return struct.unpack_from("<Q", buf, off + 32)[0]
            if d < target_digest:
                lo = mid + 1
            else:
                hi = mid - 1
        return None

    def get_block(self, cid: str, *, verify: bool = True) -> bytes:
        payload_off = self.locate_payload_offset(cid)
        if payload_off is None:
            raise IpldError(":block/missing", f"CID not in CARv2 index: {cid}")
        file_off = self.data_offset + payload_off
        # Read varint + CID header probe first, or bounded initial read (most blocks <= 64 KiB)
        probe = os.pread(self.fd, min(65536, self.data_offset + self.data_size - file_off), file_off)
        self.bytes_read += len(probe)
        self.read_calls += 1
        frame_len, body_start = decode_uvarint(probe, 0)
        total_needed = body_start + frame_len
        if len(probe) < total_needed:
            rest = os.pread(self.fd, total_needed - len(probe), file_off + len(probe))
            self.bytes_read += len(rest)
            self.read_calls += 1
            frame = probe + rest
        else:
            frame = probe[:total_needed]
        got_cid, _, _, _, data_start = parse_cid_bytes(frame, body_start)
        if got_cid != cid:
            raise IpldError(":block/cid-mismatch", f"frame CID {got_cid} != requested {cid}")
        block = frame[data_start:total_needed]
        if verify:
            verify_block(cid, block)
        return block

    def read_contiguous_range(self, start_file_off: int, length: int, *, verify: bool = True) -> dict[str, bytes]:
        """Read a contiguous write-locality span of CAR frames in ONE pread syscall and verify every block."""
        buf = os.pread(self.fd, length, start_file_off)
        self.bytes_read += len(buf)
        self.read_calls += 1
        mv = memoryview(buf)
        pos = 0
        end = len(mv)
        out: dict[str, bytes] = {}
        while pos < end:
            frame_len, body_start = decode_uvarint(mv, pos)
            frame_end = body_start + frame_len
            if frame_end > end:
                raise IpldError(":car/truncated", f"frame extends past range end {frame_end} > {end}")
            cid, _, _, _, data_start = parse_cid_bytes(mv, body_start)
            payload = bytes(mv[data_start:frame_end])
            if verify:
                verify_block(cid, payload)
            out[cid] = payload
            pos = frame_end
        return out

    def close(self) -> None:
        if self.fd >= 0:
            os.close(self.fd)
            self.fd = -1

    def __enter__(self) -> "CarV2Reader":
        return self

    def __exit__(self, *args: Any) -> None:
        self.close()
