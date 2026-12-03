# Kotoba FS and Disk Format Architecture

Status: **proposed v1 specification (`KOTOBA-993`)**, dated `2026-11-27`. This document fixes the four-layer architecture, four-profile separation, identity invariants, and native runtime constraints across Kotoba FS, WNFS 0.3.0 compatibility, and Kotoba Disk Format. It claims no runtime qualification.

- **ADR**: [`ADR-kotoba-fs-and-disk-format.md`](../adr/ADR-kotoba-fs-and-disk-format.md)
- **Companion Specs**:
  - [`kotoba-fs.md`](kotoba-fs.md) — Logical-file v1, CARv1/CARv2, Forest v1, Prolly trees, Layer 3 `kotoba.fs`
  - [`wnfs-compat-profile.md`](wnfs-compat-profile.md) — WNFS 0.3.0 private filesystem compatibility, custody, PQC boundaries
  - [`kotoba-disk-format.md`](kotoba-disk-format.md) — Otehon v1, Raw R0–R2, WAL `requestId`/`bind`, Portable-USB v3
- **Machine Authorities**:
  - [`../../lang/kotoba-fs.edn`](../../lang/kotoba-fs.edn)
  - [`../../lang/wnfs-compat.edn`](../../lang/wnfs-compat.edn)
  - [`../../lang/disk-format.edn`](../../lang/disk-format.edn)

## 1. Four-Layer Architecture

Kotoba separates host OS filesystem capabilities, logical content-addressed filesystems, encrypted private compatibility profiles, and physical block/media persistence into four non-collapsing layers. Erasure coding (`kotoba.kura`), workspace object ACLs (`kotoba.drive`), and hardware/OS key custody (`kotoba.aiueos` / `sealed-storage`) sit at explicit side boundaries rather than inside core data formats.

```mermaid
flowchart TD
  L0["Host OS FS Capabilities (Wire 19/34/35/36, FS2, Layer 3 kotoba.fs)"]
  L1["Kotoba FS (logical-v1, Prolly Trees, CARv1/CARv2, Forest v1)"]
  L2["WNFS 0.3.0 Compat Profile (PrivateForest HAMT, Skip-Ratchet, RSA-2048, XChaCha20-Poly1305)"]
  L3["Kotoba Disk Format (Otehon v1, Raw R0-R2 CoW/WAL, Portable-USB v3)"]
  KURA["Erasure & Placement (kotoba.kura)"]
  DRIVE["Workspace Object Store & ACL (kotoba.drive)"]
  CUSTODY["Sealed Custody & PQ Keys (kotoba.aiueos / sealed-storage)"]

  L2 --> L1
  L1 --> L3
  L1 -.-> L0
  L3 -.-> L0
  L1 -.-> KURA
  L1 -.-> DRIVE
  L2 -.-> CUSTODY
  L3 -.-> CUSTODY
```

### Layer Responsibilities and Boundaries

| Layer / Boundary | Primary Responsibility | Pure / Effect Boundary | Authority |
|---|---|---|---|
| **Host OS FS Capabilities** | Root-confined local OS paths (`:fs/app-data` 35, `:fs/browse` 34, `:fs/browse-dir` 36, `:fs/transact` 19, FS2 framing, Layer 3 `kotoba.fs`) | Host capability required; never ambient | [`../../lang/capability-catalog.edn`](../../lang/capability-catalog.edn), [`../native-filesystem-framing.md`](../native-filesystem-framing.md) |
| **Kotoba FS** | Logical file chunking (`awai.logical-file` v1), Prolly directories, CARv1/CARv2 packs, Forest v1 framing, `IBlockStore`/`IRefStore` ports | Pure `:effects #{}` codecs and planners; storage injected | [`../../lang/kotoba-fs.edn`](../../lang/kotoba-fs.edn) |
| **WNFS 0.3.0 Compat** | Interoperable encrypted private forest/nodes over BLAKE3, AES-256-KWP, XChaCha20-Poly1305, RSA-2048 accumulator, CARv1 | Pure verification; production writes require `:entropy/draw` | [`../../lang/wnfs-compat.edn`](../../lang/wnfs-compat.edn) |
| **Kotoba Disk Format** | Crash-consistent persistence: hosted-file Otehon v1, raw R0–R2 containers/WAL, Portable-USB v3 envelopes | Pure frame/state rules; raw devices via `:block/read`/`:block/write` | [`../../lang/disk-format.edn`](../../lang/disk-format.edn) |
| **Erasure (`kotoba.kura`)** | Shard placement, repair, audit over immutable blocks | Pure decision layer; shard transport injected | `kotoba.kura` |
| **Workspace (`kotoba.drive`)** | `IObjectStore`, safe reference validation, `:keep-ref?` retention | Capability-scoped object store | `kotoba.drive` |
| **Custody (`sealed-storage`)** | PQ-protected owner roots (`awai.wnfs.owner-root.v1`), volume master keys, hardware-backed custody | External to WNFS and unsealed packs; never logged | [`../../security/cryptographic-boundaries.edn`](../../security/cryptographic-boundaries.edn) |

