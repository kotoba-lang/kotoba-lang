# ADR — Kotoba / Kotobase / Yataverse IPLD Physical Layout and Schema Optimization Boundary

- **Status**: Proposed (ADR Candidate — grounded in empirical `KOTOBA-984` measurements; not runtime qualification)
- **Date**: 2026-12-14
- **Issues**: `KOTOBA-984` (this decision), `KOTOBA-985` (`kotoba/oac/v1`, PR #945), `AWAI-535` (record-only benchmark policy), `JUN-1421` (`ADR-0050`), `JUN-1661` (Yataverse `snapshot/v2` handoff)
- **Empirical Evidence**: [`docs/evidence/kotoba-984-ipld-layout-comparison-20261214/README.md`](../evidence/kotoba-984-ipld-layout-comparison-20261214/README.md) ([`results.json`](../evidence/kotoba-984-ipld-layout-comparison-20261214/results.json), [`results.edn`](../evidence/kotoba-984-ipld-layout-comparison-20261214/results.edn), [`equivalence-proof.json`](../evidence/kotoba-984-ipld-layout-comparison-20261214/equivalence-proof.json))
- **Related Authorities & ADRs**:
  - [`docs/lang/ontology-as-code.md`](../lang/ontology-as-code.md) & [`lang/ontology-as-code.kotoba`](../../lang/ontology-as-code.kotoba) (`kotoba/oac/v1`)
  - [`lang/pure-form.ipldsch`](../../lang/pure-form.ipldsch) & [`lang/code-identity.edn`](../../lang/code-identity.edn) (`payload-v2` non-breaking invariant)
  - [`docs/lang/physical-model-and-ipld.md`](../lang/physical-model-and-ipld.md)
  - [`ADR-kotoba-cid-handle-cap-runtime.md`](ADR-kotoba-cid-handle-cap-runtime.md) (ValueCID / Handle / Capability separation)
  - [`ADR-native-execution-domains.md`](ADR-native-execution-domains.md)
  - [`ADR-kotoba-fs-and-disk-format.md`](ADR-kotoba-fs-and-disk-format.md) & [`docs/lang/kotoba-fs.md`](../lang/kotoba-fs.md) (CARv2 `0x0401`, Prolly Tree)
  - [`ADR-kotobase-security-access-control.md`](ADR-kotobase-security-access-control.md)
  - [`lang/compat/kotobase/storage/ordered_map.kotoba`](../../lang/compat/kotobase/storage/ordered_map.kotoba) (`:lexicographic-utf8`, `:half-open`, `:opaque-unordered`)
  - Downstream cross-references: Kotobase `ADR-2609060000` (IPQ / CARv2 selector boundary), Kotobase `ADR-2610101200` (persistence / commit evolution), Yataverse `ADR-0050` (`JUN-1421`, Kotobase ↔ Yataverse bridge & `snapshot/v2`)

---

## 1. Context

Kotoba spans three distinct execution and storage planes that all operate over the same content-addressed ontology and entity-graph data:

1. **Amu runtime execution plane** — hot graph traversal, typed collections, and numeric/columnar kernels over bounded run-local handles.
2. **Kotobase persistence & sync plane** — durable content-addressed Datom commits (`logical-commit`), ordered secondary indexes, incremental delta sync, and E2EE/capability-scoped queries.
3. **Yataverse distribution & OSDK/SQL plane** — read-heavy ontology snapshots (`yataverse.ontology.snapshot/v2`), OSDK typed projections (`.mts` / `.model.json`), and SQL/columnar analytics.

Before `KOTOBA-984`, physical IPLD choices (row vs columnar blocks, CSR adjacency pages, full 4-index vs selective Datom indexing, Merkle B+ vs Prolly trees, page/chunk budgets, root splitting, and `:block-per-object` vs CARv2 packing) were discussed qualitatively without a controlled same-logical-schema comparison on real Kotoba data.

### Real-Data Empirical Baseline (`kotoba-lang/kotoba-lang@a8722ba3`)

Extracting the real repository graph (`2,746` entities across `4` classes and `201` domains, `5,838` directed edges, `38,790` Datoms covering `I64`, `F64`, `String`, `Bool`, `Link`/CID, and `Ref`) and a degree-preserving `synthetic-scaled-16384` corpus (`16,384` entities, `34,744` edges, `231,352` Datoms, strictly separated) established four load-bearing facts (hosted Python 3.15.0 record-only measurements on Apple M1 Max / Extreme SSD):

1. **Heavy-tailed sparse graph**: `48.64%` of referenced nodes have `in-degree = 1` (median in/out degree `= 1`), while core hubs reach `in-degree = 460`.
2. **No single physical layout dominates all five operations**:
   - **Column DAG (`page_size = 128`)** is `1.92×` smaller than Row DAG and `10.31×` smaller than selective Datom indexes (`489.6 KB` vs `942.4 KB` vs `5,050.5 KB` real; `2.92 MB` vs `5.62 MB` vs `30.05 MB` at 16k) and accelerates full projection **`16.3×`** (real) to **`23.1×`** (16k) over Datom scans.
   - **Paged CSR (`page_size = 512`, Handle-hydrated)** executes 16 2-hop traversals in **`1.59 ms`** (real) / **`8.12 ms`** (16k) — up to **`178×`** faster than Row DAG (`370.0 ms`) and **`65×`** faster than Prolly (`135.3 ms`) at `page_size = 512`.
   - **Ordered Datom Indexes (`Merkle B+` / `Prolly` at `page_size = 32–128`)** deliver the fastest indexed point lookups (`13.1 ms` real / `13.8 ms` 16k at `ps=32`) and half-open `[lo, hi)` `AVET` range scans (`1.28–1.81 ms` real / `6.33–7.12 ms` 16k, reading only `31.6–173.9 KB` vs `5.62 MB` full scan).
3. **Selective indexing eliminates 4–8× write & sync amplification**: Dropping unqueried `AEVT` and restricting `AVET` to declared attributes + `VAET` to ref attributes shrinks base storage **`2.44–2.47×`**, 1-record Prolly update bytes **`5.13–8.70×`**, and 64-record delta-sync bytes **`4.19–6.37×`**.
4. **CARv2 write-locality packing (`MultihashIndexSorted 0x0401`) dominates `:block-per-object`**: For `+0.62–0.64%` archive overhead, CARv2 cuts 64-block sequential novelty/chain hydration **`2.64–2.65×`** (`64 -> 1` read syscall, full SHA-256 verified), speeds random 100-block indexed lookups **`1.55–1.59×`**, and cuts full snapshot hydration **`2.37–2.38×`** even on local NVMe SSD.

---

## 2. Decision

### 2.1 Logical Schema SSOT & Strict Identity Separation (Owner-Confirmed 2026-12-14)

1. **`kotoba/oac/v1` (`lang/ontology-as-code.kotoba` on `lang/pure-form.ipldsch`) is the single canonical logical schema SSOT.**
   - All three physical planes (Amu runtime views, Kotobase Datom persistence, Yataverse OSDK/SQL snapshots) are **deterministic projections** of the same `kotoba/oac/v1` logical dataset.
   - Every projection that collapses distinctions (e.g., flattening n-ary incidence roles into binary links, dropping historical branches, or materializing columnar tables) MUST carry an explicit `:loss-declaration` manifest per `docs/lang/ontology-as-code.md` §1.
2. **Logical Entity ID (`eid`) is strictly separate from immutable Content CID.**
   - Updating an entity advances its content/revision CID without mutating its logical `eid`.
   - Domain separation across CID kinds (`:cid/source-form`, `:cid/ontology`, `:cid/definition-v2`, `:cid/admission`, `:cid/value`, `:cid/data-root`) remains fail-closed (`:oac/cid-kind-conflation`).
   - **Zero `payload-v2` breaking changes**: `lang/code-identity.edn` and frozen vectors are completely untouched.
3. **Exact Type & Order Preservation Invariant**:
   - Every physical substrate MUST preserve exact `I64` (`-(2^63)..(2^63-1)`, never rounded through IEEE-754 double), bit-exact `F64` (8-byte big-endian IEEE-754), `String` (UTF-8), `Bool`, and `Link` (CIDv1 tag 42) semantics.
   - Every ordered range substrate MUST satisfy the 5-dimension `kotobase.storage.ordered-map` contract (`:comparator`, `:bounds :half-open` `[lo, hi)`, `:snapshot`, `:duplicates`, `:tombstones`).

---

### 2.2 Plane 1 — Amu Runtime Execution View

**Contract**: Amu runtime code NEVER traverses raw DAG-CBOR maps or re-hashes CIDs inside hot graph/numeric loops.

| Concern | Normative Rule | Measured Basis (`KOTOBA-984`) |
|---|---|---|
| **Identity vs Location** | Follow [`ADR-kotoba-cid-handle-cap-runtime.md`](ADR-kotoba-cid-handle-cap-runtime.md): verify `ValueCID` / `DataRoot` once at `hydrate(cid) -> Handle`, then index run-local contiguous memory via bounded integer handles. | Paged CSR `ps=512` Handle-hydrated 2-hop traversal: `1.59 ms` (real) / `8.12 ms` (16k), vs `135.3 ms` / `273.5 ms` Prolly CBOR traversal. |
| **Graph Execution Layout** | Use **Paged CSR** (`indptr: u32[]`, `targets: u32[]`, `rel_codes: u8[]`, plus optional reverse CSR) with default execution page budget **`512` source nodes** (`128` when fine-grained lazy paging over high-latency links dominates). | `ps=512` cuts 2-hop traversal latency `2.8–3.7×` vs `ps=128` (`5.88 -> 2.08 ms` real; `33.77 -> 9.03 ms` 16k) and `10–14×` vs `ps=32`. |
| **Bulk Numeric / Analytics Layout** | Use **Column DAG** contiguous typed buffers (`int64`, exact 8-byte `f64`, packed `bool` bitset, Arrow UTF-8 offset+data, 36-byte fixed CIDv1 array) mapped directly to SIMD/Arrow-compatible slices inside closed native execution domains ([`ADR-native-execution-domains.md`](ADR-native-execution-domains.md)). | Column DAG reads `4.7×` fewer bytes than Row DAG and `15.7×` fewer bytes than Datom indexes on 6-field projection (`243 KB` vs `942 KB` vs `3,829 KB` real). |
| **Authority Boundary** | Hydrating a CSR or Column page requires an explicitly granted read capability (`object/get-stream` wire 14); possessing a page CID or runtime Handle confers zero authority. | Verified by `ADR-kotoba-cid-handle-cap-runtime.md` & `kotoba/oac/v1` `Data != Authority`. |

---

### 2.3 Plane 2 — Kotobase Persistence & Sync View

**Contract**: Kotobase owns durable content-addressed Datom storage, selective ordered indexes, incremental sync, and fail-closed encrypted-query guards.

1. **Selective Datom Indexing Default (Mandatory over Full-4-Index)**:
   - Maintain **`EAVT`** as the canonical authoritative baseline index.
   - Materialize **`AVET`** *only* for attributes explicitly declared `:index true` or `:unique` in the `kotoba/oac/v1` property schema.
   - Materialize **`VAET`** *only* for reference/link-typed relations (`:ref` / `:cid/*`).
   - Omit **`AEVT`** by default (materialize only when explicitly declared for high-selectivity attribute-wide scans, or serve attribute projections from derived Column DAG chunks).
   - *Measured justification*: `2.44–2.47×` smaller index footprint and `4.19–6.37×` lower 64-record delta-sync bytes on both real and 16k corpora.

2. **Dual-Role Ordered Tree Architecture — Merkle B+ Hot Write vs Prolly Canonical Sync**:
   - **Hot local write / low-latency lookup path**: Buffered **Merkle B+ Tree** (or in-memory novelty memtable flushed in batches) with **`page_size = 128`** (or `32` for latency-critical pure point-lookup shards). Incremental per-datom writes MUST be batched before sealing CIDs (unbatched 1-entity mutations produced `85` intermediate blocks for `8` final delta blocks).
   - **Canonical persistence & cross-replica delta-sync path**: **Prolly Tree** (content-defined chunking matching `lang/compat/prolly_tree/core.kotoba`: leaf boundary on entry key, internal boundary strictly on child CID string) with default target chunk budget **`128` entries** (`boundary_bits = 7`, or `8` / `~256` for Kotoba FS compatibility where large directories dominate).
   - *Measured justification*: Prolly Tree guarantees **history-independent root CID convergence** across replicas (`equivalence-proof.json`: identical root CID under different insertion orders, zero wasted intermediate CIDs, `8 blocks / 88.2 KB` 1-record delta on real corpus), whereas incremental Merkle B+ Trees diverge in physical root CID under different insertion histories while delivering `1.36–1.48×` faster lookups.

3. **Root-Splitting Policy (`single-root` vs `sharded-root`)**:
   - **Default**: `single-root` per logical database/graph namespace.
   - **Adoption condition for type-partitioned `sharded-root`**: Enable *only* when either (a) entity classes use disjoint EID prefix ranges, or (b) all point-lookup callers supply the `(class, eid)` partition key. Without partition-key routing, sharding degraded 16k Prolly point lookups from `4.2` to `13.8` blocks/lookup (`46.2 -> 123.1 ms`), despite reducing 1-record update bytes `2.41–2.45×`.

4. **Physical Packing — CARv2 Write-Locality Packs (`MultihashIndexSorted 0x0401`)**:
   - Replace `:block-per-object` for novelty chains, commit segments, and snapshot distribution with **write-locality CARv2 packs** (`data-offset = 51`, `MultihashIndexSorted 0x0401`, CIDv1-only with fail-closed CIDv0 refusal per `docs/lang/kotoba-fs.md` §3.2 and Kotobase `ADR-2609060000`).
   - Pack commit novelty and BFS traversal closures contiguously so clients hydrate multi-block deltas in **one HTTP/file range read** (`2.64–2.65×` faster even on local SSD; `64 -> 1` read syscalls; `+0.62–0.64%` index overhead).
   - Every read block MUST still pass mandatory SHA-256 CID verification; CARv2 indexes remain untrusted transport hints (`:carv2-role :indexed-transport-not-authority`).

5. **Versioned ADL Signalling & Additive `logical-commit/v2` Evolution**:
   - Physical layout substrates (Row DAG, Column DAG, Paged CSR, Merkle B+, Prolly Tree) MUST declare an explicit versioned format/ADL descriptor (`"format": "kotoba.layout.<kind>/v1"`, `"schema": "kotoba/oac/v1"`, `"adl_version": 1`, `"page_size"`, `"root_mode"`) so generic IPLD readers never guess substrate semantics (Kotobase `ADR-2609060000` / `ADR-2610101200`).
   - Evolving Kotobase commits to `logical-commit/v2` MUST be **strictly additive**: retain `v1` Datom commit root compatibility while adding optional typed view-root links (`"column_root"`, `"csr_root"`, `"carv2_hint"`, `"oac_schema_cid"`) that older `v1` readers can ignore without breaking commit CID verification.

6. **Encrypted / Blinded Query Guardrail (`:opaque-unordered`)**:
   - Per [`lang/compat/kotobase/storage/ordered_map.kotoba`](../../lang/compat/kotobase/storage/ordered_map.kotoba) and [`ADR-kotobase-security-access-control.md`](ADR-kotobase-security-access-control.md), any encrypted or HMAC-blinded index substrate MUST declare `:comparator :opaque-unordered`.
   - Ordered range scans (`<`, `<=`, `>`, `>=`, `[lo, hi)`) against `:opaque-unordered` substrates MUST **fail closed** with `:kotobase.storage/opaque-unordered-range-refused` rather than silently returning meaningless ciphertext-order ranges. Private range queries decrypt authorized chunks client-side in bounded memory (matching `docs/disk-format-filesystem-research-20261201.md` E2 findings).

---

### 2.4 Plane 3 — Yataverse Distribution & OSDK/SQL View (`snapshot/v2` Handoff Criteria)

This section establishes the concrete Step 2 (`JUN-1661` / `ADR-0050`) design handoff criteria for `yataverse.ontology.snapshot/v2`, grounded in both the owner's 2026-12-14 decisions and the measured `KOTOBA-984` evidence.

#### 2.4.1 Canonical Wire Contract (`otehon`) & Target-Neutral Library Integration (`ADR-0050` §4 #1)

- **`(b)` Lightweight TypeScript Canonical-Wire Reference (`otehon`)**:
  - A minimal, dependency-bounded TypeScript implementation (`.mts`, zero `.mjs`/`.sh`) implements the canonical `kotoba/oac/v1` → DAG-CBOR / CARv2 (`0x0401`) / Column-chunk / Prolly-diff wire reader & verifier, verified against **shared content-addressed golden test vectors** (identical CIDs and query results to the Python/Kotoba conformance corpus).
  - This TypeScript implementation serves strictly as the **`otehon` (reference contract)** for Yataverse OSDK/Web/Node consumers and cross-implementation golden testing — never as an exclusive runtime lock-in.
- **`(a)` Target-Neutral Direct Kotobase Integration (NOT Wasm-Only)**:
  - Direct Kotobase library integration MUST remain **target-neutral**: **Amu native targets (`x86_64` / `aarch64` / native ABI)** and **Wasm** both implement and verify against the **exact same canonical wire contract and golden test vectors**.
  - No `snapshot/v2` schema, manifest field, or bridge ABI may assume Wasm-only memory conventions, JS `Number` 53-bit integer truncation, or Node-only host APIs. All `I64` fields cross wire boundaries as exact 64-bit signed integers (DAG-CBOR integer / Arrow `int64` LE / `BigInt` in TS `otehon`).

#### 2.4.2 Deterministic Schema Projection Rules (`kotoba/oac/v1` → OSDK & Arrow/Parquet)

| `kotoba/oac/v1` Construct | Kotobase Datom Schema | Yataverse OSDK `OntologyModel` (`.mts` / `.model.json`) | Column DAG / Arrow-Parquet (`snapshot/v2`) | Explicit `:loss-declaration` |
|---|---|---|---|---|
| `(class :ns/Name ...)` | Entity `:kotoba/entity-class` + required attrs | `ObjectType` (`apiName`, `primaryKey: eid`) | Row-group table / shard partition | Drops multi-inheritance DAG structure if flattened to single interface |
| `(property :ns/p (:range :kotoba/I64))` | `EAVT` + optional declared `AVET` | `bigint` (never `number`!) | Contiguous `int64` LE raw block + `[min, max]` zone map | None (bit-exact) |
| `(property :ns/p (:range :kotoba/F64))` | `EAVT` + optional declared `AVET` | `number` + exact 8-byte BE verifier hook | Contiguous 8-byte IEEE-754 `float64` block + zone map | NaN/Inf refused fail-closed |
| `(property :ns/p (:range :cid/<kind>))` | `EAVT` + optional `VAET` (typed slot) | Branded `Cid<Kind>` string/bytes | Fixed 36-byte CIDv1 binary column | Branded kind erased unless recorded in schema metadata |
| `(relation :ns/r (:roles ...))` | `EAVT` + `VAET` ref datoms | Binary `LinkType` (`source -> target`) | Paged CSR (`indptr`, `targets`, `rel_codes`) | Must declare `:n-ary-roles-projected-to-binary` when n-ary roles exist |
| `(action :ns/a ...)` | Receipt-audited transaction spec | OSDK `ActionType` (`VALIDATE_ONLY` / `VALIDATE_AND_EXECUTE`) | Not materialized as table data (`Data != Authority`) | Runtime host grant intersection remains outside snapshot |

#### 2.4.3 Measured Adoption Thresholds for `yataverse.ontology.snapshot/v2`

| Snapshot Scale / Workload Condition | Required `snapshot/v2` Physical Profile | Measured Basis (`KOTOBA-984`) |
|---|---|---|
| **Any published snapshot (`>= 64` blocks)** | Pack in **CARv2 (`0x0401`, write-locality order)** with mandatory CIDv1 SHA-256 verification. | `2.37–2.65×` faster hydration on local SSD (`+0.62–0.64%` overhead); reduces `N` fetches to `1` Range read over HTTP/R2. |
| **Small snapshots (`< 1,000` entities, point-lookup heavy)** | **Selective Prolly (`page_size = 128`)** alone is sufficient (`<= 2 MB`), optional Column DAG projection. | Real repo (2,746 entities) selective Prolly is `4.93 MB` (`406` blocks); `1.81 ms` range scan. |
| **Medium-to-large OSDK/SQL snapshots (`>= 1,000` entities OR projection/SQL ratio `>= 15%`)** | Attach **Column DAG (`page_size = 128–512`, zone maps)** alongside selective Prolly root in `snapshot/v2` manifest. | At `2,746` entities: Column DAG is `489.6 KB` (`+9.7%` incremental storage on top of Prolly) and cuts full projection **`16.3×`** (`164.3 -> 10.05 ms`); at `16,384` entities: **`23.1×`** faster (`1,310 -> 56.7 ms`). |
| **Multi-hop graph / dependency traversal (`>= 20%` traversal mix OR `max_in_degree >= 50`)** | Attach **Paged CSR (`page_size = 512`)** adjacency pages alongside entity table/column root. | At `2,746` entities (`max_in_deg = 460`): Paged CSR cuts 2-hop traversal **`23.5×`** vs Prolly `ps=128` (`48.86 -> 2.08 ms`, `1.59 ms` Handle) and **`30.3×`** at 16k (`273.5 -> 9.03 ms`). |
| **Type-partitioned `sharded-root`** | Enable *only* when `entity_count >= 10,000` **and** `(class, eid)` routing or disjoint class EID ranges are enforced by the schema. | Saves `2.41–2.45×` 1-record update bytes at 16k, but penalizes unrouted point lookups `2.67×` without class-key routing. |

---

## 3. Compatibility & Non-Goals

- **Non-breaking**: Changes zero `payload-v2` Definition CIDs (`lang/code-identity.edn`), zero frozen conformance vectors, zero `docs/search-index.edn` entries, and zero existing `lang/*.edn` authorities.
- **Record-only benchmark discipline (`AWAI-535`)**: The `KOTOBA-984` suite is a record-only empirical comparison and regression check; it does not claim native Amu compiler throughput, Android/Awai OS VM runtime qualification, or production cloud SLOs.
- **Explicit non-goals of this ADR**:
  - Defining the wire JSON/CBOR schema of `yataverse.ontology.snapshot/v2` itself (owned by Step 2 / `JUN-1661` using the handoff criteria above).
  - Replacing WNFS 0.3.0 private forest encryption or Kotoba Disk Format raw container frames (owned by [`ADR-kotoba-fs-and-disk-format.md`](ADR-kotoba-fs-and-disk-format.md)).

---

## 4. Consequences & Follow-Up

1. **Step 2 (`yataverse.ontology.snapshot/v2`, `JUN-1661`)** can proceed directly from §2.4 with concrete measured defaults: `kotoba/oac/v1` schema root + selective Prolly (`ps=128`) + Column DAG (`ps=128–512`, Arrow-compatible binary columns + zone maps) + optional Paged CSR (`ps=512`), packed in write-locality CARv2 (`0x0401`), validated by a golden-tested TypeScript `otehon` and target-neutral Amu native/Wasm bindings.
2. **Kotobase (`ADR-2609060000` / `ADR-2610101200`)** should formalize selective index declarations (`:index true` / `:ref`) and additive `logical-commit/v2` view roots while keeping `:opaque-unordered` fail-closed range refusal mandatory.
3. **Future native qualification**: Re-running the same logical corpus and golden equivalence vectors on Amu native (`x86_64` / `aarch64`) and Android/Awai OS VM will provide native execution latency alongside this hosted baseline without changing the logical schema or wire CIDs.

---

## 5. Addendum (2026-12-15) — Amu Native ARM64 Bridge Parity & Record-Only Baseline

- **Evidence**: [`docs/evidence/kotoba-984-amu-native-baseline-20261215/`](../evidence/kotoba-984-amu-native-baseline-20261215/) (`record-only` per `AWAI-535`).
- **Native Modules**: `native/src/kotoba/lang/snapshot_v2_bridge.kotoba`, `snapshot_v2_bridge_blake3.kotoba`, and `snapshot_v2_bridge_cli.kotoba` compiled with pinned `kotoba-lang/amu@82e89490` (`amu-command`, `527,136 B` standalone ARM64 Mach-O, `wasmRequired: false`).
- **Parity Confirmed**:
  - Full `KotobaseSnapshotBridge` wire op set (`describe`, `verify_block`, `check_range_guard`, `validate_commit_v2`, `prolly_boundary`, `build_prolly_root`, `diff_prolly_roots`, `encode_snapshot`, `open_snapshot`, `point_lookup`, `range_scan_i64`, `traverse_2hop`, `validate_compressed_page`) over both backward-compatible `<hex-frame>` and capability-scoped FD 3 raw binary `--file <req> <res>` IPC (eliminating OS `ARG_MAX` limits).
  - Byte-for-byte parity with the KOTOBA-984 400-key Prolly golden root (`bafyreict4d64gmmt6j33twjd5edmjckp65kxzrbd26tiyqwjhjqhuo3pom`), official BLAKE3 (`0x1e`) test vectors, Yataverse PR #401 870-byte mixed SHA-256 + BLAKE3 CARv2 `0x0401` golden archive (`1663465bf0e4454d...` / `935442b2839beb79...`), and `yataverse.snapshot-v2.compressed-page/v1` Zstd framing.
  - Measured ARM64 native (`record-only`, Apple M1 Max): 64 KiB BLAKE3 verification `2.370 ms` p50 (`26.38 MB/s`, `28.3×` faster than pure-Python scalar BLAKE3 and `11.3%` faster than pure-Kotoba SHA-256 at `23.71 MB/s`), 400-key Prolly build `10.902 ms` in-proc (`15.516 ms` E2E `--file` IPC), 64-block multi-hash CARv2 `0x0401` verified lookup `4.161 ms` (SHA-256) / `4.218 ms` (BLAKE3), and `describe` `--file` IPC round-trip `5.639 ms` p50. Android/Awai OS VM qualification and Amu SIMD/crypto intrinsic lowering remain separate future milestones.
