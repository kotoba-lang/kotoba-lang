# Kotoba Disk Format Specification (Otehon v1, Raw R0–R2 & Portable-USB v3)

Status: **proposed v1 specification (`KOTOBA-993`)**, dated `2026-11-27`. Machine-readable authority: [`../../lang/disk-format.edn`](../../lang/disk-format.edn). See the [conformance vector requirements](fs-and-disk-architecture.md#8-conformance-vector-boundaries).

## 1. Normative vs Draft / Provisional Profile Classification

| Profile | Version / Magic | Status | Scope & Compatibility Boundary |
|---|---|---|---|
| **Otehon Hosted-File v1** | `"awai.otehon.*"` JSON + SHA-256 + indexless CARv2 | **Normative** | Hosted-file container profile (`data-offset=51`, `index-offset=0`, `8 MiB` single-file cap); never shares container bytes with raw profiles (D1). |
| **Raw-v1 (`raw-test`, R0/R1)** | `version = 2`, `TEST` flag bit 0 = `1`, `class = "test-plain"` | **Normative** | Unencrypted raw container with 233 upstream corpus cases at the revision below and 49 named Kotoba rule checks. Reserves `class = "product-sealed"`. Explicitly makes **no** forward-compatibility promise to R2. |
| **Raw R2 (`r2-draft1`)** | `version = 3`, `AWAIDSKN` 4096 B CoW B+tree | **Draft / Provisional** | Copy-on-write 4 KiB node tree + WAL ring dual `used == W` defense with dedicated R2 ring fixtures. R2-2 WAL request binding is a separate, provisional follow-up. |
| **Local-Meta v2** | `"awai.disk.*.v2"`, `AWAI-DISK` | **Draft / Provisional** | Hosted local metadata profile; JSON vs restricted DAG-CBOR encoding remains undecided (`R0b`). |
| **Portable-USB v3** | `portable-usb` profile | **Draft / Provisional** | Hosted-file removable-media container; canonical DAG-CBOR keyslot AAD is mandatory; PF1 and DF1 decisions are listed in §7.4. |
| **Raw Encryption R3** | Encrypted raw volume (`class = "product-sealed"`) | **Blocked / Gated** | Strictly gated on: `R0 lock -> external cryptographic review -> R3 implementation -> R3 exit -> R2 freeze`. |

R0 defines the raw byte contract and golden corpus. R1 implements read, write, recovery and inspection on an image file with simulated crashes ([AWAI-4109](https://linear.app/kotobalabs/issue/AWAI-4109)). R2 defines a separate draft CoW and WAL profile ([AWAI-4110](https://linear.app/kotobalabs/issue/AWAI-4110)). The shared sources are [AWAI-3111](https://linear.app/kotobalabs/issue/AWAI-3111), the raw amendment [AWAI-4107](https://linear.app/kotobalabs/issue/AWAI-4107), Local-Meta and Portable-USB [AWAI-4118](https://linear.app/kotobalabs/issue/AWAI-4118), and WAL request identity [AWAI-4142](https://linear.app/kotobalabs/issue/AWAI-4142). The upstream [raw-v1 SPEC](https://github.com/network-awai/network-awai-apex/blob/f6a1387070bb461bed7832c9132bd91df011071e/oracle/awai-disk-format/raw-v1/SPEC.md), [R2 BYTES draft](https://github.com/network-awai/network-awai-apex/blob/f6a1387070bb461bed7832c9132bd91df011071e/oracle/awai-disk-format/r2-draft/BYTES.md), and [Awai Disk Format](https://github.com/network-awai/network-awai-apex/blob/f6a1387070bb461bed7832c9132bd91df011071e/docs/awai-disk-format.md) govern complete layouts and the remaining format decisions.

## 2. Immutable On-Disk Identifiers and Framing Constants

Preserve these upstream identifiers, framing constants and digest formulas within each applicable profile. Draft profile constants remain subject to their upstream freeze gates.

| Structure | Magic / Prefix | Exact Layout |
|---|---|---|
| Label | `AWAIDSKL` (8 B) | `16 B header + payload + 32 B SHA-256` |
| Checkpoint slot | `AWAIDSKC` (8 B) | `16 B header + payload + 32 B SHA-256` |
| Orphan record | `AWAIDSKO` (8 B) | `16 B header + payload + 32 B SHA-256` |
| WAL Frame | `AWWL` (4 B) | `58 B fixed header + payload (<= 16,384 B) + 32 B SHA-256` |
| R2 CoW B+tree Node | `AWAIDSKN` (8 B) | `96 B header + 3,968 B body + 32 B tail` (`4,096 B` total) |
| Legacy Zstd-3 overlay | `AWVZ003\n` (8 B) | Legacy compressed frame identity; Portable-USB v3 outer framing remains open under PF1 |
| Placement Digest | Prefix byte `0x02` | [Raw-v1 placement fields and order](https://github.com/network-awai/network-awai-apex/blob/f6a1387070bb461bed7832c9132bd91df011071e/oracle/awai-disk-format/raw-v1/SPEC.md#L589-L610). Use the applicable upstream profile contract for later versions. |
| Commit-Request Bind | `"awai/v1/commit-request-bind\0"` | `SHA-256("awai/v1/commit-request-bind\0" \|\| u32_be(len(clientId)) \|\| clientId \|\| u32_be(len(requestId)) \|\| requestId)` |

**Endianness rule**: Fixed binary Disk Format integers are little-endian (`LE`). The proposed R2-2 `commit-request-bind` digest uses two `u32_be` length prefixes.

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
- **Extent seal**: The raw CIDv1 in `extent-seal` uses the SHA-256 digest of the concatenated whole-object bytes in logical order. The placement digest covers a block and its placement context.

## 5. R2 WAL Ring Dual `used == W` Defense (Draft)

Let `W` denote the WAL ring byte capacity (4 KiB aligned) and `span` denote the byte length of the next WAL frame. Both writer and reader MUST enforce complementary, asymmetric boundaries:

1. **Writer boundary (from oldest valid slot's `wal-pos`)**:
   - The writer MUST compute active ring usage `used` starting from the **oldest valid superblock slot's `wal-pos`** — NEVER from the chosen (newest) slot's `wal-pos`, and NEVER using a `W - 8192` margin.
   - Before appending a frame of length `span`, the writer MUST enforce `used + span <= W - 4096` (keeping at least one 4,096-byte safety guard page before overwriting the oldest valid slot's tail). Violating this bound refuses the write (forcing checkpoint/compaction) rather than wrapping into live WAL history.
2. **Reader boundary (from chosen slot's `wal-pos`)**:
   - The reader replays sequentially from the **chosen slot's `wal-pos`** while `used < W`:
     - A digest mismatch ends the chain with `:torn`. Recovery may still stop with `:wal-gap` when the subsequent scan finds an intact frame of a different, later group.
     - If the digest matches and `used + span == W`, accept the frame and end the chain with `:ring-full` without a backward scan. Here `p` counts accepted frames in the incomplete group at the end of the chain. When `p >= 1`, discard that tail and retain orphan evidence with reason `:ring-full` on a write-enabled recovery.
     - If the digest matches and `used + span > W`, halt with `:ring-overrun`.
3. **Additional WAL & Label Recovery Rules**:
   - Where the scan applies, `later` counts subsequent digest-valid frames of the expected next group that match its predecessor digest and meet the generation floor. It contributes to dropped-tail evidence.
   - Readers accept the maximum in-range counter value `2^53 - 1`. Writers refuse an increment beyond it with `:counter-exhausted`.
   - With one valid label, normal open stops with `:label-damaged`. Explicit read-only degraded open or fsck may continue while reporting the error, using the last 4,096-byte device unit for label B when A is invalid. A size or partition geometry mismatch prevents diagnostic continuation. When multiple checkpoint slots report stop errors, priority follows ascending slot index.

## 6. WAL `requestId` & Commit-Request Bind (Provisional R2-2)

- **Generation**: The host client generates each new `requestId` using CSPRNG entropy, with length 16–32 bytes, and prevents reuse across restarts. Matching uses the original client-supplied identity.
- **Wire status**: B+D is the R2-2 adoption direction. Current R2 BYTES validates seven batch fields and twelve extent-seal fields for complete groups and rejects unknown fields. Keep B+D fixtures in a separate versioned corpus for the future layout. Existing R1 and current R2 frames have no request field.
- **Candidate B + D encoding**:
  - Candidate B: The last frame of a complete WAL group, including an extent-seal frame, carries an explicit `reqs` list (`[]` when empty).
  - Candidate D: Bind the authenticated `clientId` and `requestId` with the 32-byte SHA-256 formula in §2. A repeated `bind` in complete groups in the readable chain is a proposed `:bad-op`. Checkpointed groups outside the chain are outside the comparison.
- **Open encoding decisions**: Field layout and a separate raw `rid` remain open in R2-2. Hosted v2/v3 adoption remains with DF1/PF1. Intake record expiry and retention remain open.
- **Reconciliation (§11.1)**: Return a valid persisted host result first. Known expiry or eviction returns `unknown` without consulting WAL. Without a host result, a frame version lacking the request field yields `unknown`. A matching complete group can establish `committed` with the corresponding host intake record, or under the older approach with evidence distinguishing a never-recorded request from an expired one. A complete-group match without the required host evidence also yields `unknown` (`commit-unknown`), as do missing or dropped-tail evidence. Preserve the original identity and derive `failed` only from a persisted host refusal before any WAL write.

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

- **Lease digest (`b'`) and `closure/`**: The reference closure set uses sorted, unique 36-byte CID records (`closure/`). PF1 owns the Portable-USB on-media representation and limits. GC/eviction MUST NEVER evict any block referenced by an active lease or marked dirty.
- **Safe eject & dirty unplug**: Apply the relevant upstream profile’s durability and recovery rules. For Portable-USB v3 on grade A or B, clear dirty data, FLUSH, explicitly release the lease (`state=released`), then record clean state. Grade C performs zero writes and leaves lease expiry to run. A dirty unplug enters the Portable-USB recovery procedure at the next open.
- **CAS & backpressure**: Stale compare-and-set manifest updates fail closed with `:manifest-stale`. Reaching the device free-space floor triggers `:no-space` backpressure before violating allocator invariants (`used == W` accounting in R2).

### 7.4 Portable-USB v3 & Non-Inheritance of Weak Legacy Sector Ciphers

- **Canonical AAD**: Authenticate the slot header without its wrapped key and tag. Bind format and profile, `v`, `lineageId`, slot index and kind, KDF `alg/m/t/p/salt`, wrap `alg/nonce`, and `minWriterVersion`. Key-epoch wraps bind lineage, epoch and format version. Refuse raw-profile keyslots, version or KDF downgrade, and failed authentication. Verify the receiving device’s possession proof for out-of-band device pairing. Ordinary recovery-slot open uses the media slot’s own authentication.
- **Open order**: Stop with `stopped` when the outer version is unreadable or unknown, or when the authenticated region is inaccessible or fails authentication. Once authenticated, a newer minimum writer version permits zero-write read-only access. Otherwise follow normal open.
- **Sidecar**: Authenticate every field using a MAC with a key derived via `HKDF(info = sidecar)` and bind it to the root digest. Treat the sidecar as a hint. Check writer, keyslot version and KDF floors against the authenticated container region and the application’s built-in minima. Reject invalid MAC and attempts to lower the writer floor. The field schema remains a DF1 decision.
- **Media keyslot policy**: The upstream design requires a 256-bit recovery key and permits Argon2id passphrase and Passkey slots. The R0/PF1 media-wrap decisions are distinct from hybrid PQ protection for managed outer custody and device transfer.
- **Format gates**: R0 fixes the canonical AAD bytes and the media crypto decisions it owns, including treatment of a torn slot during read-only recovery. PF1 owns the Portable-USB outer format string and layout, data encryption unit, key input, nonce and AAD, volume count, WAL B+D adoption, lease placement, and on-media closure representation and bounds. DF1 owns sidecar fields. Use distinct Portable-USB fixtures for AAD byte equality across macOS, Windows and Linux and for tampering and downgrade rejection, including the K-8 cases for an invalid sidecar MAC and a lowered writer floor.
- **Explicit non-inheritance of legacy weak sector encryption**: Legacy weak kernel sector ciphers (such as legacy G3 unauthenticated or predictable-IV sector schemes) are explicitly **forbidden** (`:disk/weak-legacy-cipher-rejected`) and MUST NOT be inherited by R3 or Portable-USB v3.
- **Distinctness from AIUEOS image formats**: `Kotoba Disk Format` is explicitly separate from `aiueos` boot/kernel image containers (`AIUEENC1` / `AIUEFS1`), which retain their own OS-level contracts in `kotoba-lang/aiueos`.
