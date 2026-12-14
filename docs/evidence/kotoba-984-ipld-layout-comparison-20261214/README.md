# KOTOBA-984 — Kotoba / Kotobase / Yataverse IPLD Layout & Schema Optimization Real-Data Comparison (2026-12-14)

- **Tracking**: `KOTOBA-984` · Related: `KOTOBA-985` (`lang/ontology-as-code.kotoba`, PR #945), `AWAI-535`, `JUN-1421` (`ADR-0050`), `JUN-1661`
- **Companion ADR Candidate**: [`docs/adr/ADR-kotoba-ipld-layout-and-schema-optimization.md`](../../adr/ADR-kotoba-ipld-layout-and-schema-optimization.md)
- **Machine-Readable Outputs**:
  - Full benchmark telemetry: [`results.json`](results.json)
  - Compact EDN summary: [`results.edn`](results.edn)
  - Automated equivalence, determinism & negative-control proofs: [`equivalence-proof.json`](equivalence-proof.json)
- **Reproducible Harness (zero external dependencies, Python 3 stdlib only)**:
  - [`ipld_codec.py`](ipld_codec.py) — strict RFC 8949 / IPLD DAG-CBOR (tag 42 links, exact 8-byte IEEE-754 `f64`), CIDv1 (`sha2-256`), CARv2 (`MultihashIndexSorted` `0x0401`, `data-offset = 51`)
  - [`corpus_extractor.py`](corpus_extractor.py) — real-repo corpus extractor + degree profiler + deterministic `synthetic-scaled-16384` generator
  - [`layouts.py`](layouts.py) — Row DAG, Column DAG (Arrow/Parquet binary buffers + zone maps), Paged CSR (+ Handle-hydrated view), Merkle B+ Tree (incremental `O(log_P N)` update) & Prolly Tree (content-defined chunking matching `lang/compat/prolly_tree/core.kotoba`), Full-4 vs Selective Datom indexing, `:block-per-object` vs CARv2 write-locality packing
  - [`verify_equivalence.py`](verify_equivalence.py) — automated equivalence, determinism, history-independence, and fail-closed negative controls
  - [`run_benchmark.py`](run_benchmark.py) — end-to-end benchmark runner

> **Qualification & Scope Boundary (per `AWAI-535`)**: Every measurement below is a **record-only hosted local observation** executed on a single-threaded Python 3.15.0 stdlib harness on macOS ARM64. It is **not** Amu selfhost/native runtime qualification, an Android/Awai OS VM benchmark, or a production SLO. Real-repository measurements (`real-repo-kotoba-lang`) and 16k+ scale measurements (`synthetic-scaled-16384`) are kept strictly separate in every table.

---

## 1. Host Environment & Methodology

| Field | Observed Value |
|---|---|
| Measured At (UTC) | `2026-12-14T12:58:59Z` |
| Repository Git HEAD | `a8722ba3069aaf3a6b93c853082bd8722103a052` |
| Host Hardware | `MacBookPro18,4` (`Apple M1 Max`, 10 logical CPUs, 32 GiB RAM) |
| OS / Runtime | macOS `26.4` (`25E246`, Darwin `25.4.0`), Python `3.15.0` (`python3 -I`) |
| Storage Volume | Extreme SSD (APFS) for on-disk `:block-per-object` vs CARv2 trials |
| Warmup / Iterations | Real-repo sweeps: `warmup=2, iters=11` (projections/range scans: `warmup=1, iters=5`); `synthetic-scaled-16384`: `warmup=1, iters=5`; CARv2 disk packing: `warmup=2, iters=11` (cold-handle & full hydration: `warmup=1, iters=7`) |
| Cold vs Warm Caveat | In-memory layout benchmarks execute full SHA-256 CID verification on every block read (except the explicitly labeled Paged CSR Handle-hydrated execution view, which verifies once at hydrate). On-disk CARv2 `cold-handle` runs open a fresh file descriptor and re-read the CARv2 header + `0x0401` index per sample without privileged macOS `purge` (OS page cache may still assist). |

### Reproduction Commands

```sh
python3 -I docs/evidence/kotoba-984-ipld-layout-comparison-20261214/verify_equivalence.py
python3 -I docs/evidence/kotoba-984-ipld-layout-comparison-20261214/run_benchmark.py
```

---

## 2. Deliverable 1 — Real-Data Workload & Degree Distribution Profile

### 2.1 Corpus Provenance & Shape (Real vs `synthetic-scaled`)

The real corpus (`real-repo-kotoba-lang`) is extracted directly from `kotoba-lang/kotoba-lang@a8722ba3069aaf3a6b93c853082bd8722103a052`: all `.kotoba` modules under `lang/compat/` and `native/`, all `kotoba/oac/v1` declarations in `lang/ontology-as-code.kotoba` and `lang/ontology-as-code-examples.kotoba`, and all top-level `lang/*.edn` authority documents. Every entity strictly separates its logical Entity ID (`eid: I64`) from its immutable source block CID (`:cid/source-form`, CIDv1 `raw`/`sha2-256`).

The scale corpus (`synthetic-scaled-16384`, deterministic seed `98420261214`) samples attributes, out-degrees, and preferential hub targets from the real corpus's empirical distributions to measure 16k+ scale behavior separately.

| Metric | `real-repo-kotoba-lang` (`real-repository`) | `synthetic-scaled-16384` (`synthetic-scaled`) |
|---|---:|---:|
| Entities (Nodes) | **2,746** | **16,384** |
| Directed Edges | **5,838** | **34,744** |
| Logical Datoms `[e a v tx added]` | **38,790** | **231,352** |
| Avg Datoms / Entity | **14.126** | **14.121** |
| Unique Domains | **201** | **201** |
| Class Breakdown | `CompatModule`: 2,546 · `OntologyDeclaration`: 122 · `EdnAuthority`: 68 · `NativeModule`: 10 | `CompatModule`: 15,276 · `OntologyDeclaration`: 708 · `EdnAuthority`: 340 · `NativeModule`: 60 |
| Edge Kind Breakdown | `:kotoba/requires`: 5,450 · `:kotoba/declares-ref`: 306 · `:kotoba/references-authority`: 82 | `:kotoba/requires`: 32,559 · `:kotoba/declares-ref`: 1,777 · `:kotoba/references-authority`: 408 |
| Datom Value Types | `I64`: 10,984 · `String`: 10,984 · `Ref`: 5,838 · `Bool`: 5,492 · `F64`: 2,746 · `Link`: 2,746 | `I64`: 65,536 · `String`: 65,536 · `Ref`: 34,744 · `Bool`: 32,768 · `F64`: 16,384 · `Link`: 16,384 |

### 2.2 Degree Distribution & Singleton Counterpart Profile

| Degree Metric | `real-repo-kotoba-lang` (In / Out) | `synthetic-scaled-16384` (In / Out) |
|---|---:|---:|
| `min` | `0` / `0` | `0` / `0` |
| `p25` | `0.0` / `1.0` | `0.0` / `1.0` |
| `median (p50)` | **`1.0` / `1.0`** | **`1.0` / `1.0`** |
| `p75` | `2.0` / `3.0` | `2.0` / `3.0` |
| `p95` | **`6.0` / `6.0`** | **`7.0` / `6.0`** |
| `p99` | `15.55` / `12.0` | `17.0` / `12.0` |
| `max` | **`460` / `32`** | **`429` / `32`** |
| `mean` | `2.126` / `2.126` | `2.121` / `2.121` |
| Isolated Nodes (`in=0, out=0`) | `165` (`6.01%`) | `1,001` (`6.11%`) |
| Singleton In-Degree Ratio (of referenced nodes) | **`48.64%`** (`821` nodes) | **`44.57%`** (`4,458` nodes) |
| Singleton Out-Degree Ratio (of referencing nodes) | **`37.95%`** (`820` nodes) | **`37.88%`** (`4,884` nodes) |
| Singleton Counterpart Edge Ratio (`in_deg(dst) == 1`) | **`14.06%`** | **`12.83%`** |

**Observed Workload Operation Mix** (95% read / 5% write ontology, dependency-resolution, and OSDK query mix):
- Point entity lookup (`eid -> entity`): **35%**
- 2-hop dependency traversal (`:kotoba/requires`): **25%**
- Columnar attribute projection (6 fields): **20%**
- Ordered range scan (`:kotoba/byte-size` half-open `[lo, hi)`, ~10% selectivity): **15%**
- Single-record & batch revision updates: **5%**

**Structural takeaway**: Almost half of all referenced repository modules (`48.64%`) have `in-degree = 1`, while core stdlib hubs reach `in-degree = 460`. Per-object block addressing and full-4-index datom duplication amplify storage and update overhead across this sparse tail.

---

## 3. Deliverable 2 — Equivalence, Determinism & Fail-Closed Proofs

All **9** automated verification checks in [`equivalence-proof.json`](equivalence-proof.json) passed (`all_passed: true`):

| Check | Result | Scope Verified |
|---|---|---|
| Point lookup equivalence | **PASS** | 100 random real-repo entities verified identical across Row DAG, Column DAG, Paged CSR, Merkle B+, and Prolly Tree (including exact `F64` raw 8-byte IEEE-754 patterns and CIDv1 links) |
| Half-open `[lo, hi)` range scan equivalence | **PASS** | 20 ranges with `hi` set to an exact existing `byte_size` value (proving `key == hi` is strictly excluded across all 5 layouts per `kotobase.storage.ordered-map`) |
| 2-hop dependency traversal equivalence | **PASS** | 50 root modules across all 5 layouts + Paged CSR Handle-hydrated execution view |
| Full column projection equivalence | **PASS** | All 2,746 real-repo entities projected identically across all 5 layouts |
| Exact `I64` (> `±2^53`) & `F64` bit preservation | **PASS** | `I64` values `9007199255975559` and `-9007199262395313` plus exact `F64` `0x3fc2492492492492` and `-0.0` (`0x8000000000000000`) round-tripped & sorted identically across all 5 layouts |
| Post-64-record batch update equivalence | **PASS** | All 5 layouts return identical point lookups and range scans after mutating 64 entities |
| Deterministic manifest CID reproducibility | **PASS** | All 10 `(layout × root_mode)` combinations produced byte-identical manifest CIDs across repeated builds with randomly shuffled entity & edge insertion orders |
| Prolly history-independence vs Merkle B+ history-dependence | **PASS** | Two replicas inserting 400 keys in different orders converged to identical Prolly root `bafyreict4d64gmmt6j33twjd5edmjckp65kxzrbd26tiyqwjhjqhuo3pom`, while incremental Merkle B+ produced two distinct roots (`bafyreifi2ojc...` vs `bafyreigxhzje...`) with identical logical rows |
| Fail-closed negative controls (5/5) | **PASS** | `:opaque-unordered` range scan -> `:kotobase.storage/opaque-unordered-range-refused`; 1-bit block corruption -> `:block/cid-mismatch`; CARv2 1-bit corruption -> `:block/cid-mismatch`; CIDv0 -> `:car/cidv0-rejected`; CID-kind conflation (`:cid/source-form` in `:cid/definition-v2` slot) -> `:oac/cid-kind-conflation` |

---

## 4. Deliverable 3 — Same-Schema Physical Layout & Page-Size Sweep (32 / 128 / 512)

### 4.1 Real Repository Corpus (`real-repo-kotoba-lang`, 2,746 nodes, 38,790 datoms) — Single-Root

| Layout | Page Size | Base Blocks | Base Size | Point Lookup 32× p50 / p95 (ms) | Blks/Lookup | 2-Hop Trav 16× p50 (ms) | Full Proj p50 (ms) / Read | Range 10% p50 (ms) / Read | 1-Rec Update New Blks / Size | 64-Rec Delta-Sync Blks / Size |
|---|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| `row-dag` | 32 | 87 | 948.5 KB | 33.00 / 33.47 | 2.0 | 43.83 | 46.27 / 948.5 KB | 45.71 / 948.5 KB | 2 / 17.0 KB | 43 / 466.0 KB |
| `column-dag` | 32 | 1,062 | 526.1 KB | 24.57 / 25.34 | 17.0 | 29.22 | 14.21 / 300.9 KB | 5.40 / 115.5 KB | 6 / 12.0 KB | 205 / 119.4 KB |
| `paged-csr` | 32 | 259 | 934.6 KB | 57.57 / 58.72 | 3.0 | 21.85 (`21.35` Handle) | 38.31 / 811.2 KB | 37.79 / 811.2 KB | 2 / 28.7 KB | 43 / 404.4 KB |
| `merkle-bplus` (sel) | 32 | 1,713 | 5,204.4 KB | **13.10 / 13.75** | 5.6 | 15.82 | 164.13 / 3,945.1 KB | **1.28 / 31.6 KB** | 118* / 240.0 KB* | 353 / 844.5 KB |
| `prolly-tree` (sel) | 32 | 1,713 | 5,203.9 KB | 21.83 / 25.58 | 5.4 | 21.25 | 190.61 / 3,942.0 KB | 1.48 / 34.1 KB | **13 / 57.3 KB** | 261 / 1,144.9 KB |
| `row-dag` | **128** | 23 | 942.4 KB | 72.90 / 75.34 | 2.0 | 100.29 | 47.45 / 942.4 KB | 46.34 / 942.4 KB | 2 / 44.7 KB | 21 / 881.8 KB |
| `column-dag` | **128** | 302 | **489.6 KB** | **17.14 / 17.62** | 17.0 | 9.40 | **10.05 / 243.3 KB** | 1.61 / 62.6 KB | 6 / **10.8 KB** | 101 / **168.1 KB** |
| `paged-csr` | **128** | 67 | 917.2 KB | 69.31 / 70.20 | 3.0 | **5.88 (`5.54` Handle)** | 38.50 / 795.3 KB | 38.22 / 795.3 KB | 2 / 42.8 KB | 21 / 743.6 KB |
| `merkle-bplus` (sel) | **128** | 422 | 5,052.1 KB | 26.49 / 27.04 | 4.1 | 38.78 | 161.39 / 3,832.2 KB | **1.56 / 39.0 KB** | 85* / 706.8 KB* | 151 / 1,564.2 KB |
| `prolly-tree` (sel) | **128** | 406 | 5,050.5 KB | 38.61 / 39.62 | 4.1 | 48.86 | 164.31 / 3,829.3 KB | 1.81 / 48.3 KB | **8 / 88.2 KB** | **126 / 2,031.2 KB** |
| `row-dag` | 512 | 7 | 940.9 KB | 256.31 / 261.47 | 2.0 | 370.03 | 47.76 / 940.9 KB | 47.03 / 940.9 KB | 2 / 175.0 KB | 7 / 940.9 KB |
| `column-dag` | 512 | 89 | 506.1 KB | 38.30 / 39.09 | 17.0 | 4.61 | **7.57 / 228.9 KB** | **0.55 / 48.3 KB** | 6 / 31.5 KB | 31 / 166.3 KB |
| `paged-csr` | 512 | 19 | 912.9 KB | 211.78 / 218.35 | 3.0 | **2.08 (`1.59` Handle)** | 37.17 / 791.4 KB | 36.41 / 791.4 KB | 2 / 151.7 KB | 7 / 791.4 KB |
| `merkle-bplus` (sel) | 512 | 109 | 5,015.3 KB | 56.69 / 58.02 | 3.0 | 77.15 | 157.34 / 3,804.7 KB | 1.64 / 45.4 KB | 61* / 1,679.0 KB* | 68 / 2,927.0 KB |
| `prolly-tree` (sel) | 512 | 123 | 5,017.0 KB | 102.55 / 138.62 | 3.0 | 135.30 | 160.76 / 3,806.6 KB | 1.62 / 43.4 KB | 7 / 395.8 KB | 53 / 3,280.4 KB |

*\*Note on Merkle B+ `New Blks`*: Sequential per-datom incremental mutations create intermediate pre-GC blocks (`85` intermediate blocks at `ps=128` for 1 entity's 12 datoms, while final `delta_sync_blocks` between `v1` and `v2` is only `8` blocks). This empirically quantifies why Merkle B+ requires a hot in-memory write buffer (novelty batching) before flushing CIDs.

### 4.2 Scale Sweep (`synthetic-scaled-16384`, 16,384 nodes, 231,352 datoms — Explicitly Synthetic-Scaled)

| Layout | Page Size | Root Mode | Base Blocks | Base Size | Point Lookup 32× p50 / p95 (ms) | 2-Hop Trav 16× p50 (ms) | Full Proj p50 (ms) / Read | Range 10% p50 (ms) / Read | 1-Rec New Blks / Size | 64-Rec Delta-Sync Blks / Size |
|---|---:|---|---:|---:|---:|---:|---:|---:|---:|---:|
| `row-dag` | 32 | single-root | 513 | 5.65 MB | 109.49 / 116.64 | 218.41 | 279.51 / 5.65 MB | 271.67 / 5.65 MB | 2 / 49.1 KB | 57 / 672.0 KB |
| `column-dag` | 32 | single-root | 6,166 | 3.16 MB | 118.54 / 119.32 | 230.87 | 85.95 / 1.92 MB | 32.38 / 689.1 KB | 6 / 58.0 KB | 258 / 198.3 KB |
| `paged-csr` | 32 | single-root | 1,537 | 5.57 MB | 276.32 / 295.59 | 131.64 (`130.74` H) | 232.47 / 4.85 MB | 229.01 / 4.85 MB | 2 / 123.9 KB | 57 / 645.4 KB |
| `merkle-bplus` (sel) | 32 | single-root | 10,176 | 30.94 MB | **13.77 / 14.41** | **25.57** | 1,273.10 / 23.24 MB | **6.33 / 152.0 KB** | 124* / 288.0 KB* | 552 / 1,344.1 KB |
| `prolly-tree` (sel) | 32 | single-root | 10,439 | 30.96 MB | 20.99 / 21.06 | 41.68 | 1,310.87 / 23.26 MB | 6.79 / 162.0 KB | **14 / 72.8 KB** | 422 / 2,003.4 KB |
| `row-dag` | 128 | single-root | 129 | 5.62 MB | 91.10 / 91.76 | 182.34 | 279.40 / 5.62 MB | 270.49 / 5.62 MB | 2 / 53.6 KB | 49 / 2,178.8 KB |
| `column-dag` | 128 | single-root | 1,711 | **2.92 MB** | 41.04 / 42.85 | 62.01 | **56.65 / 1.59 MB** | 9.09 / 369.8 KB | 6 / **22.3 KB** | 238 / **408.4 KB** |
| `paged-csr` | 128 | single-root | 385 | 5.47 MB | 120.51 / 122.09 | **33.77 (`32.73` H)** | 227.13 / 4.76 MB | 220.91 / 4.76 MB | 2 / 66.7 KB | 49 / 1,844.3 KB |
| `merkle-bplus` (sel) | 128 | single-root | 2,489 | 30.04 MB | **31.23 / 32.88** | 60.18 | 1,256.53 / 22.58 MB | **6.90 / 165.4 KB** | 93* / 792.9 KB* | 315 / 3,284.0 KB |
| `prolly-tree` (sel) | 128 | single-root | 2,571 | 30.05 MB | 46.19 / 47.05 | 91.05 | 1,310.14 / 22.59 MB | 7.12 / 173.9 KB | **12 / 213.8 KB** | **245 / 4,426.4 KB** |
| `row-dag` | 512 | single-root | 33 | 5.61 MB | 284.69 / 326.26 | 601.82 | 294.97 / 5.61 MB | 289.53 / 5.61 MB | 2 / 178.0 KB | 27 / 4,667.6 KB |
| `column-dag` | 512 | single-root | 456 | 2.96 MB | 46.92 / 47.36 | 18.88 | **50.14 / 1.50 MB** | **3.49 / 284.6 KB** | 6 / 34.4 KB | 131 / 803.9 KB |
| `paged-csr` | 512 | single-root | 97 | 5.44 MB | 238.39 / 239.82 | **9.03 (`8.12` H)** | 229.10 / 4.74 MB | 220.45 / 4.74 MB | 2 / 158.2 KB | 27 / 3,935.3 KB |
| `merkle-bplus` (sel) | 512 | single-root | 620 | 29.83 MB | 98.87 / 133.05 | 196.84 | 1,242.08 / 22.42 MB | 7.04 / 183.6 KB | 61* / 2,681.7 KB* | 156 / 7,236.9 KB |
| `prolly-tree` (sel) | 512 | single-root | 636 | 29.83 MB | 135.08 / 135.72 | 273.52 | 1,317.29 / 22.42 MB | 10.75 / 307.0 KB | 9 / 395.7 KB | 133 / 9,176.2 KB |
| `column-dag` | 128 | **sharded-root** | 1,711 | **2.88 MB** | 42.29 / 43.43 | 63.53 | 54.40 / 1.59 MB | 9.76 / 356.5 KB | 7 / **9.1 KB** | 241 / 404.8 KB |
| `prolly-tree` (sel) | 128 | **sharded-root** | 2,592 | 30.05 MB | 123.13 / 127.61 | 211.95 | 1,289.22 / 22.59 MB | 8.51 / 216.9 KB | **9 / 88.7 KB** | 248 / 4,386.5 KB |

### 4.3 Root-Splitting Tradeoff (`single-root` vs `sharded-root`)

- On `real-repo-kotoba-lang` (where entity classes occupy contiguous non-overlapping EID ranges), `sharded-root` adds only `1.0` extra shard-manifest hop (`+1` block/lookup) while isolating single-class updates.
- On `synthetic-scaled-16384` (where class EIDs interleave across shards), `sharded-root` cuts 1-record update rewrite bytes **2.45×** on Column DAG (`22.3 KB -> 9.1 KB`) and **2.41×** on Prolly Tree (`213.8 KB -> 88.7 KB`), **but** unrouted point lookups without a class key fan out across all 4 class shards (`4.2 -> 13.8` blocks/lookup on Prolly, raising lookup p50 from `46.2 ms -> 123.1 ms`).
- **Measured rule**: Adopt type-partitioned `sharded-root` **only** when entity IDs carry a disjoint class prefix or query callers route by `(class, eid)`; otherwise default to `single-root`.

---

## 5. Selective Indexing vs Full-4-Index Write Amplification (`page_size = 128`)

Comparing **Full-4-Index** (`EAVT` + `AEVT` + `AVET` + `VAET`) against **Selective Indexing** (`EAVT` baseline + declared `AVET` on `[:kotoba/byte-size :kotoba/domain :kotoba/name]` + `VAET` on ref attributes only):

| Corpus | Tree | Policy | Base Blocks | Base Size | 1-Rec New Blks / Size | 1-Rec Delta Blks | 64-Rec Delta-Sync Blks / Size | Reduction vs Full-4 |
|---|---|---|---:|---:|---:|---:|---:|---|
| `real-repo-kotoba-lang` | `prolly` | `full-4` | 999 | 12.16 MB | 38 / 766.9 KB | 38 | 501 / 8,155.3 KB | baseline |
| `real-repo-kotoba-lang` | `prolly` | **`selective`** | **406** | **4.93 MB** | **8 / 88.2 KB** | **8** | **126 / 1,946.3 KB** | **2.47× smaller · 8.70× less 1-rec bytes · 4.19× less 64-rec delta** |
| `real-repo-kotoba-lang` | `merkle-bplus` | `full-4` | 994 | 12.16 MB | 223* / 1,831.6 KB* | 42 | 643 / 7,712.6 KB | baseline |
| `real-repo-kotoba-lang` | `merkle-bplus` | **`selective`** | **422** | **4.93 MB** | **85* / 706.8 KB*** | **8** | **141 / 1,477.1 KB** | **2.47× smaller · 5.25× fewer 1-rec delta blks · 5.22× less 64-rec delta** |
| `synthetic-scaled-16384` | `prolly` | `full-4` | 5,998 | 73.33 MB | 59 / 1,097.7 KB | 59 | 1,267 / 26,546.4 KB | baseline |
| `synthetic-scaled-16384` | `prolly` | **`selective`** | **2,571** | **30.05 MB** | **12 / 213.8 KB** | **12** | **239 / 4,170.2 KB** | **2.44× smaller · 5.13× less 1-rec bytes · 6.37× less 64-rec delta** |
| `synthetic-scaled-16384` | `merkle-bplus` | `full-4` | 5,878 | 73.32 MB | 231* / 2,049.9 KB* | 68 | 1,643 / 20,059.7 KB | baseline |
| `synthetic-scaled-16384` | `merkle-bplus` | **`selective`** | **2,489** | **30.04 MB** | **93* / 792.9 KB*** | **14** | **304 / 3,151.9 KB** | **2.44× smaller · 4.86× fewer 1-rec delta blks · 6.36× less 64-rec delta** |

---

## 6. Physical Packing on Extreme SSD: `:block-per-object` vs Write-Locality CARv2 (`0x0401`)

All read trials perform **mandatory SHA-256 CID verification** on every block read.

| Metric | `real-repo-kotoba-lang` (406 blocks, 5.17 MB raw) | `synthetic-scaled-16384` (2,571 blocks, 31.51 MB raw) |
|---|---:|---:|
| CARv2 Archive Size (`0x0401` overhead) | `5,203,657 B` (**+0.62%**) | `31,714,112 B` (**+0.64%**) |
| Write All Blocks: `:block-per-object` vs CARv2 Pack | `67.59 ms` vs **`7.86 ms`** (**8.60× faster**) | `340.47 ms` vs **`52.41 ms`** (**6.50× faster**) |
| **64-Block Chain / Novelty Hydration**: `:block-per-object` (64 syscalls) | `1.711 ms` p50 / `1.776 ms` p95 | `1.708 ms` p50 / `1.762 ms` p95 |
| **64-Block Chain / Novelty Hydration**: CARv2 Single Range (1 syscall, warm) | **`0.646 ms`** p50 / `0.672 ms` p95 (**2.65×**) | **`0.646 ms`** p50 / `0.652 ms` p95 (**2.64×**) |
| **64-Block Chain / Novelty Hydration**: CARv2 Cold Handle (open + index + 1 range) | **`0.671 ms`** p50 / `0.727 ms` p95 | **`0.690 ms`** p50 / `0.705 ms` p95 |
| **Random 100 Indexed Lookups**: `:block-per-object` vs CARv2 `0x0401` `pread` | `2.781 ms` vs **`1.790 ms`** p50 (**1.55×**) | `3.054 ms` vs **`1.919 ms`** p50 (**1.59×**) |
| **Full Snapshot Hydration**: `:block-per-object` vs CARv2 Single Range | `11.395 ms` (406 syscalls) vs **`4.810 ms`** (1 syscall, **2.37×**) | `80.490 ms` (2,571 syscalls) vs **`33.884 ms`** (1 syscall, **2.38×**) |

---

## 7. Summary of Decision-Driving Findings for ADR Candidate

1. **No single physical layout wins every operation** — each layer of the Kotoba stack has a distinct measured optimum over the **same `kotoba/oac/v1` logical schema**:
   - **Amu execution view**: **Paged CSR (`page_size = 512`, Handle-hydrated)** delivers `2.08 ms` (`1.59 ms` Handle) 2-hop traversal on real corpus and `9.03 ms` (`8.12 ms` Handle) on 16k — up to **178× faster** than Row DAG.
   - **Kotobase persistence & sync**: **Selective Datom Indexing (`EAVT` + declared `AVET` + ref `VAET`)** at **`page_size = 128`** cuts storage **2.44–2.47×** and 64-record delta-sync **4.19–6.37×** vs full-4-index. Use buffered **Merkle B+ / novelty** for hot writes & fast lookups (`1.36–1.48×` faster lookup than Prolly), and **Prolly Tree** for canonical history-independent cross-replica sync.
   - **Yataverse distribution & OSDK/SQL (`snapshot/v2`)**: **Column DAG (`page_size = 128–512`, Arrow/Parquet-aligned buffers + zone maps)** cuts footprint **1.92× vs Row DAG / 10.3× vs Datom indexes** and accelerates full projection **16.3–23.1×** while serving zone-map-pruned range scans in `0.55–1.61 ms` (real) / `3.49–9.09 ms` (16k).
   - **Transport & cold/warm hydration**: **Write-locality CARv2 Pack (`MultihashIndexSorted` `0x0401`)** costs only **+0.62–0.64%** archive overhead while accelerating 64-block chain hydration **2.64–2.65×** (`64 -> 1` read syscall) and full snapshot hydration **2.37–2.38×** on local SSD (with far larger round-trip savings over HTTP/R2 Range).