## 2. Four-Profile Matrix and Encoding Boundaries

Every serialized structure MUST declare or unambiguously map to one of four profiles. Mixing rules across profiles (for example, allowing CBOR tag 42 inside a disk envelope or indexing BLAKE3 CIDs in a SHA-256-only CARv2 table) is a mandatory fail-closed rejection.

| Profile | Primary Codec | CBOR Tag 42 | Hash / Integrity | Transport / Role | Status |
|---|---|---|---|---|---|
| `:logical-v1` | Canonical DAG-CBOR + raw leaf bytes | Allowed (IPLD links) | CIDv1 (`raw` `0x55` / `dag-cbor` `0x71`, `sha2-256` `0x12`) | Content-addressed logical file & chunk plan | Normative |
| `:wnfs-pack` | CARv1 over IPLD DAG-CBOR + encrypted blocks | Allowed (IPLD links) | Write default `sha2-256` (`0x12`); read verifies `sha2-256` & `blake3-256` (`0x1e`); HAMT/KDF always BLAKE3 | Private snapshot interchange with single trusted root | Normative (`wnfs 0.3.0`) |
| `:disk-envelope` | Restricted canonical DAG-CBOR + fixed LE binary (`u32_be` in `commit-request-bind` only) | **Rejected** (`:non-canonical`) at envelope layer; allowed inside enclosed IPLD payloads | Trailing 32B SHA-256 envelope digest; explicit placement digest (`0x02 \| ...`) | Local / raw block-device & removable-media container | Normative (Otehon v1, raw-v1 `TEST`); Draft (R2, USB v3, R3) |
| `:interchange-carv2` | CARv2 (`data-offset=51`, `MultihashIndexSorted` `0x0401`) | Allowed inside CARv1 payload | `sha2-256` (`0x12`) multihash index; never BLAKE3 | Indexed block transport only (`:indexed-transport-not-authority`) | Normative |

### Encoding Isolation Rules

1. **Full DAG-CBOR vs Restricted Disk-Envelope DAG-CBOR**: Full IPLD DAG-CBOR admits tag 42 CID links. Restricted Disk-Envelope DAG-CBOR admits only unsigned integers `0..2^53-1`, UTF-8 text strings, byte strings, arrays, text-keyed maps, `null`, and booleans, with maximum nesting depth `64` (root = `0`, depth `65` rejected as `:non-canonical`), re-encode byte equality, and rejection of tag 42, all other CBOR tags, negative integers, and floats.
2. **Endianness Rule**: Fixed binary Disk Format structures use little-endian integers. The proposed R2-2 `commit-request-bind` uses two big-endian length prefixes in its digest input.
3. **Otehon Hosted-File JSON v1**: Otehon v1 metadata uses canonical UTF-8 JSON bound by SHA-256 alongside indexless CARv2 (`data-offset=51`, `index-offset=0`).

## 3. Core Cross-Layer Invariants (D1, D2, D3)

