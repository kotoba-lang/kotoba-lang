# WNFS 0.3.0 Compatibility Profile Specification

Status: **proposed v1 specification (`KOTOBA-993`)**, dated `2026-11-27`. Machine-readable authority: [`../../lang/wnfs-compat.edn`](../../lang/wnfs-compat.edn). See the [conformance vector requirements](fs-and-disk-architecture.md#8-conformance-vector-boundaries).

## 1. Pinned Wire Target and Conflict Resolution

This profile specifies byte-level interoperability with **WNFS 0.3.0**, following [AWAI-2961](https://linear.app/kotobalabs/issue/AWAI-2961), [AWAI-3378](https://linear.app/kotobalabs/issue/AWAI-3378), and [AWAI-3394](https://linear.app/kotobalabs/issue/AWAI-3394):

- **Pinned upstream implementation**: `wnfs-wg/rs-wnfs` release `0.3.0`, commit `80d542827f742274aed2d7103c3385a104b299f6` (Apache-2.0).
- **Upstream spec reference**: `wnfs-wg/spec` commit `5229f36dc023904bb5c71eea3cc56b4fd5fbbe13`. Wherever `wnfs-wg/spec` and `rs-wnfs 0.3.0` differ on wire details, **`rs-wnfs 0.3.0` wins**.
- **Version tags**:
  - `PrivateForest`: `{"structure": "hamt", "version": "0.1.0"}`
  - `PrivateNode`: `"wnfs/priv/file"` and `"wnfs/priv/dir"`, `version: "1.0.0"`
- **No automatic fallback**: Unknown forest/node versions, unknown cipher suites, or unverified structures MUST fail closed; implementations MUST NEVER silently fall back to an older version or unencrypted path.

## 2. Cryptographic Primitives and Non-Fork Rules

### 2.1 XChaCha20-Poly1305 Content Encryption

- **Key length**: Exact 32 bytes (256-bit `snapshotKey` or external content key).
- **Nonce length**: **24 bytes mandatory**. Standard 12-byte ChaCha20-Poly1305 nonces MUST be unconditionally rejected (`:wnfs/invalid-nonce-length`).
- **Wire framing**: `nonce(24) || ciphertext || tag(16)`.
  - Minimum ciphertext frame size: `40` bytes (`24 + 0 + 16`).
  - Maximum ciphertext frame size: `262,144` bytes (`256 KiB`), yielding maximum plaintext `262,104` bytes per block.
- **Internal AAD**: **Strictly empty (`""` / 0 bytes)** inside WNFS blocks to preserve wire parity with `wnfs 0.3.0`. Any non-empty internal AAD is rejected (`:wnfs/nonempty-internal-aad`). Application/container AAD MUST be applied strictly outside the WNFS layer.
- **CSPRNG write invariant**: Every production write MUST draw a fresh CSPRNG 32-byte content key on mutation and a fresh CSPRNG 24-byte nonce per encrypted block via `:entropy/draw`. Deterministic test-vector paths MUST be strictly isolated from production write APIs so deterministic nonces can never leak into live writes.

### 2.2 BLAKE3 `derive_key` Context Strings (Exact, Non-Fork)

All WNFS internal key and segment derivations use BLAKE3 `derive_key(context, key_material)` with these five exact ASCII context strings:

| # | Role | Exact Context String | Key Material / Bounds |
|---|---|---|---|
| 1 | Temporal key from ratchet | `"wnfs/1.0/temporal derivation from ratchet"` | Ratchet combined 96B state (`large \|\| medium \|\| small`) |
| 2 | Snapshot key from temporal | `"wnfs/1.0/snapshot key derivation from temporal"` | 32B `temporalKey` |
| 3 | Revision segment from ratchet | `"wnfs/1.0/revision segment derivation from ratchet"` | Ratchet combined 96B state |
| 4 | File block segment | `"wnfs/1.0/segment derivation for file block"` | `contentKey(32) \|\| u64_le(index)`, `0 <= index <= 4,294,967,295` (`u32` max) |
| 5 | Hiding segment from content key | `"wnfs/1.0/hiding segment derivation from content key"` | 32B `contentKey` |

### 2.3 Key Role Separation, AES-256-KWP, and Three-Point Verification

- **Header wrapping (`temporalKey` + AES-256-KWP, RFC 5649)**:
  - `PrivateNode` headers (`ratchet`, `name`, `inumber`) are wrapped with `temporalKey` using AES-256-KWP.
  - Plaintext length: `1..=262,128` bytes; ciphertext length: `16..=262,144` bytes (multiple of 8 bytes).
  - Child directory pointer `ref.temporalKey` wrapped length: exact `40` bytes (`32` B key + `8` B KWP integrity check value).
- **Content encryption (`snapshotKey` + XChaCha20-Poly1305)**:
  - File/directory body payloads are encrypted under `snapshotKey`.
  - **Snapshot-only capability rule**: A reader holding only a `snapshotKey` MUST be able to decrypt the pointed snapshot content and MUST NOT be able to decrypt or recover `PrivateNode` headers, `ratchet` seeds, or future revisions.
- **Mandatory three-point read verification**: On every temporal-key node read, the verifier MUST check all three equalities before accepting the node:
  1. `temporalKey == derive_temporal_key(header.ratchet)`
  2. `snapshotKey == derive_snapshot_key(temporalKey)`
  3. `group.name == revision_name(accumulator.modulus, header.name, header.ratchet)`
  Any mismatch fails closed (`:wnfs/three-point-verification-failed`).

### 2.4 Skip-Ratchet

- Exact field names: `:salt` (32 B), `:large` (32 B), `:medium` (32 B), `:small` (32 B), `:mediumCounter` (`0..=255`), `:smallCounter` (`0..=255`).
- Non-standard aliases (`mediumCount`, `smallCount`) MUST be rejected (`:wnfs/invalid-ratchet-field`).
- Combined material order for BLAKE3 derivation: `large || medium || small` (96 bytes).
- Maximum bounded advance per step call: `advance <= 16,777,216` (`2^24`); larger advance requests fail closed (`:wnfs/ratchet-advance-exceeded`).

### 2.5 RSA-2048 NameAccumulator

- `modulus`: 256-byte big-endian unsigned integer; MUST satisfy `MSB >= 128` (exact 2048-bit modulus) and odd (`LSB & 1 == 1`).
- `generator` (`u`): 256-byte big-endian unsigned integer; MUST satisfy `1 < u < modulus` and `gcd(u, modulus) == 1`.
- **Hash-to-prime**: Use BLAKE3 derive-key with the context for the calling operation. Append a `u32_le` counter starting at zero to the input. Interpret the XOF output as a big-endian integer and set its low bit before primality testing. Name segments use 32 XOF bytes and the caller’s domain context. The PoKE* challenge `l` uses 16 XOF bytes and `L_HASH_DSI`. Both Rust backends pass 20 to their probable-prime test. Conformance vectors cover both uses and the PoKE* proof counter. [Pinned derivation](https://github.com/wnfs-wg/rs-wnfs/blob/80d542827f742274aed2d7103c3385a104b299f6/wnfs-nameaccumulator/src/fns.rs#L50-L74) · [Pinned call sites](https://github.com/wnfs-wg/rs-wnfs/blob/80d542827f742274aed2d7103c3385a104b299f6/wnfs-nameaccumulator/src/name.rs#L248-L249) · [Pinned primality backends](https://github.com/wnfs-wg/rs-wnfs/blob/80d542827f742274aed2d7103c3385a104b299f6/wnfs-nameaccumulator/src/traits.rs#L162-L164)
- **No client private RSA factors**: Clients never generate or retain private factors `(p, q)`; accumulator setup uses public parameters only.
- **Threat-model boundary**: Knowledge of a parent accumulator and candidate child name segments permits testing candidate membership against observed forest labels; confidentiality of directory structure therefore depends on unguessable high-entropy `inumber`/name segments, not accumulator secrecy alone.

### 2.6 16-Branch HAMT, File Chunking, and Forest Load Modes

- **HAMT node**: 2-byte little-endian bitmask (16 branches), nibble path derived from `blake3(label(256))`, maximum depth `<= 63` (64 nibbles of a 32-byte BLAKE3 digest).
- **Leaf buckets**: `1..=3` entries per leaf bucket, sorted strictly ascending by BLAKE3 hash bytes; duplicates or unsorted entries are rejected (`:wnfs/hamt-bucket-invalid`).
- **Inline vs external file content**:
  - Payloads `< 10,000` bytes MAY be stored inline inside the `PrivateFile` node.
  - External files split into encrypted blocks with `max-file-blocks = 65,536` (`65,536 * 262,104 B ≈ 16 GiB`, superseding older stale notes citing `4,096` blocks).
- **Eager vs lazy forest loading**:
  - `load-forest` (eager): validates full reachable tree up to `<= 10,000` nodes/records.
  - `open-forest` (lazy): caches up to `512` nodes and performs **path-local verification only** — callers MUST NOT assume unvisited subtrees have been verified.
- **Upstream HAMT vector baseline**: Tracked against the 79-label HAMT corpus from `wnfs-wg/rs-wnfs` 0.3.0 / `wnfs-wg/spec` (Apache-2.0).

## 3. Dual-CID Store Policy and CARv1 Pack Rules (`:wnfs-pack`)

- **Writes**: New Kotoba WNFS blocks default to `CIDv1` with `sha2-256` (`0x12`) multihash.
- **Reads**: The block-store verification layer MUST accept and digest-verify BOTH `sha2-256` (`0x12`) and `blake3-256` (`0x1e`) CIDv1 blocks for upstream `wnfs 0.3.0` interop. Internal HAMT paths and KDFs ALWAYS use BLAKE3 regardless of outer block CID multihash.
- **CARv1 pack limits**:
  - Maximum blocks: `<= 10,000`; maximum total pack bytes: `<= 256 MiB` (`268,435,456` B).
  - Exactly **one externally trusted root CID** supplied by the caller; reject duplicate CIDs, malformed frames, unsupported codecs/multihashes, or missing root (`:wnfs-pack/*`).
  - **Index isolation**: Never feed `blake3-256` (`0x1e`) CIDs into a SHA-256-only CARv2 index (`:carv2/blake3-index-forbidden`).

## 4. External Root Custody and Zero-Logging Policy

- **Owner root schema**: `"awai.wnfs.owner-root.v1"` binds `:forest` (CID) and `:access` (`{"wnfs/share/temporal": ...}`). It is sealed **outside** WNFS by external custody (`sealed-storage`).
- **Strict key-tree non-intersection**: Container/disk encryption keys MUST NEVER wrap, derive from, or substitute for E2EE WNFS keys (and vice versa).
- **Explicit trusted root**: Every open/read API requires an explicit caller-supplied trusted owner root or forest CID. Scanning for a "latest" unauthenticated root, silently rolling back to an older root, or falling back to an ambient key is forbidden.
- **Zero-logging rule**: Temporal keys, snapshot keys, ratchets, raw bearer tokens, and decrypted headers MUST NEVER appear in logs, error strings, audit trails, crash dumps, URLs, CLI arguments, environment variables, plaintext temporary files, or unencrypted QR payloads. Permitted transient transport/storage is limited to `memfd`/swap-disabled `tmpfs`, native zeroized `mlock` memory, or explicit `fd3` descriptor transfer.

## 5. Two-Layer Post-Quantum Cryptography & Crypto-Agility Policy

Aligned with [`../adr/ADR-post-quantum-cryptography-boundaries.md`](../adr/ADR-post-quantum-cryptography-boundaries.md) and [`../../security/cryptographic-boundaries.edn`](../../security/cryptographic-boundaries.edn):

1. **External classical exception**: WNFS 0.3.0 RSA-2048 `NameAccumulator` is classified `:external` (`pq-required false`), scoped solely to `wnfs 0.3.0` compatibility.
2. **Kotoba-managed outer custody**:
   - Confidentiality of owner roots and sealed custody envelopes: `:x25519+ml-kem-768+aes-256-gcm` (hybrid PQ; classical downgrade rejected).
   - Signatures on OOB handshakes, approvals, `set-closure` lists, and manifests: `:ed25519+ml-dsa-65` (hybrid PQ; classical downgrade rejected).
   - The outer custody policy covers managed E2EE custody and device transfer. The [Portable-USB media keyslot](kotoba-disk-format.md#74-portable-usb-v3--non-inheritance-of-weak-legacy-sector-ciphers) wrap stays under R0/PF1.
3. **Five mandatory crypto-agility hooks**:
   - Authenticated suite IDs inside every outer envelope header (downgrade rejected fail-closed).
   - Variable-length KEM ciphertext slots in keyslot wrap formats (no fixed 32-byte DH slot assumption).
   - Explicit multihash allowlist (`0x12`, `0x1e`, extensible by versioned table).
   - Strict version gate enabling clean copy-migration off RSA-2048 NameAccumulator in a future major WNFS version without silent downgrade.
   - Two-state (`active` / `staged`) PQ key rotation with fixed ASCII domain-prefix signing over identical transition bytes.
