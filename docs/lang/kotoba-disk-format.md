# Kotoba Disk Format Specification (Otehon v1, Raw R0–R2 & Portable-USB v3)

Status: **proposed v1 specification (`KOTOBA-993`)**, dated `2026-11-27`. Machine-readable authority: [`../../lang/disk-format.edn`](../../lang/disk-format.edn). See the [conformance vector requirements](fs-and-disk-architecture.md#8-conformance-vector-boundaries).

## 1. Normative vs Draft / Provisional Profile Classification

| Profile | Version / Magic | Status | Scope & Compatibility Boundary |
|---|---|---|---|
| **Otehon Hosted-File v1** | `"awai.otehon.*"` JSON + SHA-256 + indexless CARv2 | **Normative** | Hosted-file container profile (`data-offset=51`, `index-offset=0`, `8 MiB` single-file cap); never shares container bytes with raw profiles (D1). |
| **Raw-v1 (`raw-test`, R0/R1)** | `version = 2`, `TEST` flag bit 0 = `1`, `class = "test-plain"` | **Normative** | Unencrypted raw container verified by 202 test cases and 49 independent single-rule invariants. Reserves `class = "product-sealed"`. Explicitly makes **no** forward-compatibility promise to R2. |
| **Raw R2 (`r2-draft1`)** | `version = 3`, `AWAIDSKN` 4096 B CoW B+tree | **Draft / Provisional** | Copy-on-write 4 KiB node tree + WAL ring dual `used == W` defense + WAL `reqs`/`bind` Candidate B+D (enters R2 draft only, never R1). |
| **Local-Meta v2** | `"awai.disk.*.v2"`, `AWAI-DISK` | **Draft / Provisional** | Hosted local metadata profile; JSON vs restricted DAG-CBOR encoding remains undecided (`R0b`). |
| **Portable-USB v3** | `portable-usb` profile | **Draft / Provisional** | Hosted-file removable-media container; canonical DAG-CBOR keyslot AAD is mandatory; outer layout and data-nonce scheme remain undecided (`PF1`). |
| **Raw Encryption R3** | Encrypted raw volume (`class = "product-sealed"`) | **Blocked / Gated** | Strictly gated on: `R0 lock -> external cryptographic review -> R3 implementation -> R3 exit -> R2 freeze`. |

R0 defines the raw byte contract and golden corpus. R1 implements read, write, recovery and inspection on an image file with simulated crashes ([AWAI-4109](https://linear.app/kotobalabs/issue/AWAI-4109)). R2 defines a separate draft CoW and WAL profile ([AWAI-4110](https://linear.app/kotobalabs/issue/AWAI-4110)). The shared sources are [AWAI-3111](https://linear.app/kotobalabs/issue/AWAI-3111), the raw amendment [AWAI-4107](https://linear.app/kotobalabs/issue/AWAI-4107), Local-Meta and Portable-USB [AWAI-4118](https://linear.app/kotobalabs/issue/AWAI-4118), and WAL request identity [AWAI-4142](https://linear.app/kotobalabs/issue/AWAI-4142). The upstream [raw-v1 SPEC](https://github.com/network-awai/network-awai-apex/blob/main/oracle/awai-disk-format/raw-v1/SPEC.md), [R2 BYTES draft](https://github.com/network-awai/network-awai-apex/blob/main/oracle/awai-disk-format/r2-draft/BYTES.md), and [Awai Disk Format](https://github.com/network-awai/network-awai-apex/blob/main/docs/awai-disk-format.md) govern complete layouts and the remaining format decisions.

## 2. Immutable On-Disk Identifiers and Framing Constants

Preserve these upstream identifiers, framing constants and digest formulas within each applicable profile. Draft profile constants remain subject to their upstream freeze gates.

| Structure | Magic / Prefix | Exact Layout |
|---|---|---|
| Label / Superblock | `AWAIDSKL` (8 B) | `16 B header + payload + 32 B SHA-256` |
| Container Header | `AWAIDSKC` (8 B) | `16 B header + payload + 32 B SHA-256` |
| Object / Volume Header | `AWAIDSKO` (8 B) | `16 B header + payload + 32 B SHA-256` |
| WAL Frame | `AWWL` (4 B) | `58 B fixed header + payload (<= 16,384 B) + 32 B SHA-256` |
| R2 CoW B+tree Node | `AWAIDSKN` (8 B) | `96 B header + 3,968 B body + 32 B tail` (`4,096 B` total) |
| Legacy Zstd-3 overlay | `AWVZ003` (7 B) | Legacy compressed frame identity; Portable-USB v3 outer framing remains open under PF1 |
| Placement Digest | Prefix byte `0x02` | `SHA-256(0x02 \|\| placement-fields...)` |
| Commit-Request Bind | `"awai/v1/commit-request-bind\0"` | `SHA-256("awai/v1/commit-request-bind\0" \|\| u32_be(len(clientId)) \|\| clientId \|\| u32_be(len(requestId)) \|\| requestId)` |

**Endianness rule**: All fixed binary Disk Format integers are little-endian (`LE`), EXCEPT the two length prefixes in `commit-request-bind`, which are explicitly `u32_be`.

## 3. Restricted Canonical DAG-CBOR Envelope Profile (`:disk-envelope`)

Disk envelopes that carry CBOR metadata use a **strictly restricted canonical DAG-CBOR subset** (distinct from full IPLD DAG-CBOR):

- **Admitted types**: unsigned integers `0..2^53-1`, UTF-8 text strings, byte strings, arrays, text-keyed maps (canonical deterministic key order), `null`, and booleans.
- **Rejected as `:non-canonical`**:
  - CBOR **tag 42** and **every other CBOR tag** at the envelope layer (enclosed IPLD/WNFS payload blocks retain tag 42 inside their own block bytes).
  - Negative integers and floating-point values (`f16`/`f32`/`f64`).
  - Nesting depth exceeding `64` (root container is depth `0`; depth `65` is rejected as `:non-canonical`).
  - Any input whose canonical re-encoding is not byte-identical to the input.
- **Rejected as `:bad-shape`**: Fixed binary `u64` fields exceeding `2^53 - 1` (or malformed fixed widths).
- **Rejected as `:unknown-field`**: Any map key not declared by the envelope schema version.

## 4. Invariant D1 & Hosted-File E2EE Boundaries

- **D1 non-sharing**: Hosted-file containers and raw containers never share container bytes or conformance corpora.
- **E2EE-only hosted blocks**: Local-Meta and Portable-USB accept only E2EE data blocks across all hosted media (`:local-meta.non-e2ee-block.reject`, `:portable.non-e2ee-block.reject`).
- **Extent seal**: Whole-object raw CIDv1 (`extent-seal`) authenticates contiguous extent bytes independently of container framing.

## 5. R2 WAL Ring Dual `used == W` Defense (Draft)

Let `W` denote the WAL ring byte capacity (4 KiB aligned) and `span` denote the byte length of the next WAL frame. Both writer and reader MUST enforce complementary, asymmetric boundaries:

1. **Writer boundary (from oldest valid slot's `wal-pos`)**:
   - The writer MUST compute active ring usage `used` starting from the **oldest valid superblock slot's `wal-pos`** — NEVER from the chosen (newest) slot's `wal-pos`, and NEVER using a `W - 8192` margin.
   - Before appending a frame of length `span`, the writer MUST enforce `used + span <= W - 4096` (keeping at least one 4,096-byte safety guard page before overwriting the oldest valid slot's tail). Violating this bound refuses the write (forcing checkpoint/compaction) rather than wrapping into live WAL history.
2. **Reader boundary (from chosen slot's `wal-pos`)**:
   - The reader replays sequentially from the **chosen slot's `wal-pos`** while `used < W`:
     - If frame digest verification fails: stop cleanly with end-reason `:torn` (uncommitted tail discarded).
     - If digest matches and `used + span == W`: accept the frame and stop cleanly with non-stop end-reason `:ring-full` (no backward search; `p >= 1` dropped tail frames beyond `W` are ignored).
     - ONLY if digest matches and `used + span > W`: halt with hard stop error `:ring-overrun`.
3. **Additional WAL & Label Recovery Rules**:
   - Unit-boundary discontinuities produce `:wal-gap` or `:later` as specified by frame sequence rules.
   - Monotonic counters saturate and refuse at `2^53 - 1` (`:counter-exhausted`).
   - If `label A` is invalid, recovery falls back to the tail 4,096-byte backup label; when multiple superblock slots report stop errors, stop priority follows ascending slot index.

## 6. WAL `requestId` & Commit-Request Bind (Candidate B + D, R2 Draft)

- **Generation**: The host client generates each new `requestId` using CSPRNG entropy, with length 16–32 bytes, and prevents reuse across restarts. The disk layer uses the supplied value unchanged for matching.
- **Missing field rule**: If `requestId` is absent, recovery MUST report `:unknown` / `:commit-unknown` — implementations MUST NEVER zero-fill, synthesize, or guess a missing `requestId`, and MUST NEVER synthesize `:failed` from WAL absence alone.
- **Candidate B + D encoding (R2 draft only, never R1)**:
  - Candidate B: The final frame of a commit carries an explicit `reqs` list (`[]` when empty, never omitted).
  - Candidate D: Each request entry binds `(clientId, requestId)` via 32-byte `bind = SHA-256("awai/v1/commit-request-bind\0" || u32_be(len(clientId)) || clientId || u32_be(len(requestId)) || requestId)`. Duplicate `bind` values within the same commit chain fail closed with `:bad-op`.
- **Draft encoding decisions**: AwaiSpec owns the final field layout and whether to store a separate raw `rid`. Hosted v2/v3 adoption and receipt-retention behavior remain open.
- **Draft reconciliation ladder (§11.1)**: A valid persisted host result wins. A known expired result returns `unknown` without WAL lookup. Without a request field, report `unknown`. A matching complete group can establish `committed` only when the host-side eligibility described in §11.1 is met. Missing or dropped-tail evidence remains `unknown`. Only a persisted host refusal before any WAL write proves `failed`.

## 7. Session Isolation, Durability, Leases, Eject & Security Boundaries

### 7.1 Dual Session IDs and Replay Protection (U7 / U8)

- Every volume maintains **two distinct 16-byte CSPRNG session IDs**: `container_session_id` and `volume_session_id`.
- Session IDs MUST be regenerated on every read-write open, first write to a clone, rollback, or `wn` counter exhaustion; reusing a session ID across a clone or rw reopen fails closed (`:disk/session-id-reused`).
- HKDF contexts strictly isolate container-layer keys from volume-layer keys and from E2EE WNFS keys.
- **R2 node tail**: The 32-byte draft tail is SHA-256 over bytes `[0, 4064)` and serves as an fsck diagnostic. Parent digest verification remains authoritative.
- **U8 (WAL replay floor)**: `(wal-gen, wal-epoch)` establishes a strict replay floor; frames below the floor are rejected.
- **High-water tracking**: Monotonic high-water state is keyed by `(volume-lineage-id, volume-instance-uuid)`.

### 7.2 No Silent In-Place Repair & Read-Only Zero-Write

- On any digest-matching structural error (`:copy-mismatch`, `:conflict`, `:reuse`, `:row-missing`), read-write open MUST refuse rather than attempting silent in-place repair.
- `ro open`, `fsck`, and `read-only` inspection modes MUST perform **zero writes** to the backing device or file.

### 7.3 Leases, Closures, Safe Eject, CAS & Backpressure

- **Lease digest (`b'`) and `closure/`**: Reachable pin closures are encoded as sorted, unique 36-byte CID records (`closure/`). GC/eviction MUST NEVER evict any block referenced by an active lease or marked dirty.
- **Safe eject & dirty unplug**: Safe eject runs a 3-stage flush/quiesce/seal sequence; dirty unplug recovers deterministically via WAL replay and `ro`/`rw` validation without corrupting committed roots.
- **CAS & backpressure**: Stale compare-and-set manifest updates fail closed with `:manifest-stale`. Reaching the device free-space floor triggers `:no-space` backpressure before violating allocator invariants (`used == W` accounting in R2).

### 7.4 Portable-USB v3 & Non-Inheritance of Weak Legacy Sector Ciphers

- **Portable-USB v3 (`portable-usb` profile)**: Keyslot unwrapping MUST authenticate a canonical restricted DAG-CBOR keyslot AAD and verify out-of-band (OOB) possession proofs before releasing volume keys. Outer partition layout and data-nonce derivation remain `:draft` (`PF1`) pending external crypto review.
- **Explicit non-inheritance of legacy weak sector encryption**: Legacy weak kernel sector ciphers (such as legacy G3 unauthenticated or predictable-IV sector schemes) are explicitly **forbidden** (`:disk/weak-legacy-cipher-rejected`) and MUST NOT be inherited by R3 or Portable-USB v3.
- **Distinctness from AIUEOS image formats**: `Kotoba Disk Format` is explicitly separate from `aiueos` boot/kernel image containers (`AIUEENC1` / `AIUEFS1`), which retain their own OS-level contracts in `kotoba-lang/aiueos`.