- **D1 — Hosted-File vs Raw Container Non-Sharing**: Hosted-file containers (`otehon-v1`, `local-meta-v2`, `portable-usb-v3`) and raw disk containers (`raw-v1`, `r2-draft1`) MUST NEVER share container bytes, superblock layouts, or container conformance corpora. They interoperate strictly through verified logical content CIDs and explicit export/import boundaries.
- **D2 — Forward-Compatible Read Preservation Across Moves and Repacks**: Moving a logical file or WNFS snapshot across containers (for example, from an Otehon CARv2 pack to a raw R1/R2 container or a Kura shard set) MUST preserve the identical logical block bytes and identical logical CIDs so readers verify content independently of container origin.
- **D3 — Three-Identity Separation**:
  1. **Logical content CID**: Content address of a raw chunk, `awai.logical-file` manifest, Prolly node, or WNFS block. Never carries authority, confidentiality, or availability.
  2. **Container digest**: SHA-256 integrity check over a disk envelope, WAL frame, or CAR pack. Proves frame integrity only, never logical authorization.
  3. **Physical location**: Byte offset, sector LBA, slot index, file path, or URL. Pure routing hint; mutable names are never identity.

## 4. Backward-Compatibility Guarantees Across Existing Libraries

| Library / Package | Preserved Contract |
|---|---|
| `kotoba.fs` (`lang/compat/kotoba/fs/`) | Single canonical `Filesystem` (7 methods) and `AsyncFilesystem` (5 text-only methods) protocols; 13 `:fs/*` error keywords preserved. |
| `kotoba.awaiFs` | `"awai.logical-file"` v1 wire tag, `chunkProfile`, `awai.fs.chunk-plan`, and 53+76 conformance matrix preserved without CID fork. |
| `kotoba.ioIpld*` (`ipld.car`, `ipld.car.v2`) | CARv1 frame offsets, CARv2 `data-offset=51` and `MultihashIndexSorted` (`0x0401`), CIDv1-only validation preserved. |
| `kotoba.prollyTree` | `ProllyNode` DAG-CBOR keys (`"kind"`, `"entries"`, `"children"`), `boundary-bits = 8`, child-CID internal boundaries preserved. |
| `kotoba.kura` | Erasure placement/repair (`underfilled`, FNV-1a + Murmur3) operates strictly below logical CIDs; no ref-CAS assumption. |
| `kotoba.drive` | `IObjectStore` safe-reference regex and `:keep-ref?` lifecycle remain separate from immutable block stores. |
| `kotoba.aiueos` | `AIUEENC1`/`AIUEFS1` kernel/OS image formats remain explicitly distinct from `Kotoba Disk Format`; outer PQ custody stays external to WNFS. |

## 5. Implementation Language Policy

Shared implementation code for Kotoba FS, WNFS 0.3.0 compatibility, and Kotoba Disk Format MUST use `.cljc` exclusively. G3 `noCljk` prohibits `.cljk` without exception.

## 6. Amu and AIUEOS Native Compiler & Runtime Constraints

Implementers targeting selfhosted Amu native binaries and AIUEOS MUST design codecs and storage drivers around the following directly bounded runtime characteristics:

