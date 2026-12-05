# Kotoba FS Specification (Logical-v1, CAR, Forest v1, Prolly Tree & Layer 3 Compat)

Status: **proposed v1 specification (`KOTOBA-993`)**, dated `2026-11-27`. Machine-readable authority: [`../../lang/kotoba-fs.edn`](../../lang/kotoba-fs.edn). See the [conformance vector requirements](fs-and-disk-architecture.md#8-conformance-vector-boundaries).

## 1. Scope and Non-Fork Principle

Kotoba FS defines the content-addressed logical filesystem layer over IPLD blocks and storage ports, plus its explicit separation from Layer 3 host-injected OS filesystem protocols (`kotoba.fs`). All existing wire format names, DAG-CBOR field names, chunk-plan layouts, and CID derivations are preserved verbatim so zero existing CIDs fork.

## 2. Logical File Profile (`:logical-v1`, `kotoba.awai-fs.logical-file.v1`)

### 2.1 Canonical DAG-CBOR Manifest Schema

A logical file manifest is a canonical IPLD DAG-CBOR block identified by a CIDv1 with codec `dag-cbor` (`0x71`) and multihash `sha2-256` (`0x12`). Each referenced data leaf is a raw block identified by a CIDv1 with codec `raw` (`0x55`) and multihash `sha2-256` (`0x12`).

Top-level `logicalFile` map (required keys only; unknown keys rejected):

| Key | Type | Normative Constraints |
|---|---|---|
| `"format"` | UTF-8 string | Exact string `"awai.logical-file"` (preserved verbatim; never renamed on the wire) |
| `"version"` | unsigned integer | Exact value `1` |
| `"fileSize"` | unsigned integer | `0 <= fileSize <= 17,179,869,184` (`16 GiB`, `16 * 1024^3`) |
| `"chunkProfile"` | map | Must satisfy the `chunkProfile` schema below |
| `"chunks"` | array of chunk maps | Length `0 <= count <= 1024` (`max-chunks = 1024`); empty file MUST have `0` chunks |

Nested `chunkProfile` map:

| Key | Type | Normative Constraints |
|---|---|---|
| `"kind"` | UTF-8 string | Exact string `"fixed"` |
| `"version"` | unsigned integer | Exact value `1` |
| `"leafSize"` | unsigned integer | `1 <= leafSize <= 16,777,216` (`16 MiB`) |

Each entry in `"chunks"` is a map describing one contiguous slice of the logical file:

| Key | Type | Normative Constraints |
|---|---|---|
| `"cid"` | IPLD Link (CBOR tag 42) | CIDv1, codec `raw` (`0x55`), multihash `sha2-256` (`0x12`), exact 32-byte digest |
| `"offset"` | unsigned integer | Contiguous starting from `0`; `chunk[i].offset == chunk[i-1].offset + chunk[i-1].length` |
| `"length"` | unsigned integer | `1 <= length <= leafSize`; for all non-final chunks `length == leafSize`; sum of all `length` values MUST equal `fileSize` |

### 2.2 Size, Wire-Byte, and Row-Width Bounds

- **`max-chunks`**: `1024` chunks per `logicalFile` manifest.
- **`max-wire-bytes`**: `131,072` bytes (`128 KiB`) maximum canonical DAG-CBOR manifest size.
- **`row-width`**: `38` elements in the reference implementation’s in-memory row, comprising offset, length and the 36 CID bytes. Wire rows are canonical DAG-CBOR maps.
- **Empty file rule**: When `fileSize == 0`, `"chunks"` MUST be `[]` (empty array), never a single 0-byte chunk.
- **Logical vs Bounded Otehon v1 file limit**: The logical contract permits up to `16 GiB` (`17,179,869,184` B, i.e., `1024 * 16 MiB`). Bounded Otehon v1 hosted packs enforce a stricter single-file cap of `8 MiB` (`8,388,608` B) and `max-native-pack-bytes = 65,536` for single-pass native pack verification.

### 2.3 Deterministic Chunk Planner (`awai.fs.chunk-plan`)

Given `(fileSize, leafSize)`:

- Reject if `fileSize < 0` or `fileSize > 17,179,869,184`, or if `leafSize < 1` or `leafSize > 16,777,216`.
- If `fileSize == 0`, return `[]`.
- Otherwise `chunkCount = ceil(fileSize / leafSize)`; reject if `chunkCount > 1024`.
- Emit flat deterministic rows `[index offset length ...]` for `index = 0 .. chunkCount - 1`, where `offset = index * leafSize` and `length = min(leafSize, fileSize - offset)`.

### 2.4 Normative Refusal Keywords

Every validator MUST reject malformed data. The vocabulary below identifies refusal categories at this specification boundary. The existing Awai FS reference API retains its own return keywords (such as `:shape`, `:noncanonical`, `:extent` and `:link`).

| Condition | Refusal Keyword |
|---|---|
| Invalid or non-canonical DAG-CBOR bytes / re-encode mismatch | `:logical-file/non-canonical-cbor` |
| Encoded manifest exceeds `131,072` B | `:logical-file/wire-size-exceeded` |
| `"format"` != `"awai.logical-file"` or `"version"` != `1` | `:logical-file/unsupported-format` |
| Unknown key or missing required key | `:logical-file/invalid-schema` |
| `leafSize` outside `1..16,777,216` or `chunkProfile.kind` != `"fixed"` | `:logical-file/invalid-chunk-profile` |
| `fileSize` outside `0..17,179,869,184` | `:logical-file/file-size-out-of-range` |
| Chunk count exceeds `1024` or non-empty chunks for `fileSize == 0` | `:logical-file/chunk-count-invalid` |
| Non-contiguous offsets, non-zero start, short non-final chunk, or sum != `fileSize` | `:logical-file/chunk-plan-mismatch` |
| Non-CIDv1, non-`raw` (`0x55`), non-`sha2-256` (`0x12`), or digest mismatch against leaf bytes | `:logical-file/invalid-leaf-cid` |

### 2.5 Bounded Otehon v1 Pack Profile & Conformance Baseline

- **Otehon v1 pack**: Indexless CARv2 (`data-offset = 51`, `index-offset = 0`), exactly **1 root** placed **last** in the CARv1 payload, with root DAG-CBOR map `{"leaves": [tag-42-cid ...]}` (`max-leaves = 1024`, `max-native-pack-bytes = 65,536`, bounded Otehon single-file cap `8 MiB`).
- **Conformance coverage target**: Synthesizes and tracks the 53 frozen logical-file corpus cases and 76 Native CI executions (expanded from the 61 baseline logical-file cases to include zstd framing and Forest v1 checks).

## 3. CARv1, CARv2 (`:interchange-carv2`), and Forest v1

### 3.1 CARv1 Rules

- A CARv1 stream begins with a varint-length-prefixed DAG-CBOR header `{version: 1, roots: [cid ...]}`, followed by varint-length-prefixed `CID || block-bytes` frames.
- **CIDv1 only**: CIDv0 (`0x12 0x20 ...` bare multihash) MUST be rejected (`:car/cidv0-rejected`).
- **Mandatory block digest verification**: Callers MUST verify every block through `verify-sha2-256-block` (or dual `sha2-256` / `blake3-256` verification in `:wnfs-pack`). Unverified `decode` is strictly a low-level framing parser and MUST NEVER be treated as content verification.

### 3.2 CARv2 Rules (`:interchange-carv2`)

- Fixed 11-byte pragma (`0x0a a1 67 "version" 02`) + 40-byte little-endian header (`characteristics(16) | data-offset(8) | data-size(8) | index-offset(8)`), giving standard `data-offset = 51`.
- Optional trailing index uses `MultihashIndexSorted` (multicodec `0x0401`) with frame offsets relative to the start of the CARv1 payload.
- **Authority invariant**: Per [`../../lang/capability-semantics.edn`](../../lang/capability-semantics.edn) (`:carv2-role :indexed-transport-not-authority`) and [`logic-authority.md`](logic-authority.md), CARv2 is indexed transport only. Raw bearer tokens MUST NEVER be placed in a public or shared CAR.
- **Integer bound**: All decoded offsets and lengths MUST satisfy `<= max-safe-integer` (`2^53 - 1` = `9,007,199,254,740,991`).
- **Hash-domain restriction**: A SHA-256-keyed CARv2 `MultihashIndexSorted` table MUST NEVER ingest BLAKE3 (`0x1e`) CIDs (`:carv2/blake3-index-forbidden`).

### 3.3 Forest v1 Untrusted Zstd Skippable Footer

- Forest v1 packs may carry a trailing zstd skippable frame with magic `0x184D2A50` (little-endian `50 2A 4D 18`) and sentinel tag `0xdeadbef0`, optionally bridging FS2 framing markers `\0FS2\0F` (forest frame) and `\0FS2\0E` (envelope frame).
- **Untrusted hint rule**: The skippable footer is an **untrusted routing/index hint only**. A reader MUST verify every referenced block's CID and root structure independently and MUST NOT grant trust, root selection, or authority from footer metadata alone.

## 4. Prolly Tree Directories & Storage Ports

### 4.1 ProllyNode DAG-CBOR Shape

Content-addressed ordered maps and directory indexes use deterministic Prolly Trees over CID-addressed DAG-CBOR blocks (compatible with `lang/compat/prolly_tree/core.kotoba`):

- **Node keys**: `"kind"` (`"leaf"` or `"internal"`), `"entries"` (leaf `[key value]` pairs), `"children"` (internal `[max-key child-cid]` pairs with tag-42 links).
- **Chunk boundary rule**: `boundary-bits = 8` (`~1/256` average fanout); a boundary triggers when `sha256(utf8(str(x)))[31] & 0xFF == 0`.
  - Leaf boundaries key on the entry's key.
  - Internal boundaries key on the **child's CID string**, never on the child's `max-key` (preventing infinite recursion on identical boundary keys).
- **Range and ordering semantics**: `:bounds :half-open` (`[start, end)`), `:comparator :lexicographic-utf8`.

### 4.2 Block / Ref / Erasure / Drive Ports

- **`IBlockStore` (`-put-blocks!`, `-get-blocks`) vs `IRefStore` (`-read-ref`, `-compare-and-set-ref!`)**: Immutable content-addressed block storage and mutable compare-and-set head references remain separate protocols (`lang/compat/kotobase/storage/core.kotoba`).
- **`kotoba.kura` erasure plane**: Placement and repair (`underfilled` state handling, FNV-1a + Murmur3 shard hashing) operate below logical CIDs; Kura provides no ref CAS.
- **`kotoba.drive` workspace object store**: `IObjectStore` enforces safe-reference filename grammars (no path separators, no `..`, no leading `.`) and explicit `:keep-ref?` retention policies.

## 5. Layer 3 Host Capability Compatibility (`kotoba.fs`)

The real OS binding requires a granted root-confined handle. Pure path operations carry no host authority. Enforce path and symlink refusals and the granted byte bounds across sync, async, and native operations. Preserve the Amu [framing](../native-filesystem-framing.md) and [byte contract](../native-filesystem-byte-contract.md), including separate browse and app-data grants. Native SQLite consumes these capabilities and honors commit/flush ordering and refusals.

The shared interchange and indexing contracts follow [AWAI-531](https://linear.app/kotobalabs/issue/AWAI-531). [KOTOBA-984](https://linear.app/kotobalabs/issue/KOTOBA-984) owns IPLD row/column DAG and CSR semantics above this storage boundary.

Layer 3 host-injected OS filesystem access is distinct from content-addressed Kotoba FS and keeps one unified protocol identity:

- **`Filesystem` (7 methods)**: `read`, `read-bytes`, `write`, `write-bytes`, `list`, `exists?`, `delete`. (The older 6-method `IFilesystem` alias without `write-bytes` in `lang/compat/kotoba/lang/fs.kotoba` is superseded by the 7-method `Filesystem` protocol in `lang/compat/kotoba/fs/filesystem.kotoba`.)
- **`AsyncFilesystem` (5 text-only methods)**: `read-async`, `write-async`, `list-async`, `exists-async?`, `delete-async`.
- **Error vocabulary (13 `:fs/*` keywords)**: `:fs/not-found`, `:fs/already-exists`, `:fs/is-directory`, `:fs/not-directory`, `:fs/permission-denied`, `:fs/path-escape`, `:fs/invalid-path`, `:fs/symlink-refused`, `:fs/too-large`, `:fs/io-error`, `:fs/read-only`, `:fs/not-empty`, `:fs/unsupported`.
- **Behavioral distinction recorded explicitly**: In-memory `mem-filesystem` returns `nil` on missing reads, whereas root-confined OS `fs-host` fails closed with `:fs/not-found` and rejects path escape (`..`, NUL, symlinks) using the corresponding structured refusal.
