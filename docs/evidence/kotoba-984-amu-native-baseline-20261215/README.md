# KOTOBA-984 / AWAI-535 — Amu Native ARM64 Bridge Benchmark Baseline (2026-12-15)

- **Tracking**: `KOTOBA-984` · `AWAI-535` · `AWAI-4435` · `ADR-0050` (§4 #1)
- **Hosted Comparison Baseline**: [`docs/evidence/kotoba-984-ipld-layout-comparison-20261214/`](../kotoba-984-ipld-layout-comparison-20261214/) (PR #947)
- **Companion ADR**: [`docs/adr/ADR-kotoba-ipld-layout-and-schema-optimization.md`](../../adr/ADR-kotoba-ipld-layout-and-schema-optimization.md)
- **Native Sources**:
  - [`native/src/kotoba/lang/snapshot_v2_bridge.kotoba`](../../../native/src/kotoba/lang/snapshot_v2_bridge.kotoba)
  - [`native/src/kotoba/lang/snapshot_v2_bridge_blake3.kotoba`](../../../native/src/kotoba/lang/snapshot_v2_bridge_blake3.kotoba)
  - [`native/src/kotoba/lang/snapshot_v2_bridge_cli.kotoba`](../../../native/src/kotoba/lang/snapshot_v2_bridge_cli.kotoba)
  - [`native/test/kotoba/lang/snapshot_v2_bridge_test.kotoba`](../../../native/test/kotoba/lang/snapshot_v2_bridge_test.kotoba)
- **Machine-Readable Outputs & Reproducible Runner**:
  - Raw + summary telemetry: [`results.json`](results.json)
  - Zero-dependency Python 3 runner: [`run_native_baseline.py`](run_native_baseline.py)

> **Qualification & Scope Boundary (`record-only` per `AWAI-535`)**: Every latency, throughput, and byte measurement below is a **`record-only`** local macOS ARM64 observation of a standalone Mach-O binary compiled by the pinned Amu selfhost compiler (`kotoba-lang/amu@82e894909ccab6c6ef1226c19035c3ae4b5ac3a1`, `amu-command` runtime profile). It is **not** an Android/Awai OS VM benchmark, a certified speed ranking, or a production SLO.

---

## 1. Host Environment, Pinned Compiler & Standalone Binary

| Field | Observed Value |
|---|---|
| Qualification Label | **`record-only`** (`AWAI-535`) |
| Measured At (UTC) | `2026-12-14T18:06:00Z` |
| Repository Base Git HEAD | `dffdea6149505d58b31f0e1c94ebd1d8b872e4ba` |
| Host Hardware | `MacBookPro18,4` (`Apple M1 Max`, 10 logical CPUs, 32.0 GiB RAM) |
| Host OS / Python Reference | `macOS-26.4-arm64-arm-64bit-Mach-O` · Python `3.15.0` (`python3 -I`) |
| Pinned Amu Selfhost Compiler | `kotoba-lang/amu@82e894909ccab6c6ef1226c19035c3ae4b5ac3a1` (`amu-cli.macho` SHA-256 `deecbca942e01cfc85ee7e7be39b442e4a806dcafdcd33e0b069c519a797b5c8`) |
| Runtime Profile | `amu-command` (capabilities `[:cli/args :io/write :fs/app-data :fs/app-data-bytes]`) |
| Compiled ARM64 Binary Path (Extreme SSD) | `/Volumes/Extreme SSD/261201-development/tmp/kotoba-native-track2/snapshot-v2-bridge-cli` |
| Compiled ARM64 Binary Size / SHA-256 | `527,136 B` (`514.8 KiB`) · `61906b0a702ed8505f4a8ae73ebc1971be74fc1be14dc7d288267cd38c5c9584` |
| Native Compile Time | `2,467.27 ms` |
| Warmup / Iterations | `warmup = 2`, `iters = 11` per trial |
| Methodology | **E2E File IPC** measures a full subprocess spawn + capability-scoped FD 3 FS2 raw binary read/write (`--file req.bin res.bin`). **In-Process Native** uses differential batching `(T(N+1) - T(1)) / N` on the exact same binary (`--file req.bin res.bin <N+1>`) to cancel fixed spawn + file-IPC overhead without modifying the dispatch path. |

### Reproduction Command

```sh
python3 -I docs/evidence/kotoba-984-amu-native-baseline-20261215/run_native_baseline.py
```

---

## 2. Golden Parity & Protocol Capabilities Verified

All golden equivalence vectors and PR #401 multi-hash / page-compression invariants were verified directly against the compiled ARM64 binary:

| Proof | Expected / Observed | Status |
|---|---|---|
| `describe` flags | `wasmRequired: false`, `supportsBlake3: true`, `supportsPageZstd: true`, `transports: ["cli-hex-arg", "framed-file-ipc"]`, `carv2IndexCodec: 1025`, `carv2DataOffset: 51` | **PASS** |
| Prolly 400-key canonical root (`k00000..k00399`, `targetChunk=32`) | `bafyreict4d64gmmt6j33twjd5edmjckp65kxzrbd26tiyqwjhjqhuo3pom` (`18` blocks) | **PASS** |
| Prolly 400-key 1-key mutation structural delta diff (`k00200`) | `deltaBlocks = 2`, `deltaBytes = 1,462 B` | **PASS** |
| PR #401 mixed SHA-256 + BLAKE3 CARv2 `0x0401` golden archive | `870 B` · Archive SHA-256 `1663465bf0e4454d35f857ece49df364324bc45ec5cc6c4a314878867ddda64b` · Archive BLAKE3 `935442b2839beb79c937fb79192487cf2f9bde02fc61840d6d26cc411d97bf2e` · Index SHA-256 `880581688409b15fc05f3d961503f1105825e4fe5e5ae86932e50fecbb713555` | **PASS** |
| Official BLAKE3 vectors (`0..4096 B`) + PR #401 BLAKE3 CIDv1s (`b1`, `b3`) | Exact hex & base32 CIDv1 match (`bafkr4iemlekvqnlmokjxf4ujno4f3pekuujiwpehugrm44nizidxeds4ru`, `bafkr4idad4zom5u7pus7xb3wxrm6zyqz72ndemab6c2zznmwqqhxahfxgm`) | **PASS** |
| `yataverse.snapshot-v2.compressed-page/v1` Zstd framing | 1/16 savings rule, RFC 8878 RLE decompression + SHA-256/BLAKE3 CID verify, fail-closed zip-bomb (`:snapshot-v2/decompressed-size-exceeded`), invalid magic (`:zstd/invalid-magic`), tamper (`:block/cid-mismatch`) | **PASS** |

---

## 3. Workload A — SHA-256 (`0x12`) vs BLAKE3 (`0x1e`) Block CIDv1 Verification

Pure Kotoba Amu native ARM64 scalar SHA-256 & BLAKE3 vs same-host Python `hashlib.sha256` (C OpenSSL with ARMv8 SHA-256 hardware acceleration) and pure-Python BLAKE3 (software scalar, zero C extensions):

| Block Size | Amu Native SHA-256 In-Proc p50 / p95 (ms) | Amu Native SHA-256 Throughput (MB/s) | Amu Native BLAKE3 In-Proc p50 / p95 (ms) | Amu Native BLAKE3 Throughput (MB/s) | Amu Native BLAKE3 E2E `--file` p50 (ms) | Pure-Python BLAKE3 p50 (ms / MB/s) | Python OpenSSL SHA-256 p50 (ms / MB/s) |
|---|---:|---:|---:|---:|---:|---:|---:|
| **1 KiB** (`1,024 B`) | `1.056 / 1.088` | `0.92` | `1.122 / 1.153` | `0.87` | `4.937` | `1.026` (`0.95`) | `0.0033` (`293.3`) |
| **16 KiB** (`16,384 B`) | `1.435 / 1.558` | `10.89` | `1.394 / 1.489` | **`11.21`** | `5.375` | `16.651` (`0.94`) | `0.0099` (`1,570.4`) |
| **64 KiB** (`65,536 B`) | `2.636 / 3.014` | `23.71` | **`2.370 / 2.545`** | **`26.38`** | `6.452` | `66.980` (`0.93`) | `0.0309` (`2,019.7`) |

**Observations**:
- At 64 KiB, pure Kotoba Amu native **BLAKE3 (`26.38 MB/s`) is 11.3% faster than pure Kotoba SHA-256 (`23.71 MB/s`)** and **28.3× faster than pure-Python scalar BLAKE3 (`0.93 MB/s`)**.
- Because pinned Amu `82e89490` compiles pure Kotoba scalar loops without AArch64 SHA2/NEON crypto intrinsics, OpenSSL's hardware-accelerated C `hashlib.sha256` remains ~76–85× faster at 64 KiB; this directly quantifies the ceiling for future Amu ARM64 crypto/SIMD intrinsic lowering.
- Fixed per-call CBOR-frame decode + CIDv1 base32 parsing adds ~1.0 ms to 1 KiB calls, amortizing cleanly across 16–64 KiB blocks.

---

## 4. Workload B — Prolly 400-Key Canonical Tree Build & Structural Delta Diff

Exact 400-key corpus (`k00000..k00399 -> 0..399`, `targetChunk = 32`, golden root `bafyreict4d64gmmt6j33twjd5edmjckp65kxzrbd26tiyqwjhjqhuo3pom`, 18 blocks) and 1-key mutation structural diff (`deltaBlocks = 2`, `deltaBytes = 1,462 B`):

| Operation | Req / Res Frame (B) | Amu Native In-Proc p50 / p95 (ms) | Amu Native E2E `--file` p50 / p95 (ms) | PR #947 Python Hosted p50 / p95 (ms) |
|---|---:|---:|---:|---:|
| `build_prolly_root` (400 keys, 18 blocks) | `4,222 / 6,630` | **`10.902 / 11.085`** | `15.516 / 16.330` | `0.818 / 0.833` |
| `diff_prolly_roots` (1-key mutation, 2 delta blks) | `8,296 / 228` | **`43.584 / 46.725`** | `48.735 / 49.090` | `0.528 / 0.530` |

**Observations**:
- `build_prolly_root` executes 400 scalar pure-Kotoba SHA-256 boundary hashes + 18 DAG-CBOR block assemblies + 18 SHA-256 CIDv1 hashes in `10.902 ms` natively (vs `0.818 ms` in Python with OpenSSL hardware SHA-256).
- `diff_prolly_roots` verifies all 20 visited blocks across both roots via pure-Kotoba SHA-256 and linear CBOR block-list scanning (`43.584 ms`); indexing the incoming block array by digest or adding an in-memory hash table will eliminate the linear scan overhead in future waves.

---

## 5. Workload C — CARv2 `0x0401` Multi-Hash Lookup & Snapshot/v2 Hydration

Measured on a **64-block (`136,228 B`) mixed SHA-256 + BLAKE3 CARv2 `0x0401` archive** and a **20-entity (`33,454 B`) `yataverse.ontology.snapshot/v2` CARv2 archive** (`manifestCid = bafyreiallsec37lwljitjuhgabtkczg6aowvp2wrqx66o24frx2xhfiobe`):

| Operation | Archive / Frame (B) | Amu Native In-Proc p50 / p95 (ms) | Amu Native E2E `--file` p50 / p95 (ms) | PR #947 Python Ref p50 (ms) |
|---|---:|---:|---:|---:|
| CARv2 `0x0401` 64-blk verified lookup (SHA-256 `0x12`) | `136,228` (`136,394 / 4,244`) | **`4.161 / 4.230`** | `8.895 / 9.185` | `0.011` (`pread` SHA-256 only) |
| CARv2 `0x0401` 64-blk verified lookup (BLAKE3 `0x1e`) | `136,228` (`136,394 / 4,244`) | **`4.218 / 4.536`** | `9.719 / 11.361` | N/A (PR #947 SHA-256 only) |
| `open_snapshot` (20-entity CARv2 + ADL v1 verify) | `33,454` (`33,542 / 759`) | **`11.311 / 11.833`** | `16.068 / 17.600` | — |
| `range_scan_i64` (20-entity CARv2 AVET `[-1e16, 0)`) | `33,454` (`33,587 / 91`) | **`21.543 / 22.699`** | `25.897 / 27.063` | — |
| `point_lookup` (20-entity CARv2 EAVT full entity) | `33,454` (`33,546 / 372`) | **`36.086 / 38.674`** | `43.721 / 61.306` | — |
| `encode_snapshot` (20 entities + 20 edges -> CARv2) | `33,454` (`6,238 / 34,207`) | **`320.210 / 329.160`** | `322.412 / 323.239` | — |

---

## 6. Workload D — Framed `yataverse.kotobase.bridge/v1` IPC Round-Trip Latency

| Transport Mode | Operation | Req / Res Size | E2E Round-Trip p50 / p95 (ms) | In-Process Dispatch p50 (ms) | Argv Limit |
|---|---|---:|---:|---:|---|
| `cli-hex-arg` (backward compat) | `describe` | `138 / 808` hex chars | **`5.222 / 6.571`** | — | OS `ARG_MAX` |
| `framed-file-ipc` (`--file` FD3 FS2) | `describe` | `69 / 404 B` raw | **`5.639 / 6.996`** | `1.779` | **None (up to 8 MiB FS2)** |
| `framed-file-ipc` (`--file` FD3 FS2) | `build_prolly_root` (400 keys) | `4,222 / 6,630 B` raw | **`15.516 / 16.330`** | `10.902` | **None** |
| `framed-file-ipc` (`--file` FD3 FS2) | `verify_block` (64 KiB BLAKE3) | `65,699 / 143 B` raw | **`6.452 / 7.767`** | `2.370` | **None** |

**IPC Takeaway**: Switching from `cli-hex-arg` to capability-scoped binary `--file` IPC (FD 3 `O_NOFOLLOW_ANY|O_RESOLVE_BENEATH`) adds only **`+0.42 ms`** on tiny frames while eliminating OS `ARG_MAX` limits and hex doubling, enabling 400-key Prolly trees and multi-hundred-KiB / multi-MiB CARv2 archives to cross the native bridge boundary cleanly with `wasmRequired: false`.