| Constraint | Native Reality | Required Spec / Implementation Design |
|---|---|---|
| `:bytes` memory expansion | Native `:bytes` vectors expand ~8x (`i64` slot per byte) | Stream and chunk large reads/writes; never materialize multi-MiB files as one monolithic `:bytes` value; keep single-frame/pack slices bounded. |
| Integer width & shifts | Guest arithmetic is `:i64`-only with `i64-shift-left` / `u64-shift-right` | Bound CBOR/CAR integers to `0..2^53-1` (`max-safe-integer`); use explicit unsigned shift and byte-array helpers for 64-bit little-endian/big-endian encoding. |
| Table & frame limits | `OP-TAB <= 128` operations per table, `255` locals per function, `lang/limits.edn` v1 portable value bound `65,536` B | Factor codecs into small, composable functions; use FS2 chunked contracts (discriminators 10/11) or block streaming above `65,536` B without mutating `lang/limits.edn` v1. |
| Wire 35 Linux/macOS asymmetry | Linux static ELF and macOS packager have asymmetric syscall/FS2 surfaces; missing `pwrite`, `ftruncate`, `fdatasync`, Wire 34 `getdents64` parity, and `S_IFBLK` | Do not assume atomic positional `pwrite`/`fdatasync` over Wire 35; isolate raw disk I/O behind explicit `:block/read`/`:block/write` capabilities or a privileged storage driver route. |
| Raw block devices | Wire 35 refuses symlinks and is confined to regular directory scopes, not `S_IFBLK` | Raw block-device access uses AIUEOS `:block/read`/`:block/write` or a dedicated privileged host driver. Portable-USB v3 uses hosted files and preserves Wire 35 confinement. |
| CSPRNG availability | `:entropy/draw` (wire 23) is answered on Linux (`getrandom`) and kexe loader (`getentropy`), with a tracked native macOS packager gap | Any production write requiring CSPRNG (WNFS content keys/nonces, WAL `requestId`, session IDs) MUST fail closed if `:entropy/draw` is absent; never fall back to deterministic or time-seeded PRNGs. |
| Local storage independence | Local FS and Disk Format must work offline and deterministically | Local storage MUST remain completely free of DHT, IPFS network routing, or distributed consensus dependencies. |

## 7. Open Upstream Gates

- **Raw encryption R3 freeze**: The sequence is R0 lock → external crypto review → R3 implementation → verification of review findings at R3 exit → R2 freeze. The external review covers the R0 locked specification, negative cryptographic fixtures and Portable-USB PF1. PF2 implementation follows R3 implementation. Portable-USB v3 freezes after R3 exit.
- **Provisional profile finalization**: Raw R2 freezes after R3 exit, and the R2-2 request binding has a provisional field layout. DF1 governs hosted v2 record bytes and WAL adoption, including the remaining Local-Meta v2 encoding decision (`R0b`). PF1 governs Portable-USB v3 format decisions.
- **Native host capability gaps**: macOS `:entropy/draw`, Wire 35 `pwrite`/`ftruncate`/`fdatasync`, Wire 34 `getdents64`, and AIUEOS `:block/read`/`:block/write` remain explicit capability prerequisites tracked outside this specification PR.

## 8. Conformance Vector Boundaries

Each fixture must identify its profile and version, the pinned source revision, the EDN acceptance criterion and its `:spec-key-paths`, and the expected bytes, CIDs, or structured refusal. A negative fixture starts with a valid baseline and isolates one rule. Keep draft fixtures versioned separately from frozen compatibility fixtures.

| Corpus | Required witnesses |
|---|---|
| Logical FS (KOTOBA-994) | Empty file and fixed-size chunk boundaries, canonical DAG-CBOR and tag 42, leaf and manifest CID parity, CAR transport round trips, and confinement refusals. Repack identical input blocks and assert preserved logical bytes and CIDs. |
| WNFS interoperability (KOTOBA-994/996) | Pinned Rust and WNFS-cljc source parity for private forest reads and writes, SHA-256 and BLAKE3 read verification, eager and streaming-lazy load parity (including the 1–4 GiB gate), and negative root, authentication and index cases. |
| Hosted disk (KOTOBA-995) | Otehon v1 metadata and indexless pack, independent from all raw-frame fixtures. Assert byte equality and malformed-envelope refusal. |
| Raw/USB disk (KOTOBA-995/996) | R0 golden bytes, R1 image-backed crash and recovery, versioned R2 ring and separate future R2-2 request-binding vectors. Keep the Portable-USB v3 AAD corpus separate from raw fixtures. Cover ring-full and overrun boundaries, missing request identity, byte equality of AAD across macOS/Windows/Linux, tampering and downgrade rejection, including sidecar MAC failure and writer-floor downgrade. |

[Research and E1–E4](../disk-format-filesystem-research-20261201.md) document hosted measurements and prototypes. Executable corpora, native acceptance, physical media testing and the R3 crypto review belong to their respective follow-up gates.
